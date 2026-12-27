import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { CompactionId } from '@deepseek-ai/dsh-compaction'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SessionLogOffset } from '@deepseek-ai/dsh-session'
import type { SessionEvent, SessionId, UserMessage } from '@deepseek-ai/dsh-session'
import MemoryService from '@deepseek-ai/dsh-memory'
import type { MemoryMessageSource } from '@deepseek-ai/dsh-memory-session'
import { isTopLevelMemorySession } from '../src/eligibility.ts'
import { MEMORY_TOOL_NAME } from '../src/tool.ts'
import * as MemorySession from '@deepseek-ai/dsh-memory-session'
import SubprocessLocal from '@deepseek-ai/dsh-subprocess-local'
import CommandRuntime from '@deepseek-ai/dsh-commands'
import {
  mountAgentLoopTestDependencies,
  mountAgentLoopTestHarness,
  type AgentLoopTestHarness,
} from '@deepseek-ai/dsh-agent-loop-testkit'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { afterEach, describe, expect, it } from 'vitest'
import { MockAdapter, textResponse, toolCallResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'

const cleanups: { ctx: Context; root: string }[] = []

afterEach(async () => {
  for (const item of cleanups.splice(0)) {
    await item.ctx.fiber.dispose()
    await rm(item.root, { recursive: true, force: true })
  }
})

function memoryNote(description: string, body: string): string {
  return `---\ndescription: ${description}\n---\n${body}`
}

interface Harness {
  readonly ctx: Context
  readonly root: string
  readonly cwd: string
  readonly harness: AgentLoopTestHarness
  readonly memory: MemoryService
  dispose(): Promise<void>
}

async function setup(adapter: MockAdapter, config: { systemBudgetChars?: number; externalBudgetChars?: number } = {}): Promise<Harness> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-memory-session-'))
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
  await ctx.plugin(MemorySession)
  ctx.llm.registerAdapter(['mock'], adapter)
  return {
    ctx,
    root,
    cwd,
    harness,
    memory: ctx.memory,
    async dispose() {
      await ctx.fiber.dispose()
    },
  }
}

let nextId = 0
function sessionId(prefix: string): SessionId {
  nextId += 1
  return brandString<SessionId>(`${prefix}-${nextId}`)
}

async function createTop(harness: Harness): Promise<Agent> {
  return harness.harness.create(sessionId('top'), { provider: 'mock', model: 'mock' }, { cwd: harness.cwd })
}

async function createChild(harness: Harness, parent: Agent): Promise<Agent> {
  const handle = await harness.ctx.agents.create({
    sessionId: sessionId('child'),
    agentOptions: { provider: 'mock', model: 'mock' },
    meta: {
      cwd: harness.cwd,
      parentSession: parent.session.id,
      origin: 'subagent',
      delegationDepth: 1,
    },
  })
  return handle.agent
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

function userPrompt(text: string): UserMessage {
  return createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } })
}

async function runTurn(ctx: Context, agent: Agent, text: string): Promise<void> {
  const idle = waitForIdle(ctx, agent)
  agent.followup(userPrompt(text))
  await idle
}

function messageText(content: readonly { type: string; text?: string }[]): string {
  return content.flatMap(block => block.type === 'text' && block.text !== undefined ? [block.text] : []).join('')
}

interface MemoryMessage {
  readonly seq: number
  readonly source: MemoryMessageSource
  readonly text: string
}

function memoryMessages(log: readonly SessionEvent[]): MemoryMessage[] {
  const messages: MemoryMessage[] = []
  for (const event of log) {
    if (event.type !== 'user/message' || event.data.source.kind !== 'memory') continue
    messages.push({
      seq: event.seq,
      source: event.data.source,
      text: messageText(event.data.content),
    })
  }
  return messages
}

function eventTexts(log: readonly SessionEvent[], type: 'user/message'): string[] {
  return log.flatMap(event => event.type === type && event.data.source.kind === 'memory' ? [messageText(event.data.content)] : [])
}

describe('memory session projection and tool integration', () => {
  it('injects no memory message when committed memory is empty', async () => {
    const adapter = new MockAdapter([textResponse('nothing to load')])
    const harness = await setup(adapter)
    const agent = await createTop(harness)
    await runTurn(harness.ctx, agent, 'hello')
    const log = await agent.session.readEvents()
    expect(memoryMessages(log)).toEqual([])
    expect(ctxRequestText(adapter, 0)).not.toContain('Workspace memory reference')
  })

  it('injects a pinned baseline once, then one coalesced update and nothing when HEAD is unchanged', async () => {
    const adapter = new MockAdapter([textResponse('first'), textResponse('second'), textResponse('third')])
    const harness = await setup(adapter)
    const systemWrite = await harness.memory.write(harness.cwd, {
      path: 'system/style.md',
      content: memoryNote('Style rules', 'Use tabs.'),
    }, { kind: 'user' })
    const externalWrite = await harness.memory.write(harness.cwd, {
      path: 'notes/deploy.md',
      content: memoryNote('Deploy steps', 'EXTERNAL_BODY_NOT_PROJECTED'),
    }, { kind: 'user' })
    const identity = await harness.memory.resolveIdentity(harness.cwd)

    const agent = await createTop(harness)
    expect(harness.ctx.tools.get(MEMORY_TOOL_NAME, agent)).toBeDefined()
    await runTurn(harness.ctx, agent, 'first prompt')

    let messages = memoryMessages(await agent.session.readEvents())
    expect(messages).toHaveLength(1)
    expect(messages[0]?.source).toMatchObject({
      kind: 'memory',
      phase: 'baseline',
      identity: identity.id,
      revision: externalWrite.revision,
      reason: 'initial',
    })
    const baselineText = messages[0]?.text ?? ''
    expect(baselineText).toContain('Use tabs.')
    expect(baselineText).toContain('- notes/deploy.md — Deploy steps')
    expect(baselineText).not.toContain('EXTERNAL_BODY_NOT_PROJECTED')
    expect(ctxRequestText(adapter, 0)).toContain(baselineText)

    // Two commits between steps coalesce into one update from the pinned revision.
    await harness.memory.write(harness.cwd, {
      path: 'system/style.md',
      content: memoryNote('Style rules', 'Use tabs and spaces.'),
    }, { kind: 'user' })
    const afterDelete = await harness.memory.delete(harness.cwd, 'notes/deploy.md', { kind: 'user' })
    const added = await harness.memory.write(harness.cwd, {
      path: 'notes/new.md',
      content: memoryNote('New note', 'Remember the release checklist.'),
    }, { kind: 'user' })
    expect(systemWrite.revision).not.toBe(added.revision)
    expect(afterDelete.revision).not.toBe(added.revision)

    await runTurn(harness.ctx, agent, 'second prompt')
    messages = memoryMessages(await agent.session.readEvents())
    expect(messages).toHaveLength(2)
    expect(messages[1]?.source).toMatchObject({
      kind: 'memory',
      phase: 'update',
      identity: identity.id,
      fromRevision: externalWrite.revision,
      revision: added.revision,
    })
    expect(messages[1]?.text).toContain('## system/style.md (updated) — Style rules\nUse tabs and spaces.')
    expect(messages[1]?.text).toContain('- removed: notes/deploy.md')
    expect(messages[1]?.text).toContain('- added: notes/new.md — New note')
    expect(messages[1]?.text.match(/## system\/style\.md/gu)).toHaveLength(1)
    // The earlier baseline remains pinned and unchanged.
    expect(messages[0]?.text).toBe(baselineText)
    expect(eventTexts(await agent.session.readEvents(), 'user/message')).toEqual([
      baselineText,
      messages[1]?.text,
    ])
    expect(ctxRequestText(adapter, 1)).toContain(messages[1]?.text ?? '')

    await runTurn(harness.ctx, agent, 'third prompt')
    expect(memoryMessages(await agent.session.readEvents())).toHaveLength(2)
    expect(ctxRequestText(adapter, 2).match(/Workspace memory changed since/gu)).toHaveLength(1)
    expect(ctxRequestText(adapter, 2).match(/Workspace memory reference/gu)).toHaveLength(1)
  })

  it('supports list, search, read, write, and delete through the model-facing memory tool with commit trailers', async () => {
    const adapter = new MockAdapter([
      toolCallResponse('call-write', 'memory', {
        operation: 'write',
        path: 'notes/tool.md',
        content: memoryNote('Tool note', 'Remember this detail.'),
      }),
      toolCallResponse('call-read', 'memory', { operation: 'read', path: 'notes/tool.md' }),
      toolCallResponse('call-list', 'memory', { operation: 'list' }),
      toolCallResponse('call-search', 'memory', { operation: 'search', query: 'detail' }),
      toolCallResponse('call-delete', 'memory', { operation: 'delete', path: 'notes/tool.md' }),
      textResponse('All done.'),
    ])
    const harness = await setup(adapter)
    await harness.memory.write(harness.cwd, {
      path: 'system/style.md',
      content: memoryNote('Style', 'Use tabs.'),
    }, { kind: 'user' })
    const agent = await createTop(harness)
    await runTurn(harness.ctx, agent, 'exercise memory')

    const log = await agent.session.readEvents()
    const results = log.flatMap(event => event.type === 'tool/result' ? [event] : [])
    expect(results).toHaveLength(5)
    expect(results.every(event => event.data.message.isError !== true)).toBe(true)
    const outputs = results.map(event => JSON.parse(messageText(event.data.message.content)) as Record<string, unknown>)
    expect(outputs[0]).toMatchObject({ operation: 'write', path: 'notes/tool.md', action: 'created' })
    expect(outputs[1]).toMatchObject({ operation: 'read', path: 'notes/tool.md', description: 'Tool note' })
    expect(outputs[1]?.['content']).toContain('Remember this detail.')
    expect(outputs[2]).toMatchObject({ operation: 'list' })
    expect(arrayField(outputs[2], 'notes')).toHaveLength(2)
    expect(outputs[3]).toMatchObject({ operation: 'search' })
    expect(arrayField(outputs[3], 'matches')).toHaveLength(1)
    expect(outputs[4]).toMatchObject({ operation: 'delete', path: 'notes/tool.md', action: 'deleted' })

    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const { execFileSync } = await import('node:child_process')
    const commitMessages = execFileSync('git', ['log', '--format=%B%x00', '--reverse'], {
      cwd: identity.repositoryPath,
      encoding: 'utf8',
    }).split('\0').filter(entry => entry.trim() !== '')
    expect(commitMessages).toHaveLength(3)
    expect(commitMessages[1]).toContain('memory: write notes/tool.md')
    expect(commitMessages[1]).toContain('Memory-Writer-Kind: tool')
    expect(commitMessages[1]).toContain(`Memory-Session-Id: ${agent.session.id}`)
    expect(commitMessages[1]).toContain('Memory-Turn-Id: 1')
    expect(commitMessages[2]).toContain('memory: delete notes/tool.md')

    const messages = memoryMessages(log)
    expect(messages.map(message => message.source.phase)).toEqual(['baseline', 'update', 'update'])
    expect(messages[1]?.text).toContain('- added: notes/tool.md — Tool note')
    expect(messages[2]?.text).toContain('- removed: notes/tool.md')
  })

  it('gives subagents no projection while the composed memory tool stays callable, and hides it when restricted', async () => {
    const adapter = new MockAdapter([
      toolCallResponse('child-list', 'memory', { operation: 'list' }),
      textResponse('child done'),
    ])
    const harness = await setup(adapter)
    await harness.memory.write(harness.cwd, {
      path: 'system/style.md',
      content: memoryNote('Style', 'Use tabs.'),
    }, { kind: 'user' })
    const parent = await createTop(harness)
    const child = await createChild(harness, parent)
    expect(isTopLevelMemorySession(child.session)).toBe(false)
    expect(harness.ctx.tools.get(MEMORY_TOOL_NAME, child)).toBeDefined()
    await runTurn(harness.ctx, child, 'list memory')

    const log = await child.session.readEvents()
    expect(memoryMessages(log)).toEqual([])
    expect(ctxRequestText(adapter, 0)).not.toContain('Workspace memory reference')
    const results = log.flatMap(event => event.type === 'tool/result' ? [event] : [])
    expect(results).toHaveLength(1)
    const output = JSON.parse(messageText(results[0]!.data.message.content)) as Record<string, unknown>
    expect(output).toMatchObject({ operation: 'list' })
    expect(arrayField(output, 'notes')).toHaveLength(1)

    const handle = await harness.ctx.agents.create({
      sessionId: sessionId('restricted'),
      agentOptions: { provider: 'mock', model: 'mock' },
      meta: { cwd: harness.cwd, parentSession: parent.session.id, origin: 'subagent', delegationDepth: 1 },
      setup: (agentCtx) => {
        agentCtx.tools.restrict({ deny: [MEMORY_TOOL_NAME] })
      },
    })
    expect(harness.ctx.tools.get(MEMORY_TOOL_NAME, handle.agent)).toBeUndefined()
  })

  it('re-baselines after an accepted compaction and ignores failed compactions', async () => {
    const adapter = new MockAdapter([textResponse('first'), textResponse('second'), textResponse('third')])
    const harness = await setup(adapter)
    await harness.memory.write(harness.cwd, {
      path: 'system/style.md',
      content: memoryNote('Style', 'Use tabs.'),
    }, { kind: 'user' })
    const agent = await createTop(harness)
    await runTurn(harness.ctx, agent, 'first')
    expect(memoryMessages(await agent.session.readEvents()).map(message => message.source.phase)).toEqual(['baseline'])

    // Accepted compaction at an unchanged HEAD still yields a fresh baseline next request.
    agent.session.append('compaction/start', { compactionId: CompactionId('compact-1'), turn: null })
    agent.session.append('compaction/end', { compactionId: CompactionId('compact-1'), turn: null })
    await runTurn(harness.ctx, agent, 'second')
    const afterCompaction = memoryMessages(await agent.session.readEvents())
    expect(afterCompaction).toHaveLength(2)
    expect(afterCompaction[1]?.source).toMatchObject({ phase: 'baseline', reason: 'compaction' })

    // A failed compaction end does not trigger a fresh baseline.
    agent.session.append('compaction/start', { compactionId: CompactionId('compact-2'), turn: null })
    agent.session.append('compaction/end', { compactionId: CompactionId('compact-2'), turn: null, error: 'failed' })
    await runTurn(harness.ctx, agent, 'third')
    expect(memoryMessages(await agent.session.readEvents())).toHaveLength(2)
  })

  it('keeps an inherited fork pin when its revision exists without injecting another baseline', async () => {
    const adapter = new MockAdapter([textResponse('parent'), textResponse('fork')])
    const harness = await setup(adapter)
    await harness.memory.write(harness.cwd, {
      path: 'system/style.md',
      content: memoryNote('Style', 'Use tabs.'),
    }, { kind: 'user' })
    const parent = await createTop(harness)
    await runTurn(harness.ctx, parent, 'parent prompt')
    const inherited = await parent.session.readEvents()
    expect(memoryMessages(inherited)).toHaveLength(1)

    const fork = (await harness.ctx.agents.createFromData(
      await harness.ctx.sessionData.create(
        sessionId('fork'),
        { cwd: harness.cwd, isSeeded: true, parentSession: parent.session.id },
        { seed: inherited, inheritedEventCount: SessionLogOffset(inherited.length) },
      ),
      { agentOptions: { provider: 'mock', model: 'mock' } },
    )).agent
    await runTurn(harness.ctx, fork, 'fork prompt')
    const forkLog = await fork.session.readEvents()
    expect(memoryMessages(forkLog)).toHaveLength(1)
    expect(memoryMessages(forkLog)[0]?.seq).toBe(memoryMessages(inherited)[0]?.seq)
    expect(ctxRequestText(adapter, 1)).toContain('Workspace memory reference')
  })

  it('keeps a resumed pin when its revision exists, updates after new commits, and resets when the revision is gone', async () => {
    const adapter = new MockAdapter([
      textResponse('original'),
      textResponse('resumed same'),
      textResponse('resumed update'),
      textResponse('resumed reset'),
    ])
    const harness = await setup(adapter)
    const initial = await harness.memory.write(harness.cwd, {
      path: 'system/style.md',
      content: memoryNote('Style', 'Use tabs.'),
    }, { kind: 'user' })
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const parent = await createTop(harness)
    await runTurn(harness.ctx, parent, 'original')
    const originalEvents = await parent.session.readEvents()
    expect(memoryMessages(originalEvents)).toHaveLength(1)

    const resumed = (await harness.ctx.agents.createFromData(
      await harness.ctx.sessionData.create(
        sessionId('resumed'),
        { cwd: harness.cwd },
        { seed: originalEvents },
      ),
      { agentOptions: { provider: 'mock', model: 'mock' } },
    )).agent
    await runTurn(harness.ctx, resumed, 'resumed same')
    expect(memoryMessages(await resumed.session.readEvents())).toHaveLength(1)

    const added = await harness.memory.write(harness.cwd, {
      path: 'notes/new.md',
      content: memoryNote('New', 'Added after the pin.'),
    }, { kind: 'user' })
    await runTurn(harness.ctx, resumed, 'resumed update')
    const updated = memoryMessages(await resumed.session.readEvents())
    expect(updated).toHaveLength(2)
    expect(updated[1]?.source).toMatchObject({
      phase: 'update',
      fromRevision: initial.revision,
      revision: added.revision,
    })
    const updatedEvents = await resumed.session.readEvents()

    // Remove the repository so the pinned revision no longer exists, then create a new history.
    await rm(identity.repositoryPath, { recursive: true, force: true })
    const replacement = await harness.memory.write(harness.cwd, {
      path: 'system/style.md',
      content: memoryNote('Style', 'Fresh history.'),
    }, { kind: 'user' })
    expect(replacement.revision).not.toBe(added.revision)
    const reset = (await harness.ctx.agents.createFromData(
      await harness.ctx.sessionData.create(
        sessionId('resumed-reset'),
        { cwd: harness.cwd },
        { seed: updatedEvents },
      ),
      { agentOptions: { provider: 'mock', model: 'mock' } },
    )).agent
    await runTurn(harness.ctx, reset, 'resumed reset')
    const resetMessages = memoryMessages(await reset.session.readEvents())
    expect(resetMessages).toHaveLength(3)
    expect(resetMessages[2]?.source).toMatchObject({
      phase: 'baseline',
      reset: true,
      reason: 'reset',
      revision: replacement.revision,
    })
    expect(resetMessages[2]?.text).toContain('The previously pinned memory revision is unavailable.')
  })

  it('runs /memory status/list/search/open without a model round trip and reports actionable errors', async () => {
    const adapter = new MockAdapter([])
    const harness = await setup(adapter)
    const agent = await createTop(harness)
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const runCommand = async (line: string, target: Agent = agent) => {
      const execution = await harness.ctx.commands.execute(target, line, [], new AbortController().signal)
      if (execution === undefined) throw new Error(`command did not resolve: ${line}`)
      return execution.result
    }

    const descriptor = harness.ctx.commands.list(agent).find(command => command.name === 'memory')
    expect(descriptor).toMatchObject({
      name: 'memory',
      description: 'Inspect and control the current workspace memory repository',
      input: { hint: '[status|list|search <query>|open|reflect [sessionId]|dream|retry [jobId]|jobs]' },
    })

    let result = await runCommand('/memory status')
    expect(result.kind).toBe('success')
    expect(result.text).toContain(`Identity: ${identity.id}`)
    expect(result.text).toContain(`Repository: ${identity.repositoryPath}`)
    expect(result.text).toContain('Revision: none')
    expect(result.text).toContain('Notes: 0 (0 system, 0 external)')
    expect(result.text).toContain('/memory [status|list|search <query>|open|reflect [sessionId]|dream|retry [jobId]|jobs]')

    await harness.memory.write(harness.cwd, {
      path: 'system/style.md',
      content: memoryNote('Style rules', 'Use tabs.'),
    }, { kind: 'user' })
    const written = await harness.memory.write(harness.cwd, {
      path: 'notes/deploy.md',
      content: memoryNote('Deploy steps', 'Run the smoke test before release.'),
    }, { kind: 'user' })

    result = await runCommand('/memory status')
    expect(result.kind).toBe('success')
    expect(result.text).toContain(`Revision: ${written.revision}`)
    expect(result.text).toContain('Notes: 2 (1 system, 1 external)')

    result = await runCommand('/memory list')
    expect(result.kind).toBe('success')
    expect(result.text).toContain(`Workspace memory notes (revision ${written.revision}):`)
    expect(result.text).toContain('notes/deploy.md — Deploy steps')
    expect(result.text).toContain('system/style.md — Style rules')

    result = await runCommand('/memory search smoke release')
    expect(result.kind).toBe('success')
    expect(result.text).toContain(`Workspace memory search for "smoke release" (revision ${written.revision}):`)
    expect(result.text).toContain('notes/deploy.md — Deploy steps')
    expect(result.text).toContain('Run the smoke test before release.')

    result = await runCommand('/memory search absent')
    expect(result).toEqual({ kind: 'success', text: 'No memory notes match "absent".' })

    result = await runCommand('/memory open')
    expect(result.kind).toBe('success')
    expect(result.text).toContain(`Memory repository: ${identity.repositoryPath}`)
    expect(result.text).toContain(`Runtime state: ${identity.runtimePath}`)

    result = await runCommand('/memory')
    expect(result.kind).toBe('success')
    expect(result.text).toContain('Workspace memory')

    for (const line of [
      '/memory search',
      '/memory search   ',
      '/memory status extra',
      '/memory list extra',
      '/memory open extra',
      '/memory unknown',
    ]) {
      const failed = await runCommand(line)
      expect(failed.kind).toBe('error')
      expect(failed.text).toContain('/memory')
    }

    expect(adapter.requests).toHaveLength(0)
    const log = await agent.session.readEvents()
    expect(log.filter(event => event.type === 'turn/start')).toHaveLength(0)
    expect(log.filter(event => event.type === 'command/run').length).toBeGreaterThan(0)

    const child = await createChild(harness, agent)
    const refused = await runCommand('/memory status', child)
    expect(refused.kind).toBe('error')
    expect(refused.text).toContain('top-level')
  })

  it('reports an actionable error when the session working directory is unavailable', async () => {
    const harness = await setup(new MockAdapter([]))
    const agent = await createTop(harness)
    await rm(harness.cwd, { recursive: true, force: true })
    const execution = await harness.ctx.commands.execute(agent, '/memory status', [], new AbortController().signal)
    expect(execution?.result.kind).toBe('error')
    expect(execution?.result.text).toContain('Check that the session working directory exists')
  })
})

function arrayField(record: Record<string, unknown> | undefined, field: string): unknown[] {
  const value = record?.[field]
  if (!Array.isArray(value)) throw new Error(`expected array field ${field}`)
  return value
}

function ctxRequestText(adapter: MockAdapter, index: number): string {
  const request = adapter.requests[index]
  if (request === undefined) throw new Error(`missing mock request ${index}`)
  return request.messages.map(message => messageText(message.content)).join('\n')
}
