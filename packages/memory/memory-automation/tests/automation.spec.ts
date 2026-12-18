import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { CompactionId } from '@deepseek-ai/dsh-compaction'
import { LlmAdapter, createAssistantMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'
import type { ReasoningEffortId } from '@deepseek-ai/dsh-llm/types'
import { SessionLogOffset, SessionSeq } from '@deepseek-ai/dsh-session'
import type { SessionEvent, SessionHeader, SessionId, UserMessage } from '@deepseek-ai/dsh-session'
import type { Agent } from '@deepseek-ai/dsh-agent'
import MemoryService from '@deepseek-ai/dsh-memory'
import type { Config as MemoryConfig } from '@deepseek-ai/dsh-memory'
import MemoryAutomation from '@deepseek-ai/dsh-memory-automation'
import * as MemorySession from '@deepseek-ai/dsh-memory-session'
import SubprocessLocal from '@deepseek-ai/dsh-subprocess-local'
import CommandRuntime from '@deepseek-ai/dsh-commands'
import {
  mountAgentLoopTestDependencies,
  mountAgentLoopTestHarness,
  type AgentLoopTestHarness,
} from '@deepseek-ai/dsh-agent-loop-testkit'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MockAdapter, textResponse, toolCallResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'
import { scanDraft } from '../src/draft.ts'

const cleanups: { ctx: Context; root: string }[] = []

afterEach(async () => {
  for (const item of cleanups.splice(0)) {
    await item.ctx.fiber.dispose()
    await rm(item.root, { recursive: true, force: true })
  }
})

function note(description: string, body: string): string {
  return `---\ndescription: ${description}\n---\n${body}`
}

function errorChunks(message: string): StreamChunk[] {
  return [{ type: 'finish', reason: { kind: 'error', failure: { message, code: 'SERVER' } } }]
}

interface Harness {
  readonly ctx: Context
  readonly root: string
  readonly cwd: string
  readonly harness: AgentLoopTestHarness
  readonly memory: MemoryService
  dispose(): Promise<void>
}

async function setup(adapter: LlmAdapter, config: Omit<MemoryConfig, 'memoryRoot' | 'runtimeRoot'> = {}): Promise<Harness> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-memory-automation-'))
  const cwd = join(root, 'workspace')
  await mkdir(cwd)
  const ctx = new Context()
  cleanups.push({ ctx, root })
  await ctx.plugin(SubprocessLocal)
  await ctx.plugin(CommandRuntime)
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
  await ctx.plugin(MemoryService, {
    memoryRoot: join(root, 'memory'),
    runtimeRoot: join(root, 'runtime'),
    recallMaxCandidates: 0,
    ...config,
  })
  const harness = await mountAgentLoopTestHarness(ctx)
  ctx.llm.registerAdapter(['mock'], adapter)
  await ctx.plugin(MemoryAutomation)
  await ctx.plugin(MemorySession)
  return {
    ctx,
    root,
    cwd,
    harness,
    memory: ctx.memory,
    async dispose() { await ctx.fiber.dispose() },
  }
}

let nextId = 0
function sessionId(prefix: string): SessionId {
  nextId += 1
  return brandString<SessionId>(`${prefix}-${nextId}`)
}

async function createTop(harness: Harness, options: { provider?: string; model?: string } = {}): Promise<Agent> {
  return harness.harness.create(
    sessionId('top'),
    { provider: options.provider ?? 'mock', model: options.model ?? 'mock' },
    { cwd: harness.cwd },
  )
}

function userPrompt(text: string): UserMessage {
  return createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } })
}

function waitForIdle(ctx: Context, agent: Agent): Promise<void> {
  return new Promise((resolve) => {
    const dispose = ctx.on('agent/status', ({ agent: subject, status }) => {
      if (subject === agent && status === 'idle') {
        dispose()
        resolve()
      }
    })
  })
}

async function runTurn(ctx: Context, agent: Agent, text: string): Promise<void> {
  const idle = waitForIdle(ctx, agent)
  agent.followup(userPrompt(text))
  await idle
}

async function waitUntil(predicate: () => Promise<boolean> | boolean, timeoutMs = 4000): Promise<void> {
  const start = Date.now()
  for (;;) {
    if (await predicate()) return
    if (Date.now() - start > timeoutMs) throw new Error('condition not met before timeout')
    await new Promise(resolve => setTimeout(resolve, 10))
  }
}

function messageText(content: readonly { type: string; text?: string }[]): string {
  return content.flatMap(block => block.type === 'text' && block.text !== undefined ? [block.text] : []).join('')
}

async function memoryNudges(agent: Agent): Promise<{ seq: number; text: string }[]> {
  const events = await agent.session.readEvents()
  return events.flatMap(event => event.type === 'user/message'
    && event.data.source.kind === 'memory'
    && event.data.source.phase === 'nudge'
    ? [{ seq: event.seq, text: messageText(event.data.content) }]
    : [])
}

async function runCommand(harness: Harness, agent: Agent, line: string) {
  const execution = await harness.ctx.commands.execute(agent, line, [], new AbortController().signal)
  if (execution === undefined) throw new Error(`command did not resolve: ${line}`)
  return execution.result
}

describe('memory automation configuration and model status', () => {
  it('validates dedicated memory model configuration and reports dedicated versus inherited models', async () => {
    const badRoot = await mkdtemp(join(tmpdir(), 'dsh-memory-config-'))
    const ctx = new Context()
    cleanups.push({ ctx, root: badRoot })
    await ctx.plugin(SubprocessLocal)
    await expect(ctx.plugin(MemoryService, {
      memoryRoot: join(badRoot, 'memory'),
      runtimeRoot: join(badRoot, 'runtime'),
      memoryModel: { provider: 'mock' },
    })).rejects.toMatchObject({ code: 'MEMORY_INVALID_CONFIG' })
    await expect(ctx.plugin(MemoryService, {
      memoryRoot: join(badRoot, 'memory'),
      runtimeRoot: join(badRoot, 'runtime'),
      memoryModel: { reasoningEffort: 'high' },
    })).rejects.toMatchObject({ code: 'MEMORY_INVALID_CONFIG' })

    const adapter = new MockAdapter([])
    const inherited = await setup(adapter)
    const agent = await createTop(inherited)
    const snapshot = await inherited.memory.workspaceSnapshot({
      workspacePath: inherited.cwd,
      sessionId: String(agent.session.id),
    }, new AbortController().signal)
    expect(snapshot.model).toMatchObject({
      source: 'inherited',
      provider: 'mock',
      model: 'mock',
      available: true,
    })

    const dedicatedAdapter = new MockAdapter([], {
      efforts: [{ id: brandString<ReasoningEffortId>('high'), name: 'High' }],
      defaultEffort: brandString<ReasoningEffortId>('high'),
    })
    const dedicated = await setup(dedicatedAdapter, {
      memoryModel: { provider: 'mock', model: 'mock', reasoningEffort: 'high' },
    })
    const dedicatedAgent = await createTop(dedicated)
    const dedicatedSnapshot = await dedicated.memory.workspaceSnapshot({
      workspacePath: dedicated.cwd,
      sessionId: String(dedicatedAgent.session.id),
    }, new AbortController().signal)
    expect(dedicatedSnapshot.model).toMatchObject({
      source: 'dedicated',
      provider: 'mock',
      model: 'mock',
      reasoningEffort: 'high',
      available: true,
    })

    const unavailable = await setup(new MockAdapter([]), {
      memoryModel: { provider: 'missing', model: 'ghost' },
    })
    const unavailableAgent = await createTop(unavailable)
    const status = await unavailable.memory.automationStatus(unavailable.cwd, String(unavailableAgent.session.id))
    expect(status.model).toMatchObject({ source: 'dedicated', available: false })
    expect(status.model.degradation).toContain('missing')
  })
})

describe('write nudge cadence', () => {
  it('nudges after configured user turns without a commit, resets after delivery and after a session commit', async () => {
    const adapter = new MockAdapter(Array.from({ length: 40 }, () => textResponse('ok')))
    const harness = await setup(adapter, { writeNudgeTurns: 10, reflectionSteps: 1000 })
    const agent = await createTop(harness)
    for (let index = 0; index < 9; index += 1) await runTurn(harness.ctx, agent, `turn ${index + 1}`)
    expect(await memoryNudges(agent)).toHaveLength(0)

    await runTurn(harness.ctx, agent, 'turn 10')
    let nudges = await memoryNudges(agent)
    expect(nudges).toHaveLength(1)
    expect(nudges[0]?.text).toContain('10 accepted user turns')
    expect(nudges[0]?.text).toContain('memory tool')

    // Delivered nudge resets the cadence.
    for (let index = 0; index < 9; index += 1) await runTurn(harness.ctx, agent, `after nudge ${index + 1}`)
    expect(await memoryNudges(agent)).toHaveLength(1)
    await runTurn(harness.ctx, agent, 'after nudge 10')
    nudges = await memoryNudges(agent)
    expect(nudges).toHaveLength(2)

    // A memory commit attributed to the session resets the count.
    for (let index = 0; index < 5; index += 1) await runTurn(harness.ctx, agent, `before commit ${index + 1}`)
    await harness.memory.write(harness.cwd, {
      path: 'notes/fact.md',
      content: note('Fact', 'Remember this.'),
    }, { kind: 'tool', sessionId: String(agent.session.id), turnId: '17' })
    for (let index = 0; index < 9; index += 1) await runTurn(harness.ctx, agent, `post commit ${index + 1}`)
    expect(await memoryNudges(agent)).toHaveLength(2)
    await runTurn(harness.ctx, agent, 'post commit 10')
    expect(await memoryNudges(agent)).toHaveLength(3)
  })
})

describe('reflection triggers, worker drafts, auto-commit, and status', () => {
  it('triggers reflection after configured steps, runs an internal draft worker, and auto-commits with writer metadata', async () => {
    const adapter = new MockAdapter([
      textResponse('turn 1'),
      textResponse('turn 2'),
      toolCallResponse('write-1', 'memory_draft_write', {
        path: 'system/conventions.md',
        content: note('Conventions', 'Always run the smoke test before release.'),
      }),
      textResponse('Updated conventions.'),
    ])
    const harness = await setup(adapter, { reflectionSteps: 2, reflectionSnapshotChars: 512, workerMaxTokens: 128 })
    const agent = await createTop(harness)
    await runTurn(harness.ctx, agent, 'We always run the smoke test before release.')
    expect(harness.memory.config.reflectionSteps).toBe(2)
    const before = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
    expect(before.jobs).toHaveLength(0)

    await runTurn(harness.ctx, agent, 'Please remember that rule.')
    await waitUntil(async () => {
      const status = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
      return status.jobs.some(job => job.state === 'completed')
    })
    const status = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
    const job = status.jobs.find(candidate => candidate.state === 'completed')
    expect(job).toMatchObject({
      kind: 'reflection',
      trigger: 'steps',
      sessionId: String(agent.session.id),
      modelSource: 'inherited',
      provider: 'mock',
      model: 'mock',
      changedNotes: 1,
    })
    expect(job?.baseRevision).toBeNull()
    expect(job?.resultRevision).toMatch(/^[0-9a-f]{40}$/u)
    expect(status.model).toMatchObject({ source: 'inherited', provider: 'mock', model: 'mock', available: true })
    // One-time inherited-model cost notice is issued per session and stays out of model context.
    expect(status.notice).toMatchObject({ kind: 'inherited-cost', sessionId: String(agent.session.id) })
    const events = await agent.session.readEvents()
    expect(events.some(event => event.type === 'user/message'
      && event.data.source.kind === 'memory'
      && event.data.source.phase === 'nudge')).toBe(false)

    // Worker called the LLM directly with the closed draft tool set and no shell.
    const workerRequest = adapter.requests[2]
    expect(workerRequest?.purpose).toBe('memory-reflection')
    expect(workerRequest?.tools?.map(tool => tool.name)).toEqual([
      'memory_draft_list', 'memory_draft_read', 'memory_draft_write', 'memory_draft_delete',
    ])
    expect(workerRequest?.messages[0]).toMatchObject({ role: 'user' })

    // Parent committed the accepted draft with reflection writer metadata.
    const notes = await harness.memory.list(harness.cwd)
    expect(notes.notes).toEqual([{ path: 'system/conventions.md', description: 'Conventions' }])
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const { execFileSync } = await import('node:child_process')
    const messages = execFileSync('git', ['log', '--format=%B%x00', '--reverse'], {
      cwd: identity.repositoryPath,
      encoding: 'utf8',
    }).split('\0').filter(entry => entry.trim() !== '')
    expect(messages).toHaveLength(1)
    expect(messages[0]).toContain('memory: write system/conventions.md')
    expect(messages[0]).toContain('Memory-Writer-Kind: reflection')
    expect(messages[0]).toContain(`Memory-Session-Id: ${agent.session.id}`)
    expect(messages[0]).toContain('Memory-Turn-Id: 2')

    // Acknowledging the notice removes it from the snapshot.
    const snapshot = await harness.memory.workspaceSnapshot({
      workspacePath: harness.cwd,
      sessionId: String(agent.session.id),
    }, new AbortController().signal)
    expect(snapshot.notice?.id).toBe(status.notice?.id)
    await harness.memory.acknowledgeMemoryNotice(harness.cwd, String(agent.session.id), status.notice?.id ?? '')
    const afterAck = await harness.memory.workspaceSnapshot({
      workspacePath: harness.cwd,
      sessionId: String(agent.session.id),
    }, new AbortController().signal)
    expect(afterAck.notice).toBeUndefined()
  })

  it('triggers on accepted compaction and manual reflect, coalesces a single waiting slot, and rejects failed compactions', async () => {
    const compactionAdapter = new MockAdapter([
      textResponse('hello'),
      toolCallResponse('write-compaction', 'memory_draft_write', {
        path: 'notes/compaction.md',
        content: note('Compaction lesson', 'Compaction produced this durable lesson.'),
      }),
      textResponse('Saved compaction lesson.'),
    ])
    const harness = await setup(compactionAdapter, { reflectionSteps: 100 })
    const agent = await createTop(harness)
    await runTurn(harness.ctx, agent, 'start session')
    // Failed compaction does not trigger.
    agent.session.append('compaction/start', { compactionId: CompactionId('c1'), turn: null })
    agent.session.append('compaction/end', { compactionId: CompactionId('c1'), turn: null, error: 'failed' })
    await new Promise(resolve => setTimeout(resolve, 30))
    expect((await harness.memory.automationStatus(harness.cwd, String(agent.session.id))).jobs).toHaveLength(0)

    // Accepted compaction triggers reflection with compaction writer metadata.
    agent.session.append('compaction/start', { compactionId: CompactionId('c2'), turn: null })
    agent.session.append('compaction/end', { compactionId: CompactionId('c2'), turn: null })
    await waitUntil(async () => {
      const status = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
      return status.jobs.some(job => job.state === 'completed')
    })
    const afterCompaction = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
    expect(afterCompaction.jobs[0]).toMatchObject({ trigger: 'compaction', state: 'completed', changedNotes: 1 })

    // Manual reflect via /memory reflect uses the same validation/commit path.
    const manualAdapter = new MockAdapter([
      toolCallResponse('write-manual', 'memory_draft_write', {
        path: 'notes/manual.md',
        content: note('Manual lesson', 'Manual reflection committed this.'),
      }),
      textResponse('Saved manual lesson.'),
    ])
    const manualHarness = await setup(manualAdapter, { reflectionSteps: 100 })
    const manualAgent = await createTop(manualHarness)
    const result = await runCommand(manualHarness, manualAgent, '/memory reflect')
    expect(result.kind).toBe('success')
    expect(result.text).toContain('is queued')
    await waitUntil(async () => {
      const status = await manualHarness.memory.automationStatus(manualHarness.cwd, String(manualAgent.session.id))
      return status.jobs.some(job => job.state === 'completed')
    })
    const statusJobs = await runCommand(manualHarness, manualAgent, '/memory jobs')
    expect(statusJobs.kind).toBe('success')
    expect(statusJobs.text).toContain('completed')
    const manualNotes = await manualHarness.memory.list(manualHarness.cwd)
    expect(manualNotes.notes).toEqual([{ path: 'notes/manual.md', description: 'Manual lesson' }])
    const statusText = await runCommand(manualHarness, manualAgent, '/memory status')
    expect(statusText.text).toContain('Model: mock/mock (inherited) — available')
    expect(statusText.text).toContain('Cost notice:')
    expect(statusText.text).toContain('Jobs:')

    // A manual request while another job is active coalesces into one waiting slot.
    class BlockingAdapter extends LlmAdapter {
      requests = 0
      private release: (() => void) | undefined

      async *stream(_options: GenerateOptions): AsyncIterable<StreamChunk> {
        this.requests += 1
        if (this.requests === 1) {
          await new Promise<void>((resolve) => { this.release = resolve })
        }
        for (const chunk of textResponse(`reflection ${this.requests}`)) yield chunk
      }

      unblock(): void {
        this.release?.()
      }
    }
    const blockingAdapter = new BlockingAdapter()
    const slowHarness = await setup(blockingAdapter, { reflectionSteps: 100 })
    const slowAgent = await createTop(slowHarness)
    await slowHarness.memory.requestReflection(slowHarness.cwd, String(slowAgent.session.id))
    await waitUntil(async () => {
      const status = await slowHarness.memory.automationStatus(slowHarness.cwd, String(slowAgent.session.id))
      return status.jobs.some(job => job.state === 'running')
    })
    await slowHarness.memory.requestReflection(slowHarness.cwd, String(slowAgent.session.id))
    await slowHarness.memory.requestReflection(slowHarness.cwd, String(slowAgent.session.id))
    await waitUntil(() => blockingAdapter.requests === 1)
    const during = await slowHarness.memory.automationStatus(slowHarness.cwd, String(slowAgent.session.id))
    expect(during.jobs.map(job => job.state).sort()).toEqual(['queued', 'running'])
    expect(during.jobs.filter(job => job.state === 'queued')).toHaveLength(1)
    blockingAdapter.unblock()
    await waitUntil(async () => {
      const status = await slowHarness.memory.automationStatus(slowHarness.cwd, String(slowAgent.session.id))
      return status.jobs.every(job => job.state === 'completed')
    })
    expect(blockingAdapter.requests).toBe(2)
  })

  it('rejects out-of-scope draft paths and credentials through draft tools without changing memory', async () => {
    const adapter = new MockAdapter([
      toolCallResponse('bad-path', 'memory_draft_write', {
        path: 'AGENTS.md',
        content: note('Instructions', 'overwrite instructions'),
      }),
      toolCallResponse('bad-secret', 'memory_draft_write', {
        path: 'notes/secret.md',
        content: note('Secret', 'token sk-live-1234567890abcdef'),
      }),
      textResponse('No changes.'),
    ])
    const harness = await setup(adapter, { reflectionSteps: 100 })
    const agent = await createTop(harness)
    await harness.memory.requestReflection(harness.cwd, String(agent.session.id))
    await waitUntil(async () => {
      const status = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
      return status.jobs.some(job => job.state === 'completed')
    })
    const status = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
    expect(status.jobs[0]).toMatchObject({ state: 'completed', changedNotes: 0 })
    expect((await harness.memory.list(harness.cwd)).notes).toEqual([])
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    await expect(readFile(join(identity.repositoryPath, 'AGENTS.md'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
    // Tool rejection results are recorded on later requests as error tool messages.
    const finalRequest = adapter.requests[2]
    const toolMessages = finalRequest?.messages.filter(message => message.role === 'tool') ?? []
    expect(toolMessages.length).toBe(2)
    expect(toolMessages.every(message => message.isError === true)).toBe(true)
  })

  it('backs off, parks visible failures, and retries a parked job successfully', async () => {
    let fail = true
    const adapter = new MockAdapter([
      () => fail ? errorChunks('provider unavailable') : textResponse('recovered'),
      () => fail ? errorChunks('provider unavailable') : textResponse('recovered'),
      textResponse('final summary'),
    ])
    const harness = await setup(adapter, {
      reflectionSteps: 100,
      backoffBaseMs: 10,
      backoffMaxMs: 20,
      maxAttempts: 2,
    })
    const agent = await createTop(harness)
    const requested = await runCommand(harness, agent, '/memory reflect')
    expect(requested.kind).toBe('success')
    await waitUntil(async () => {
      const status = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
      return status.jobs.some(job => job.state === 'parked')
    })
    let status = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
    const parked = status.jobs.find(job => job.state === 'parked')
    expect(parked).toMatchObject({
      attempts: 2,
      maxAttempts: 2,
      error: { code: 'SERVER' },
    })
    expect(parked?.error?.message).toContain('provider unavailable')
    const failedStatus = await runCommand(harness, agent, '/memory status')
    expect(failedStatus.text).toContain('parked')
    expect(failedStatus.text).toContain('provider unavailable')

    fail = false
    const retried = await runCommand(harness, agent, `/memory retry ${parked?.id ?? ''}`)
    expect(retried.kind).toBe('success')
    expect(retried.text).toContain('now queued')
    await waitUntil(async () => {
      const next = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
      return next.jobs.some(job => job.id === parked?.id && job.state === 'completed')
    })
    status = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
    expect(status.jobs.find(job => job.id === parked?.id)).toMatchObject({ state: 'completed', attempts: 1 })

    const retryMissing = await runCommand(harness, agent, '/memory retry missing-job')
    expect(retryMissing.kind).toBe('error')
    expect(retryMissing.text).toContain('was not found')
  })

  it('parks a conflict between the isolated draft base revision and a moved HEAD', async () => {
    const harnessRef: { current: Harness | undefined } = { current: undefined }
    const adapter = new MockAdapter([
      () => {
        // Another writer moves HEAD while the draft worker is running.
        if (harnessRef.current !== undefined) {
          void harnessRef.current.memory.write(harnessRef.current.cwd, {
            path: 'notes/concurrent.md',
            content: note('Concurrent', 'Committed while reflection ran.'),
          }, { kind: 'user' })
        }
        return toolCallResponse('write-conflict', 'memory_draft_write', {
          path: 'system/reflection.md',
          content: note('Reflection', 'Draft based on stale head.'),
        })
      },
      textResponse('done'),
    ])
    const harness = await setup(adapter, {
      reflectionSteps: 100,
      backoffBaseMs: 10,
      backoffMaxMs: 20,
      maxAttempts: 1,
    })
    harnessRef.current = harness
    const agent = await createTop(harness)
    await harness.memory.requestReflection(harness.cwd, String(agent.session.id))
    await waitUntil(async () => {
      const status = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
      return status.jobs.some(job => job.state === 'parked')
    })
    const status = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
    expect(status.jobs[0]).toMatchObject({
      state: 'parked',
      error: { code: 'MEMORY_CONFLICT' },
    })
    const notes = await harness.memory.list(harness.cwd)
    expect(notes.notes).toEqual([{ path: 'notes/concurrent.md', description: 'Concurrent' }])
  })
})

describe('durable queue startup gate and fail-closed recovery', () => {
  it('waits for an accepted user prompt after startup and surfaces malformed durable state as degraded', async () => {
    const adapter = new MockAdapter([
      textResponse('turn 1'),
      toolCallResponse('write-gated', 'memory_draft_write', {
        path: 'notes/gated.md',
        content: note('Gated', 'Ran after prompt acceptance.'),
      }),
      textResponse('done'),
    ])
    const harness = await setup(adapter, { reflectionSteps: 100 })
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const runtimePath = identity.runtimePath
    await mkdir(runtimePath, { recursive: true })
    const now = Date.now()
    await writeFile(join(runtimePath, 'automation.json'), JSON.stringify({
      version: 1,
      jobs: [{
        id: 'queued-startup',
        kind: 'reflection',
        state: 'queued',
        trigger: 'manual',
        sessionId: 'old-session',
        createdAt: now,
        updatedAt: now,
        attempts: 0,
        maxAttempts: 5,
        modelSource: 'inherited',
        provider: 'mock',
        model: 'mock',
        requiresPrompt: true,
        input: 'Saved snapshot',
      }],
      notices: {},
      sessionSteps: {},
    }))
    // Fresh runtime object must reload durable state; trigger a status read without a prompt first.
    await harness.ctx.fiber.dispose()
    const ctx2 = new Context()
    cleanups.push({ ctx: ctx2, root: harness.root })
    await ctx2.plugin(SubprocessLocal)
    await ctx2.plugin(CommandRuntime)
    await mountAgentLoopTestDependencies(ctx2, { workingDirectory: true })
    await ctx2.plugin(MemoryService, {
      memoryRoot: join(harness.root, 'memory'),
      runtimeRoot: join(harness.root, 'runtime'),
      reflectionSteps: 100,
    })
    const harness2 = await mountAgentLoopTestHarness(ctx2)
    ctx2.llm.registerAdapter(['mock'], adapter)
    await ctx2.plugin(MemoryAutomation)
    await ctx2.plugin(MemorySession)
    const statusBefore = await ctx2.memory.automationStatus(harness.cwd, 'current-session')
    expect(statusBefore.jobs).toHaveLength(1)
    expect(statusBefore.jobs[0]).toMatchObject({ state: 'queued', trigger: 'manual' })
    await new Promise(resolve => setTimeout(resolve, 40))
    expect(adapter.requests).toHaveLength(0)

    // The next accepted user prompt releases the queued automatic work.
    const agent = await harness2.create('fresh-session' as SessionId, { provider: 'mock', model: 'mock' }, { cwd: harness.cwd })
    await runTurn(ctx2, agent, 'hello')
    // The released worker runs from its captured model and snapshot.
    await waitUntil(async () => {
      const status = await ctx2.memory.automationStatus(harness.cwd, 'fresh-session')
      return status.jobs.some(job => job.id === 'queued-startup' && (job.state === 'completed' || job.state === 'parked'))
    })
    const finalStatus = await ctx2.memory.automationStatus(harness.cwd, 'fresh-session')
    expect(finalStatus.jobs.find(job => job.id === 'queued-startup')?.state).toBe('completed')

    // Malformed durable state fails closed, is quarantined, and reports visible degradation.
    await writeFile(join(runtimePath, 'automation.json'), '{"version":1,"jobs":"bad"}')
    const ctx3 = new Context()
    cleanups.push({ ctx: ctx3, root: harness.root })
    await ctx3.plugin(SubprocessLocal)
    await ctx3.plugin(CommandRuntime)
    await mountAgentLoopTestDependencies(ctx3, { workingDirectory: true })
    await ctx3.plugin(MemoryService, {
      memoryRoot: join(harness.root, 'memory'),
      runtimeRoot: join(harness.root, 'runtime'),
    })
    await ctx3.plugin(MemoryAutomation)
    const corrupt = await ctx3.memory.automationStatus(harness.cwd, 's')
    expect(corrupt.degraded).toContain('malformed')
    expect(corrupt.jobs).toEqual([])
    const entries = await readdir(runtimePath)
    expect(entries.some(name => name.startsWith('automation.corrupt-'))).toBe(true)
  })
})

describe('facts extraction from settled turns', () => {
  it('debounces four settled top-level turns into one facts job that merges facts and records attribution trailers', async () => {
    const adapter = new MockAdapter([
      textResponse('ack 1'),
      textResponse('ack 2'),
      textResponse('ack 3'),
      textResponse('ack 4'),
      toolCallResponse('facts-read', 'memory_draft_read', { path: 'notes/project.md' }),
      toolCallResponse('facts-write', 'memory_draft_write', {
        path: 'notes/project.md',
        content: note('Project rules', '- Run smoke tests before release.\n- Never edit main directly.'),
      }),
      textResponse('Merged facts.'),
    ])
    const harness = await setup(adapter, { reflectionSteps: 1000 })
    expect(harness.memory.config.factsDebounceTurns).toBe(4)
    await harness.memory.write(harness.cwd, {
      path: 'notes/project.md',
      content: note('Project rules', '- Run smoke tests before release.'),
    }, { kind: 'user' })
    const agent = await createTop(harness)

    await runTurn(harness.ctx, agent, 'turn 1')
    // Recording the same settled turn again is ignored by the durable delta dedupe.
    await harness.ctx.memory.evaluateFacts({
      cwd: harness.cwd,
      sessionId: String(agent.session.id),
      turnId: '1',
    })
    await runTurn(harness.ctx, agent, 'turn 2')
    await runTurn(harness.ctx, agent, 'turn 3')
    await new Promise(resolve => setTimeout(resolve, 40))
    expect((await harness.memory.automationStatus(harness.cwd, String(agent.session.id))).jobs).toHaveLength(0)

    await runTurn(harness.ctx, agent, 'turn 4')
    await waitUntil(async () => {
      const status = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
      return status.jobs.some(job => job.kind === 'facts' && job.state === 'completed')
    })
    const status = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
    expect(status.jobs).toHaveLength(1)
    expect(status.jobs[0]).toMatchObject({
      kind: 'facts',
      trigger: 'turns',
      sessionId: String(agent.session.id),
      turnId: '4',
      modelSource: 'inherited',
      provider: 'mock',
      model: 'mock',
      changedNotes: 1,
    })
    expect(status.jobs[0]?.baseRevision).toMatch(/^[0-9a-f]{40}$/u)
    expect(status.jobs[0]?.resultRevision).toMatch(/^[0-9a-f]{40}$/u)

    const factsRequests = adapter.requests.filter(request => request.purpose === 'memory-facts')
    expect(factsRequests.length).toBeGreaterThanOrEqual(2)
    expect(factsRequests[0]?.tools?.map(tool => tool.name)).toEqual([
      'memory_draft_list', 'memory_draft_read', 'memory_draft_write', 'memory_draft_delete',
    ])
    const factsInput = factsRequests[0]?.messages[0]
    expect(factsInput).toMatchObject({ role: 'user' })
    const factsText = factsInput?.role === 'user'
      ? factsInput.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('')
      : ''
    expect(factsText).toContain('Facts extraction trigger: turns.')
    expect(factsText).toContain('<turn-deltas>')
    expect(factsText).toContain('Turn 1:')
    expect(factsText).toContain('turn 4')
    const systemPrompt = adapter.requests.find(request => request.purpose === 'memory-facts')?.system
    expect(systemPrompt).toContain('Deduplicate')
    const readResult = factsRequests[1]?.messages.filter(message => message.role === 'tool') ?? []
    expect(readResult.length).toBe(1)
    expect(JSON.stringify(readResult[0])).toContain('Run smoke tests before release.')

    const notes = await harness.memory.list(harness.cwd)
    expect(notes.notes).toEqual([{ path: 'notes/project.md', description: 'Project rules' }])
    const stored = await harness.memory.readStored(harness.cwd, 'notes/project.md')
    expect(stored?.note.raw).toContain('Never edit main directly.')
    expect(stored?.note.raw.match(/Run smoke tests before release\./gu)).toHaveLength(1)
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const { execFileSync } = await import('node:child_process')
    const messages = execFileSync('git', ['log', '--format=%B%x00', '--reverse'], {
      cwd: identity.repositoryPath,
      encoding: 'utf8',
    }).split('\0').filter(entry => entry.trim() !== '')
    expect(messages).toHaveLength(2)
    expect(messages[0]).toContain('Memory-Writer-Kind: user')
    expect(messages[1]).toContain('Memory-Writer-Kind: facts')
    expect(messages[1]).toContain(`Memory-Session-Id: ${agent.session.id}`)
    expect(messages[1]).toContain('Memory-Turn-Id: 4')
  })

  it('commits nothing when facts extraction writes unchanged or duplicate note content', async () => {
    const existing = note('Project rules', '- Run smoke tests before release.')
    const adapter = new MockAdapter([
      textResponse('turn 1'),
      toolCallResponse('facts-noop', 'memory_draft_write', { path: 'notes/project.md', content: existing }),
      textResponse('Already recorded.'),
    ])
    const harness = await setup(adapter, { reflectionSteps: 1000, factsDebounceTurns: 1 })
    await harness.memory.write(harness.cwd, { path: 'notes/project.md', content: existing }, { kind: 'user' })
    const agent = await createTop(harness)
    await runTurn(harness.ctx, agent, 'We run smoke tests before release.')
    await waitUntil(async () => {
      const status = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
      return status.jobs.some(job => job.kind === 'facts' && job.state === 'completed')
    })
    const status = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
    expect(status.jobs[0]).toMatchObject({ kind: 'facts', state: 'completed', changedNotes: 0 })
    expect(status.jobs[0]?.resultRevision).toBeUndefined()
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const { execFileSync } = await import('node:child_process')
    const messages = execFileSync('git', ['log', '--format=%B%x00', '--reverse'], {
      cwd: identity.repositoryPath,
      encoding: 'utf8',
    }).split('\0').filter(entry => entry.trim() !== '')
    expect(messages).toHaveLength(1)
    expect((await harness.memory.list(harness.cwd)).notes).toHaveLength(1)
  })

  it('rejects credential-bearing and out-of-scope facts draft writes without changing memory', async () => {
    const secret = 'sk-live-1234567890abcdef'
    const adapter = new MockAdapter([
      textResponse('turn 1'),
      toolCallResponse('facts-secret', 'memory_draft_write', {
        path: 'notes/secret.md',
        content: note('Secret', `token ${secret}`),
      }),
      toolCallResponse('facts-instructions', 'memory_draft_write', {
        path: 'AGENTS.md',
        content: 'overwrite instructions',
      }),
      textResponse('No changes.'),
    ])
    const harness = await setup(adapter, { reflectionSteps: 1000, factsDebounceTurns: 1 })
    const agent = await createTop(harness)
    await runTurn(harness.ctx, agent, 'Never store tokens in memory.')
    await waitUntil(async () => {
      const status = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
      return status.jobs.some(job => job.kind === 'facts' && job.state === 'completed')
    })
    const status = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
    expect(status.jobs[0]).toMatchObject({ kind: 'facts', state: 'completed', changedNotes: 0 })
    expect((await harness.memory.list(harness.cwd)).notes).toEqual([])
    const factsRequests = adapter.requests.filter(request => request.purpose === 'memory-facts')
    const toolMessages = factsRequests.at(-1)?.messages.filter(message => message.role === 'tool') ?? []
    expect(toolMessages).toHaveLength(2)
    expect(toolMessages.every(message => message.isError === true)).toBe(true)
    const serialized = JSON.stringify(toolMessages)
    expect(serialized).not.toContain(secret)
    expect(serialized).toMatch(/MEMORY_CREDENTIAL_REJECTED|MEMORY_INVALID_PATH/u)
  })

  it('backs off, parks visible facts failures, and retries with the preserved delta input', async () => {
    let fail = true
    const adapter = new MockAdapter([
      textResponse('turn 1'),
      () => fail ? errorChunks('provider unavailable') : textResponse('recovered'),
      () => fail ? errorChunks('provider unavailable') : textResponse('recovered'),
      textResponse('recovered after retry'),
    ])
    const harness = await setup(adapter, {
      reflectionSteps: 1000,
      factsDebounceTurns: 1,
      backoffBaseMs: 10,
      backoffMaxMs: 20,
      maxAttempts: 2,
    })
    const agent = await createTop(harness)
    await runTurn(harness.ctx, agent, 'A durable fact from turn one.')
    await waitUntil(async () => {
      const status = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
      return status.jobs.some(job => job.kind === 'facts' && job.state === 'parked')
    })
    let status = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
    const parked = status.jobs.find(job => job.kind === 'facts' && job.state === 'parked')
    expect(parked).toMatchObject({
      attempts: 2,
      maxAttempts: 2,
      error: { code: 'SERVER' },
    })
    expect(parked?.error?.message).toContain('provider unavailable')
    const failedStatus = await runCommand(harness, agent, '/memory status')
    expect(failedStatus.text).toContain('facts')
    expect(failedStatus.text).toContain('parked')
    expect(failedStatus.text).toContain('provider unavailable')
    const beforeRequests = adapter.requests.filter(request => request.purpose === 'memory-facts').length
    expect(beforeRequests).toBe(2)
    expect(JSON.stringify(adapter.requests.find(request => request.purpose === 'memory-facts')?.messages[0] ?? {}))
      .toContain('A durable fact from turn one.')

    fail = false
    const retried = await runCommand(harness, agent, `/memory retry ${parked?.id ?? ''}`)
    expect(retried.kind).toBe('success')
    await waitUntil(async () => {
      const next = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
      return next.jobs.some(job => job.id === parked?.id && job.state === 'completed')
    })
    status = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
    expect(status.jobs.find(job => job.id === parked?.id)).toMatchObject({ kind: 'facts', state: 'completed', attempts: 1 })
    const retryRequest = adapter.requests.filter(request => request.purpose === 'memory-facts')[2]
    expect(JSON.stringify(retryRequest?.messages[0] ?? {})).toContain('A durable fact from turn one.')
  })

  it('waits for an accepted top-level prompt after startup before running persisted pending facts', async () => {
    let factsCalls = 0
    const script = Array.from({ length: 8 }, () => (options: GenerateOptions): StreamChunk[] => {
      if (options.purpose === 'memory-facts') {
        factsCalls += 1
        return factsCalls === 1
          ? toolCallResponse('facts-persisted', 'memory_draft_write', {
            path: 'notes/persisted.md',
            content: note('Persisted fact', 'Recovered pending deltas.'),
          })
          : textResponse('Merged persisted facts.')
      }
      return textResponse('chat ok')
    })
    const adapter = new MockAdapter(script)
    const harness = await setup(adapter, { reflectionSteps: 1000, factsDebounceTurns: 4 })
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const now = Date.now()
    await mkdir(identity.runtimePath, { recursive: true })
    await writeFile(join(identity.runtimePath, 'automation.json'), JSON.stringify({
      version: 1,
      jobs: [],
      notices: {},
      sessionSteps: {},
      pendingFacts: {
        'resume-session': [1, 2, 3, 4].map(turn => ({
          turnId: String(turn),
          text: `[User]\nfact from turn ${turn}`,
          createdAt: now + turn,
        })),
      },
    }))
    const statusBefore = await harness.memory.automationStatus(harness.cwd, 'resume-session')
    expect(statusBefore.jobs).toEqual([])
    await new Promise(resolve => setTimeout(resolve, 40))
    expect(adapter.requests).toHaveLength(0)

    const agent = await harness.harness.create(
      'resume-session' as SessionId,
      { provider: 'mock', model: 'mock' },
      { cwd: harness.cwd },
    )
    await runTurn(harness.ctx, agent, 'continue the work')
    await waitUntil(async () => {
      const status = await harness.memory.automationStatus(harness.cwd, 'resume-session')
      return status.jobs.some(job => job.kind === 'facts' && job.state === 'completed')
    })
    const finalStatus = await harness.memory.automationStatus(harness.cwd, 'resume-session')
    expect(finalStatus.jobs.find(job => job.kind === 'facts')).toMatchObject({
      kind: 'facts',
      trigger: 'turns',
      sessionId: 'resume-session',
      turnId: '4',
      changedNotes: 1,
    })
    const factsRequest = adapter.requests.find(request => request.purpose === 'memory-facts')
    const requestText = JSON.stringify(factsRequest?.messages[0] ?? {})
    expect(requestText).toContain('fact from turn 1')
    expect(requestText).toContain('fact from turn 4')
    expect((await harness.memory.list(harness.cwd)).notes).toEqual([
      { path: 'notes/persisted.md', description: 'Persisted fact' },
    ])
    const persisted: unknown = JSON.parse(await readFile(join(identity.runtimePath, 'automation.json'), 'utf8'))
    expect(persisted).toMatchObject({ pendingFacts: {} })
  })

  it('keeps persisted queued facts jobs gated until the accepted prompt releases them', async () => {
    const script = Array.from({ length: 6 }, () => (options: GenerateOptions): StreamChunk[] => {
      if (options.purpose === 'memory-facts') {
        return textResponse('Processed stored facts.')
      }
      return textResponse('chat ok')
    })
    const adapter = new MockAdapter(script)
    const harness = await setup(adapter, { reflectionSteps: 1000 })
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const now = Date.now()
    await mkdir(identity.runtimePath, { recursive: true })
    await writeFile(join(identity.runtimePath, 'automation.json'), JSON.stringify({
      version: 1,
      jobs: [{
        id: 'queued-facts-startup',
        kind: 'facts',
        state: 'queued',
        trigger: 'turns',
        sessionId: 'resume-session',
        turnId: '3',
        createdAt: now,
        updatedAt: now,
        attempts: 0,
        maxAttempts: 5,
        modelSource: 'inherited',
        provider: 'mock',
        model: 'mock',
        requiresPrompt: true,
        input: 'Turn 3:\n[User]\nstored fact delta',
      }],
      notices: {},
      sessionSteps: {},
      pendingFacts: {},
    }))
    const statusBefore = await harness.memory.automationStatus(harness.cwd, 'resume-session')
    expect(statusBefore.jobs).toHaveLength(1)
    expect(statusBefore.jobs[0]).toMatchObject({ kind: 'facts', state: 'queued', trigger: 'turns' })
    await new Promise(resolve => setTimeout(resolve, 40))
    expect(adapter.requests).toHaveLength(0)

    const agent = await harness.harness.create(
      'resume-session' as SessionId,
      { provider: 'mock', model: 'mock' },
      { cwd: harness.cwd },
    )
    await runTurn(harness.ctx, agent, 'accepted prompt')
    await waitUntil(async () => {
      const status = await harness.memory.automationStatus(harness.cwd, 'resume-session')
      return status.jobs.some(job => job.id === 'queued-facts-startup' && job.state === 'completed')
    })
    const factsRequest = adapter.requests.find(request => request.purpose === 'memory-facts')
    expect(JSON.stringify(factsRequest?.messages[0] ?? {})).toContain('stored fact delta')
  })

  it('retains debounced facts pending across queue limits and enqueues after a running job finishes', async () => {
    class FactsBlockingAdapter extends LlmAdapter {
      requests: GenerateOptions[] = []
      factsRequests = 0
      private releaseFirst: (() => void) | undefined

      async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
        this.requests.push(options)
        if (options.purpose !== 'memory-facts') {
          for (const chunk of textResponse('ok')) yield chunk
          return
        }
        this.factsRequests += 1
        if (this.factsRequests === 1) {
          await new Promise<void>((resolve) => { this.releaseFirst = resolve })
          for (const chunk of textResponse('facts one')) yield chunk
          return
        }
        for (const chunk of textResponse('facts two')) yield chunk
      }

      release(): void {
        this.releaseFirst?.()
      }
    }
    const adapter = new FactsBlockingAdapter()
    const harness = await setup(adapter, {
      reflectionSteps: 1000,
      factsDebounceTurns: 2,
      maxQueuedTotal: 1,
    })
    const agent = await createTop(harness)
    await runTurn(harness.ctx, agent, 'turn 1')
    await runTurn(harness.ctx, agent, 'turn 2')
    await waitUntil(async () => {
      const status = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
      return status.jobs.some(job => job.kind === 'facts' && job.state === 'running')
    })
    await runTurn(harness.ctx, agent, 'turn 3')
    await runTurn(harness.ctx, agent, 'turn 4')
    let status = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
    expect(status.jobs.filter(job => job.kind === 'facts')).toHaveLength(1)
    expect(adapter.factsRequests).toBe(1)

    adapter.release()
    await waitUntil(async () => {
      const next = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
      return next.jobs.filter(job => job.kind === 'facts').length === 2
        && next.jobs.every(job => job.state === 'completed')
    })
    status = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
    const factsJobs = status.jobs.filter(job => job.kind === 'facts')
    expect(factsJobs).toHaveLength(2)
    expect(adapter.factsRequests).toBe(2)
    const inputs = adapter.requests
      .filter(request => request.purpose === 'memory-facts')
      .map(request => JSON.stringify(request.messages[0] ?? {}))
    expect(inputs[0]).toContain('turn 2')
    expect(inputs[0]).not.toContain('turn 3')
    expect(inputs[1]).toContain('turn 3')
    expect(inputs[1]).toContain('turn 4')
    expect(inputs[1]).not.toContain('turn 1')
  })

  it('fails closed on malformed durable pending facts state', async () => {
    const harness = await setup(new MockAdapter([]), { reflectionSteps: 1000 })
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const now = Date.now()
    await mkdir(identity.runtimePath, { recursive: true })
    await writeFile(join(identity.runtimePath, 'automation.json'), JSON.stringify({
      version: 1,
      jobs: [],
      notices: {},
      sessionSteps: {},
      pendingFacts: { 'resume-session': [{ turnId: '1', text: '', createdAt: now }] },
    }))
    const status = await harness.memory.automationStatus(harness.cwd, 'resume-session')
    expect(status.degraded).toContain('malformed')
    expect(status.jobs).toEqual([])
  })

  it('does not record or extract facts from subagent sessions', async () => {
    const adapter = new MockAdapter([
      textResponse('child 1'),
      textResponse('child 2'),
      textResponse('child 3'),
      textResponse('child 4'),
    ])
    const harness = await setup(adapter, { reflectionSteps: 1000, factsDebounceTurns: 1 })
    const parent = await createTop(harness)
    const childHandle = await harness.ctx.agents.create({
      sessionId: sessionId('child'),
      agentOptions: { provider: 'mock', model: 'mock' },
      meta: {
        cwd: harness.cwd,
        parentSession: parent.session.id,
        origin: 'subagent',
        delegationDepth: 1,
      },
    })
    const child = childHandle.agent
    for (let index = 1; index <= 4; index += 1) {
      await runTurn(harness.ctx, child, `child turn ${index}`)
    }
    await harness.ctx.memory.evaluateFacts({
      cwd: harness.cwd,
      sessionId: String(child.session.id),
      turnId: '1',
    })
    await new Promise(resolve => setTimeout(resolve, 40))
    const status = await harness.memory.automationStatus(harness.cwd, String(child.session.id))
    expect(status.jobs).toEqual([])
    expect(adapter.requests).toHaveLength(4)
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    let persisted = ''
    try {
      persisted = await readFile(join(identity.runtimePath, 'automation.json'), 'utf8')
    } catch (_missingState) {
      // No state file is written when a subagent records no automatic work.
    }
    expect(persisted).not.toContain('child turn')
  })
})


describe('dream consolidation and older-session reflection', () => {
  it('runs dream consolidation in an isolated draft, consolidates notes, commits as dream, and parks failures visibly', async () => {
    const adapter = new MockAdapter([
      toolCallResponse('dream-list', 'memory_draft_list', {}),
      toolCallResponse('dream-read', 'memory_draft_read', { path: 'notes/old.md' }),
      toolCallResponse('dream-write', 'memory_draft_write', {
        path: 'notes/merged.md',
        content: note('Merged procedure', 'Run the smoke test before release, then publish.'),
      }),
      toolCallResponse('dream-delete', 'memory_draft_delete', { path: 'notes/old.md' }),
      textResponse('Consolidated duplicates and audited procedures.'),
    ])
    const harness = await setup(adapter, { reflectionSteps: 1000 })
    await harness.memory.write(harness.cwd, {
      path: 'system/rules.md',
      content: note('Rules', 'Keep changes small.'),
    }, { kind: 'user' })
    await harness.memory.write(harness.cwd, {
      path: 'notes/old.md',
      content: note('Old procedure', 'Run the smoke test.'),
    }, { kind: 'user' })
    const agent = await createTop(harness)
    const result = await runCommand(harness, agent, '/memory dream')
    expect(result.kind).toBe('success')
    expect(result.text).toContain('Dream consolidation')
    expect(result.text).toContain('queued')
    await waitUntil(async () => {
      const status = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
      return status.jobs.some(job => job.kind === 'dream' && job.state === 'completed')
    })
    const status = await harness.memory.automationStatus(harness.cwd, String(agent.session.id))
    const job = status.jobs.find(candidate => candidate.kind === 'dream')
    expect(job).toMatchObject({
      kind: 'dream',
      trigger: 'manual',
      sessionId: String(agent.session.id),
      changedNotes: 2,
    })
    expect(job?.resultRevision).toMatch(/^[0-9a-f]{40}$/u)
    const notes = await harness.memory.list(harness.cwd)
    expect(notes.notes).toEqual([
      { path: 'notes/merged.md', description: 'Merged procedure' },
      { path: 'system/rules.md', description: 'Rules' },
    ])
    const workerRequest = adapter.requests.find(request => request.purpose === 'memory-dream')
    expect(workerRequest?.tools?.map(tool => tool.name)).toEqual([
      'memory_draft_list', 'memory_draft_read', 'memory_draft_write', 'memory_draft_delete',
    ])
    const systemPrompt = typeof workerRequest?.system === 'string' ? workerRequest.system : ''
    expect(systemPrompt).toContain('dream consolidation worker')
    expect(systemPrompt).toContain('reusable-procedure')
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const { execFileSync } = await import('node:child_process')
    const messages = execFileSync('git', ['log', '--format=%B%x00', '--reverse'], {
      cwd: identity.repositoryPath,
      encoding: 'utf8',
    }).split('\0').filter(entry => entry.trim() !== '')
    expect(messages.at(-1)).toContain('Memory-Writer-Kind: dream')
    expect(messages.at(-1)).toContain(`Memory-Session-Id: ${agent.session.id}`)
    const jobsCommand = await runCommand(harness, agent, '/memory jobs')
    expect(jobsCommand.text).toContain('dream completed')

    const failingAdapter = new MockAdapter([() => errorChunks('dream worker unavailable')])
    const failing = await setup(failingAdapter, {
      reflectionSteps: 1000,
      backoffBaseMs: 10,
      backoffMaxMs: 20,
      maxAttempts: 1,
    })
    const failingAgent = await createTop(failing)
    await failing.memory.write(failing.cwd, {
      path: 'notes/one.md',
      content: note('One', 'Durable content.'),
    }, { kind: 'user' })
    await expect(failing.memory.requestDream(failing.cwd, String(failingAgent.session.id)))
      .resolves.toMatchObject({ kind: 'dream', trigger: 'manual', state: 'queued' })
    await waitUntil(async () => {
      const current = await failing.memory.automationStatus(failing.cwd, String(failingAgent.session.id))
      return current.jobs.some(job => job.kind === 'dream' && job.state === 'parked')
    })
    const parkedStatus = await failing.memory.automationStatus(failing.cwd, String(failingAgent.session.id))
    const parkedDream = parkedStatus.jobs.find(job => job.kind === 'dream')
    expect(parkedDream).toMatchObject({ state: 'parked' })
    expect(parkedDream?.error?.message).toContain('dream worker unavailable')
    const statusText = await runCommand(failing, failingAgent, '/memory status')
    expect(statusText.text).toContain('parked')
  })

  it('triggers dream on session idle and close at most once within the minimum interval', async () => {
    const adapter = new MockAdapter([
      textResponse('turn one'),
      textResponse('dream one'),
      textResponse('turn two'),
      textResponse('dream two'),
    ])
    const harness = await setup(adapter, {
      reflectionSteps: 1000,
      dreamIdleMs: 25,
      dreamMinIntervalMs: 80,
    })
    await harness.memory.write(harness.cwd, {
      path: 'notes/one.md',
      content: note('One', 'First note.'),
    }, { kind: 'user' })
    const handle = await harness.ctx.agents.create({
      sessionId: sessionId('dream-idle'),
      agentOptions: { provider: 'mock', model: 'mock' },
      meta: { cwd: harness.cwd },
    })
    const first = handle.agent
    await runTurn(harness.ctx, first, 'first prompt')
    await waitUntil(async () => {
      const status = await harness.memory.automationStatus(harness.cwd, String(first.session.id))
      return status.jobs.some(job => job.kind === 'dream' && job.state === 'completed')
    })
    let status = await harness.memory.automationStatus(harness.cwd, String(first.session.id))
    expect(status.jobs.filter(job => job.kind === 'dream')).toHaveLength(1)
    expect(status.jobs.find(job => job.kind === 'dream')).toMatchObject({ trigger: 'idle' })

    // Closing within the minimum interval does not enqueue a second dream.
    await handle.dispose()
    await new Promise(resolve => setTimeout(resolve, 30))
    status = await harness.memory.automationStatus(harness.cwd, String(first.session.id))
    expect(status.jobs.filter(job => job.kind === 'dream')).toHaveLength(1)
    expect(adapter.requests.filter(request => request.purpose === 'memory-dream')).toHaveLength(1)

    // After the interval elapses, closing another session triggers a close dream.
    await new Promise(resolve => setTimeout(resolve, 100))
    const secondHandle = await harness.ctx.agents.create({
      sessionId: sessionId('dream-close'),
      agentOptions: { provider: 'mock', model: 'mock' },
      meta: { cwd: harness.cwd },
    })
    await runTurn(harness.ctx, secondHandle.agent, 'second prompt')
    await secondHandle.dispose()
    await waitUntil(async () => {
      const current = await harness.memory.automationStatus(harness.cwd, String(secondHandle.agent.session.id))
      return current.jobs.filter(job => job.kind === 'dream' && job.trigger === 'close').length === 1
    })
    const finalStatus = await harness.memory.automationStatus(harness.cwd, String(secondHandle.agent.session.id))
    expect(finalStatus.jobs.filter(job => job.kind === 'dream')).toHaveLength(2)
    await waitUntil(async () => {
      const current = await harness.memory.automationStatus(harness.cwd, String(secondHandle.agent.session.id))
      return current.jobs.filter(job => job.kind === 'dream').every(job => job.state === 'completed')
    })
    expect(adapter.requests.filter(request => request.purpose === 'memory-dream')).toHaveLength(2)
  })

  it('reflects an older stored same-workspace session from a bounded masked snapshot and rejects unavailable sessions', async () => {
    const adapter = new MockAdapter([
      toolCallResponse('older-write', 'memory_draft_write', {
        path: 'notes/older.md',
        content: note('Older lesson', 'Extracted from the stored session.'),
      }),
      textResponse('Reflected older session.'),
    ])
    const harness = await setup(adapter, {
      reflectionSteps: 1000,
      reflectionSnapshotChars: 320,
    })
    const olderId = sessionId('older')
    const header: SessionHeader = {
      version: 4,
      id: olderId,
      createdAt: 1,
      cwd: harness.cwd,
      isSeeded: false,
    }
    const longText = `${'prefix '.repeat(120)}Remember password = hunter22 at the end.`
    const events: SessionEvent[] = [
      {
        type: 'user/message',
        seq: SessionSeq(0),
        time: 1,
        surfaceOp: 'append',
        data: createUserMessage({ content: [{ type: 'text', text: longText }], source: { kind: 'user' } }),
      },
      {
        type: 'model/selection',
        seq: SessionSeq(1),
        time: 2,
        data: { provider: 'mock', model: 'mock' },
      },
      {
        type: 'assistant/message',
        seq: SessionSeq(2),
        time: 3,
        surfaceOp: 'append',
        data: {
          turn: 1,
          step: 1,
          message: createAssistantMessage({
            content: [{ type: 'text', text: 'Older assistant reply.' }],
            source: { provider: 'mock', model: 'mock' },
          }),
          stream: [],
        },
      },
    ]
    const readSession = vi.fn(async (id: SessionId) => {
      if (id === olderId) {
        return {
          session: header,
          inheritedEventCount: SessionLogOffset(0),
          events,
        }
      }
      throw new Error('not found')
    })
    harness.ctx.provide('sessionQuery', { readSession } as never)

    const current = await createTop(harness)
    const result = await runCommand(harness, current, `/memory reflect ${olderId}`)
    expect(result.kind).toBe('success')
    expect(result.text).toContain('queued')
    await waitUntil(async () => {
      const status = await harness.memory.automationStatus(harness.cwd, undefined)
      return status.jobs.some(job => job.state === 'completed')
    })
    const request = adapter.requests.find(entry => entry.purpose === 'memory-reflection')
    expect(request?.provider).toBe('mock')
    expect(request?.model).toBe('mock')
    const promptText = request?.messages.flatMap(message => message.role === 'user'
      ? message.content.flatMap(block => block.type === 'text' ? [block.text] : [])
      : []).join('\n') ?? ''
    const snapshotBody = promptText.split('<session-snapshot>\n')[1]?.split('\n</session-snapshot>')[0] ?? ''
    expect(snapshotBody).toContain('(earlier session content omitted)')
    expect(snapshotBody).toContain('Older assistant reply.')
    expect(snapshotBody).toContain('***')
    expect(snapshotBody).not.toContain('hunter22')
    expect(Array.from(snapshotBody).length).toBeLessThanOrEqual(320)
    const notes = await harness.memory.list(harness.cwd)
    expect(notes.notes).toEqual([{ path: 'notes/older.md', description: 'Older lesson' }])

    // Missing, unavailable, subagent, and other-workspace sessions fail explicitly.
    const missing = await runCommand(harness, await createTop(harness), '/memory reflect missing-session')
    expect(missing.kind).toBe('error')
    expect(missing.text).toContain('unavailable')
    await expect(harness.memory.requestReflection(harness.cwd, 'missing-session')).rejects.toMatchObject({
      code: 'MEMORY_SESSION_UNAVAILABLE',
    })
    await expect(harness.memory.workspaceReflect({
      workspacePath: harness.cwd,
      sessionId: 'missing-session',
    }, new AbortController().signal)).rejects.toMatchObject({ code: 'memory/session-unavailable' })

    const otherCwd = join(harness.root, 'other')
    await mkdir(otherCwd)
    const otherHeader: SessionHeader = { ...header, id: sessionId('other-workspace'), cwd: otherCwd }
    const subagentHeader: SessionHeader = { ...header, id: sessionId('subagent'), origin: 'subagent', delegationDepth: 1 }
    readSession.mockImplementation(async (id: SessionId) => {
      if (id === otherHeader.id) {
        return { session: otherHeader, inheritedEventCount: SessionLogOffset(0), events }
      }
      if (id === subagentHeader.id) {
        return { session: subagentHeader, inheritedEventCount: SessionLogOffset(0), events }
      }
      throw new Error('not found')
    })
    const other = await runCommand(harness, await createTop(harness), `/memory reflect ${otherHeader.id}`)
    expect(other.kind).toBe('error')
    expect(other.text).toContain('another workspace')
    const subagent = await runCommand(harness, await createTop(harness), `/memory reflect ${subagentHeader.id}`)
    expect(subagent.kind).toBe('error')
    expect(subagent.text).toContain('top-level')
  })
})

describe('durable state and draft hardening', () => {
  it('rejects unsafe durable job ids as corrupt state without deleting outside the runtime', async () => {
    const harness = await setup(new MockAdapter([]), { reflectionSteps: 1000 })
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const now = Date.now()
    await mkdir(identity.runtimePath, { recursive: true })
    await writeFile(join(identity.runtimePath, 'automation.json'), JSON.stringify({
      version: 1,
      jobs: [{
        id: '..', kind: 'reflection', state: 'queued', trigger: 'manual',
        createdAt: now, updatedAt: now, attempts: 0, maxAttempts: 5, modelSource: 'inherited',
      }],
      notices: {}, sessionSteps: {}, pendingFacts: {},
    }))
    const status = await harness.memory.automationStatus(harness.cwd, 'session-x')
    expect(status.degraded).toContain('malformed')
    expect(status.jobs).toEqual([])
    const corrupt = (await readdir(identity.runtimePath)).filter(name => name.startsWith('automation.corrupt-'))
    expect(corrupt).toHaveLength(1)
  })

  it('bounds changed draft files without failing when the committed base has more notes than the cap', async () => {
    const harness = await setup(new MockAdapter([]), { reflectionSteps: 1000 })
    const draftDir = join(harness.root, 'large-draft')
    await mkdir(join(draftDir, 'notes'), { recursive: true })
    const base = new Map<string, string>()
    for (let index = 0; index < 130; index += 1) {
      const path = `notes/note-${index}.md`
      const content = note(`Note ${index}`, `content ${index}`)
      base.set(path, content)
      await writeFile(join(draftDir, ...path.split('/')), content, 'utf8')
    }
    const scanned = await scanDraft(harness.ctx, draftDir, 32 * 1024, base)
    expect(scanned.size).toBe(130)
    await writeFile(join(draftDir, 'notes/note-0.md'), note('Changed', 'changed content'), 'utf8')
    await expect(scanDraft(harness.ctx, draftDir, 32 * 1024, base)).resolves.toHaveProperty('size', 130)
    await expect(scanDraft(harness.ctx, draftDir, 32 * 1024)).rejects.toMatchObject({
      code: 'MEMORY_WORKER_FAILED',
    })
  })

  it('masks recognized credentials in durable job errors and notices returned by status', async () => {
    const harness = await setup(new MockAdapter([]), { reflectionSteps: 1000 })
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const now = Date.now()
    const secret = 'sk-live-1234567890abcdef'
    await mkdir(identity.runtimePath, { recursive: true })
    await writeFile(join(identity.runtimePath, 'automation.json'), JSON.stringify({
      version: 1,
      jobs: [{
        id: 'parked-secret', kind: 'reflection', state: 'parked', trigger: 'manual',
        createdAt: now, updatedAt: now, attempts: 1, maxAttempts: 1, modelSource: 'inherited',
        error: { code: 'MEMORY_WORKER_FAILED', message: `provider failed with ${secret}` },
      }],
      notices: {
        'session-x': [{
          id: 'notice-secret', kind: 'recall-config', text: `configure ${secret}`,
          createdAt: now, acknowledged: false,
        }],
      },
      sessionSteps: {}, pendingFacts: {},
    }))
    const status = await harness.memory.automationStatus(harness.cwd, 'session-x')
    expect(JSON.stringify(status)).not.toContain(secret)
    expect(status.jobs[0]?.error?.message).toContain('***')
    expect(status.notice?.text).toContain('***')
  })

  it('rejects manual dream requests for a subagent session', async () => {
    const harness = await setup(new MockAdapter([]), { reflectionSteps: 1000 })
    const parent = await createTop(harness)
    const child = (await harness.ctx.agents.create({
      sessionId: sessionId('child'),
      agentOptions: { provider: 'mock', model: 'mock' },
      meta: { cwd: harness.cwd, parentSession: parent.session.id, origin: 'subagent', delegationDepth: 1 },
    })).agent
    await expect(harness.memory.requestDream(harness.cwd, String(child.session.id)))
      .rejects.toMatchObject({ code: 'MEMORY_SESSION_UNAVAILABLE' })
  })
})
