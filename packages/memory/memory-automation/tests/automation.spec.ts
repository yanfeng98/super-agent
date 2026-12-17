import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { CompactionId } from '@deepseek-ai/dsh-compaction'
import { LlmAdapter, createUserMessage } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'
import type { ReasoningEffortId } from '@deepseek-ai/dsh-llm/types'
import type { SessionId, UserMessage } from '@deepseek-ai/dsh-session'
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
import { afterEach, describe, expect, it } from 'vitest'
import { MockAdapter, textResponse, toolCallResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'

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
      toolCallResponse('bad-path', 'memory_draft_write', { path: 'AGENTS.md', content: 'overwrite instructions' }),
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
