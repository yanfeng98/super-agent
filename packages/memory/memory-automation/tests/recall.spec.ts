import { chmod, mkdir, mkdtemp, readFile, rm, stat, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { CompactionId } from '@deepseek-ai/dsh-compaction'
import { LlmAdapter, createUserMessage } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'
import { SessionLogOffset } from '@deepseek-ai/dsh-session'
import type { SessionId, UserMessage } from '@deepseek-ai/dsh-session'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { Agent } from '@deepseek-ai/dsh-agent'
import MemoryService from '@deepseek-ai/dsh-memory'
import type { Config as MemoryConfig } from '@deepseek-ai/dsh-memory'
import type { MemoryReminderSource } from '@deepseek-ai/dsh-memory-session'
import * as MemorySession from '@deepseek-ai/dsh-memory-session'
import MemoryAutomation from '@deepseek-ai/dsh-memory-automation'
import SubprocessLocal from '@deepseek-ai/dsh-subprocess-local'
import CommandRuntime from '@deepseek-ai/dsh-commands'
import {
  mountAgentLoopTestDependencies,
  mountAgentLoopTestHarness,
  type AgentLoopTestHarness,
} from '@deepseek-ai/dsh-agent-loop-testkit'
import { afterEach, describe, expect, it } from 'vitest'
import { textResponse, toolCallResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'
import { MAX_WAKE_LOG_BYTES, MAX_WAKE_RECORD_CHARS, appendRecallWakeRecord, boundRecallWakeRecord } from '../src/recall/records.ts'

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

type ScriptedResponse = StreamChunk[] | ((options: GenerateOptions) => StreamChunk[] | Promise<StreamChunk[]>)

class RecallAdapter extends LlmAdapter {
  readonly requests: GenerateOptions[] = []
  readonly mainRequests: GenerateOptions[] = []
  readonly judgeRequests: GenerateOptions[] = []
  private readonly mainQueue: ScriptedResponse[]
  private readonly judgeQueue: ScriptedResponse[]

  constructor(main: ScriptedResponse[] = [], judge: ScriptedResponse[] = []) {
    super()
    this.mainQueue = [...main]
    this.judgeQueue = [...judge]
  }

  override resolveModel(provider: string, model: string): Promise<{ provider: string; id: string; name: string }> {
    return Promise.resolve({ provider, id: model, name: model })
  }

  pushMain(...responses: ScriptedResponse[]): void {
    this.mainQueue.push(...responses)
  }

  pushJudge(...responses: ScriptedResponse[]): void {
    this.judgeQueue.push(...responses)
  }

  async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.requests.push(options)
    const purpose = options.purpose ?? ''
    if (options.purpose !== 'memory-recall' && purpose.startsWith('memory-')) {
      for (const chunk of textResponse('')) {
        if (options.signal?.aborted) throw new Error('aborted')
        yield chunk
      }
      return
    }
    const isJudge = options.purpose === 'memory-recall'
    if (isJudge) this.judgeRequests.push(options)
    else this.mainRequests.push(options)
    const queue = isJudge ? this.judgeQueue : this.mainQueue
    const entry = queue.shift()
    if (entry === undefined) throw new Error(`RecallAdapter: ${isJudge ? 'judge' : 'main'} script exhausted`)
    const chunks = typeof entry === 'function' ? await entry(options) : entry
    for (const chunk of chunks) {
      if (options.signal?.aborted) throw new Error('aborted')
      yield chunk
    }
  }
}

function registerTestFileTools(ctx: Context, cwd: string): void {
  const resolvePath = (args: { readonly file_path: string }): string => resolve(cwd, args.file_path)
  ctx.tools.register(defineTool({
    name: 'read',
    description: 'Test first-party file read.',
    parameters: { file_path: { type: 'string', required: true } },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: { path: { type: 'string', required: true } } },
      render: (_args, value) => [{ type: 'text', text: value.path }],
    },
    async execute(args) {
      const path = resolvePath(args)
      const info = await stat(path)
      if (!info.isFile()) throw new Error('not a file')
      return { path }
    },
  }))
  ctx.tools.register(defineTool({
    name: 'edit',
    description: 'Test first-party file edit.',
    parameters: {
      file_path: { type: 'string', required: true },
      old_string: { type: 'string', required: true },
      new_string: { type: 'string', required: true },
    },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: { path: { type: 'string', required: true } } },
      render: (_args, value) => [{ type: 'text', text: value.path }],
    },
    async execute(args) {
      const path = resolvePath(args)
      const info = await stat(path)
      if (!info.isFile()) throw new Error('not a file')
      return { path }
    },
  }))
  ctx.tools.register(defineTool({
    name: 'write',
    description: 'Test first-party file write.',
    parameters: {
      file_path: { type: 'string', required: true },
      content: { type: 'string', required: true },
    },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: { path: { type: 'string', required: true } } },
      render: (_args, value) => [{ type: 'text', text: value.path }],
    },
    async execute(args) {
      const path = resolvePath(args)
      await writeFile(path, args.content, 'utf8')
      return { path }
    },
  }))
}

interface Harness {
  readonly ctx: Context
  readonly root: string
  readonly cwd: string
  readonly harness: AgentLoopTestHarness
  readonly memory: MemoryService
  readonly adapter: RecallAdapter
  readonly waitCondition: { run: () => Promise<void> | void }
}

async function setup(options: {
  main?: ScriptedResponse[]
  judge?: ScriptedResponse[]
  config?: Omit<MemoryConfig, 'memoryRoot' | 'runtimeRoot'>
} = {}): Promise<Harness> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-memory-recall-'))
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
    ...options.config,
  })
  const harness = await mountAgentLoopTestHarness(ctx)
  const adapter = new RecallAdapter(options.main, options.judge)
  ctx.llm.registerAdapter(['mock'], adapter)
  const waitCondition: { run: () => Promise<void> | void } = { run: () => undefined }
  ctx.tools.register(defineTool({
    name: 'test_wait',
    description: 'Wait for a test condition.',
    parameters: {},
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    execute: async () => {
      await waitCondition.run()
      return 'ready'
    },
  }))
  await ctx.plugin(MemoryAutomation)
  await ctx.plugin(MemorySession)
  registerTestFileTools(ctx, cwd)
  return {
    ctx,
    root,
    cwd,
    harness,
    memory: ctx.memory,
    adapter,
    waitCondition,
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

async function waitUntil(predicate: () => Promise<boolean> | boolean, timeoutMs = 5_000): Promise<void> {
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

function allRequestText(request: GenerateOptions): string {
  return request.messages.map(message => messageText(message.content)).join('\n')
}

interface ReminderMessage {
  readonly seq: number
  readonly source: MemoryReminderSource
  readonly text: string
}

async function memoryReminders(agent: Agent): Promise<ReminderMessage[]> {
  const events = await agent.session.readEvents()
  return events.flatMap(event => event.type === 'user/message'
    && event.data.source.kind === 'memory'
    && event.data.source.phase === 'reminder'
    ? [{
      seq: event.seq,
      source: event.data.source,
      text: messageText(event.data.content),
    }]
    : [])
}

async function wakeRecords(identity: { readonly runtimePath: string }): Promise<Array<Record<string, unknown>>> {
  try {
    const text = await readFile(join(identity.runtimePath, 'recall', 'wakes.ndjson'), 'utf8')
    return text.split('\n').filter(line => line.trim() !== '').map(line => JSON.parse(line) as Record<string, unknown>)
  } catch {
    return []
  }
}

async function waitForWakeRecords(
  identity: { readonly runtimePath: string },
  count: number,
): Promise<Array<Record<string, unknown>>> {
  await waitUntil(async () => (await wakeRecords(identity)).length >= count)
  return wakeRecords(identity)
}

async function automationNotices(
  identity: { readonly runtimePath: string },
  sessionIdValue: string,
): Promise<Array<Record<string, unknown>>> {
  try {
    const text = await readFile(join(identity.runtimePath, 'automation.json'), 'utf8')
    const state = JSON.parse(text) as { notices?: Record<string, Array<Record<string, unknown>>> }
    return state.notices?.[sessionIdValue] ?? []
  } catch {
    return []
  }
}

const SEED_DEPLOY = async (harness: Harness): Promise<void> => {
  await harness.memory.write(harness.cwd, {
    path: 'notes/deploy.md',
    content: note('Publish release flow', 'Run the smoke test before publish.'),
  }, { kind: 'user' })
}

describe('recall sidecar candidate gating and delivery', () => {
  it('does not call the model without new candidates and excludes system, judged, and mentioned paths', async () => {
    const main = Array.from({ length: 5 }, () => textResponse('done'))
    const harness = await setup({ main, judge: [textResponse('silent')] })
    await harness.memory.write(harness.cwd, {
      path: 'system/guide.md',
      content: note('Publish guide', 'publish release guard'),
    }, { kind: 'user' })
    await harness.memory.write(harness.cwd, {
      path: 'notes/unrelated.md',
      content: note('Lunch plan', 'order sandwiches'),
    }, { kind: 'user' })
    await harness.memory.write(harness.cwd, {
      path: 'notes/deploy.md',
      content: note('Publish release flow', 'Run the smoke test before publish.'),
    }, { kind: 'user' })
    await harness.memory.write(harness.cwd, {
      path: 'alpha.md',
      content: note('Checklist', 'steps'),
    }, { kind: 'user' })
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const agent = await createTop(harness)

    await runTurn(harness.ctx, agent, 'what is the weather')
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(harness.adapter.judgeRequests).toHaveLength(0)

    await runTurn(harness.ctx, agent, 'publish release')
    await waitForWakeRecords(identity, 1)
    expect(harness.adapter.judgeRequests).toHaveLength(1)
    const judgeText = allRequestText(harness.adapter.judgeRequests[0]!)
    expect(judgeText).toContain('notes/deploy.md')
    expect(judgeText).not.toContain('system/guide.md')
    expect(judgeText).not.toContain('notes/unrelated.md')
    const firstRecord = (await wakeRecords(identity))[0]
    expect(firstRecord).toMatchObject({ status: 'silent', provider: 'mock', model: 'mock' })
    expect(firstRecord?.['cursorFrom']).toBeTypeOf('number')
    expect(firstRecord?.['cursorTo']).toBeTypeOf('number')
    expect(firstRecord?.['toolCalls']).toBe(0)
    expect(Array.isArray(firstRecord?.['paths'])).toBe(true)

    // The silent wake judged notes/deploy.md; a repeated prompt must not re-wake for it.
    await runTurn(harness.ctx, agent, 'publish release')
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(harness.adapter.judgeRequests).toHaveLength(1)

    // A note path mentioned in the transcript is excluded before wake.
    await runTurn(harness.ctx, agent, 'please check alpha.md')
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(harness.adapter.judgeRequests).toHaveLength(1)
    expect(await memoryReminders(agent)).toEqual([])
  })

  it('delivers an accepted reminder at the next request boundary with its source frame and records usage', async () => {
    const harness = await setup({
      main: [textResponse('first'), textResponse('second')],
      judge: [
        toolCallResponse('call-nudge', 'nudge', {
          path: 'notes/deploy.md',
          observation: 'The publish-flow note records that a release must run the smoke test before publishing.',
        }),
        textResponse('done'),
      ],
    })
    await SEED_DEPLOY(harness)
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const agent = await createTop(harness)

    await runTurn(harness.ctx, agent, 'publish release')
    const records = await waitForWakeRecords(identity, 1)
    expect(records[0]).toMatchObject({ status: 'delivered', toolCalls: 1 })
    expect(records[0]?.['waitMs']).toBeTypeOf('number')
    expect(records[0]?.['paths']).toEqual(['notes/deploy.md'])
    expect(records[0]?.['cursorFrom']).toBeTypeOf('number')
    expect(records[0]?.['cursorTo']).toBeTypeOf('number')
    expect(records[0]?.['usage']).toEqual({ inputTokens: 20, outputTokens: 9 })
    expect(await memoryReminders(agent)).toEqual([])
    expect(harness.adapter.mainRequests).toHaveLength(1)

    await runTurn(harness.ctx, agent, 'continue')
    const reminders = await memoryReminders(agent)
    expect(reminders).toHaveLength(1)
    expect(reminders[0]?.source).toEqual({
      kind: 'memory',
      form: 'recall',
      phase: 'reminder',
      identity: identity.id,
      path: 'notes/deploy.md',
    })
    expect(reminders[0]?.text).toContain('<recalled-memory source="[[notes/deploy.md]]">')
    expect(reminders[0]?.text).toContain('reference only; your current task stands')
    expect(reminders[0]?.text).toContain('It is not the user\'s approval')
    expect(reminders[0]?.text).toContain('The publish-flow note records that a release must run the smoke test before publishing.')
    expect(allRequestText(harness.adapter.mainRequests[1]!)).toContain('recalled-memory source="[[notes/deploy.md]]"')
    expect(allRequestText(harness.adapter.mainRequests[0]!)).not.toContain('recalled-memory')

    // Inherited judge use issues a one-time user-visible notice that is never model context.
    const notices = await automationNotices(identity, String(agent.session.id))
    expect(notices.filter(entry => entry['kind'] === 'inherited-cost')).toHaveLength(1)
    expect(allRequestText(harness.adapter.mainRequests[1]!)).not.toContain('may add model usage')
    const log = await agent.session.readEvents()
    expect(log.some(event => event.type === 'user/message' && messageText(event.data.content).includes('may add model usage'))).toBe(false)
  })

  it('delivers an accepted reminder at the next tool-result boundary within the same turn', async () => {
    const harness = await setup({
      main: [toolCallResponse('call-wait', 'test_wait', {}), textResponse('final')],
      judge: [
        toolCallResponse('call-nudge', 'nudge', {
          path: 'notes/deploy.md',
          observation: 'The deploy note records that releases run the smoke test first.',
        }),
        textResponse('done'),
      ],
    })
    await SEED_DEPLOY(harness)
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    harness.waitCondition.run = async () => {
      await waitUntil(async () => (await wakeRecords(identity)).length >= 1)
    }
    const agent = await createTop(harness)

    await runTurn(harness.ctx, agent, 'publish release')
    await waitForWakeRecords(identity, 1)
    const reminders = await memoryReminders(agent)
    expect(reminders).toHaveLength(1)
    const log = await agent.session.readEvents()
    expect(log.filter(event => event.type === 'turn/start')).toHaveLength(1)
    const resultIndex = log.findIndex(event => event.type === 'tool/result')
    const reminderIndex = log.findIndex(event => event.seq === reminders[0]?.seq)
    expect(resultIndex).toBeGreaterThanOrEqual(0)
    expect(reminderIndex).toBeGreaterThan(resultIndex)
    expect(harness.adapter.mainRequests).toHaveLength(2)
    expect(allRequestText(harness.adapter.mainRequests[1]!)).toContain('recalled-memory source="[[notes/deploy.md]]"')
    expect(allRequestText(harness.adapter.mainRequests[0]!)).not.toContain('recalled-memory')
  })

  it('holds a reminder after a streaming final answer and never wakes an idle session', async () => {
    let releaseJudge!: () => void
    const judgeGate = new Promise<void>((resolve) => { releaseJudge = resolve })
    const harness = await setup({
      main: [textResponse('final answer'), textResponse('second turn')],
      judge: [
        async () => {
          await judgeGate
          return toolCallResponse('call-nudge', 'nudge', {
            path: 'notes/deploy.md',
            observation: 'The deploy note records that releases run the smoke test first.',
          })
        },
        textResponse('done'),
      ],
    })
    await SEED_DEPLOY(harness)
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const agent = await createTop(harness)
    await runTurn(harness.ctx, agent, 'publish release')
    await waitUntil(() => harness.adapter.judgeRequests.length >= 1)
    releaseJudge()
    await waitForWakeRecords(identity, 1)
    await new Promise(resolve => setTimeout(resolve, 40))
    expect(harness.adapter.mainRequests).toHaveLength(1)
    expect(await memoryReminders(agent)).toEqual([])
    const log = await agent.session.readEvents()
    expect(log.filter(event => event.type === 'turn/start')).toHaveLength(1)

    await runTurn(harness.ctx, agent, 'next request')
    const reminders = await memoryReminders(agent)
    expect(reminders).toHaveLength(1)
    expect(harness.adapter.mainRequests).toHaveLength(2)
    expect(allRequestText(harness.adapter.mainRequests[1]!)).toContain('recalled-memory source="[[notes/deploy.md]]"')
  })

  it('keeps the shown ledger across compaction, resume, and fork', async () => {
    const harness = await setup({
      main: [
        textResponse('first'),
        textResponse('second'),
        textResponse('compacted'),
        textResponse('forked'),
        textResponse('resumed'),
      ],
      judge: [
        toolCallResponse('call-nudge', 'nudge', {
          path: 'notes/deploy.md',
          observation: 'The publish-flow note records that a release must run the smoke test before publishing.',
        }),
        textResponse('done'),
      ],
    })
    await SEED_DEPLOY(harness)
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const parent = await createTop(harness)
    await runTurn(harness.ctx, parent, 'publish release')
    await waitForWakeRecords(identity, 1)
    await runTurn(harness.ctx, parent, 'continue')
    expect(await memoryReminders(parent)).toHaveLength(1)
    expect(harness.adapter.judgeRequests).toHaveLength(2)

    // Accepted compaction retains the shown ledger and drops pending reminders (covered separately).
    parent.session.append('compaction/start', { compactionId: CompactionId('compact-1'), turn: null })
    parent.session.append('compaction/end', { compactionId: CompactionId('compact-1'), turn: null })
    await runTurn(harness.ctx, parent, 'publish release again')
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(harness.adapter.judgeRequests).toHaveLength(2)

    const inherited = await parent.session.readEvents()
    const fork = (await harness.ctx.agents.createFromData(
      await harness.ctx.sessionData.create(
        sessionId('fork'),
        { cwd: harness.cwd, isSeeded: true, parentSession: parent.session.id },
        { seed: inherited, inheritedEventCount: SessionLogOffset(inherited.length) },
      ),
      { agentOptions: { provider: 'mock', model: 'mock' } },
    )).agent
    await runTurn(harness.ctx, fork, 'publish release')
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(harness.adapter.judgeRequests).toHaveLength(2)

    const resumed = (await harness.ctx.agents.createFromData(
      await harness.ctx.sessionData.create(
        sessionId('resumed'),
        { cwd: harness.cwd },
        { seed: inherited },
      ),
      { agentOptions: { provider: 'mock', model: 'mock' } },
    )).agent
    await runTurn(harness.ctx, resumed, 'publish release')
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(harness.adapter.judgeRequests).toHaveLength(2)
  })

  it('drops pending reminders on an accepted compaction while keeping the shown ledger', async () => {
    const harness = await setup({
      main: [textResponse('first'), textResponse('second')],
      judge: [
        toolCallResponse('call-nudge', 'nudge', {
          path: 'notes/deploy.md',
          observation: 'The publish-flow note records that a release must run the smoke test before publishing.',
        }),
        textResponse('done'),
      ],
    })
    await SEED_DEPLOY(harness)
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const agent = await createTop(harness)
    await runTurn(harness.ctx, agent, 'publish release')
    await waitForWakeRecords(identity, 1)
    agent.session.append('compaction/start', { compactionId: CompactionId('compact-2'), turn: null })
    agent.session.append('compaction/end', { compactionId: CompactionId('compact-2'), turn: null })
    await runTurn(harness.ctx, agent, 'continue')
    expect(await memoryReminders(agent)).toEqual([])
    expect(allRequestText(harness.adapter.mainRequests[1]!)).not.toContain('recalled-memory')
    expect(harness.adapter.judgeRequests).toHaveLength(2)
  })

  it('allows one corrected retry after a rejected nudge and stops after a second rejection', async () => {
    const retry = await setup({
      main: [textResponse('first'), textResponse('second')],
      judge: [
        toolCallResponse('bad-1', 'nudge', {
          path: 'notes/forged.md',
          observation: 'The note records the check.',
        }),
        toolCallResponse('good-2', 'nudge', {
          path: 'notes/deploy.md',
          observation: 'The deploy note records that releases run the smoke test first.',
        }),
        textResponse('done'),
      ],
    })
    await SEED_DEPLOY(retry)
    const retryIdentity = await retry.memory.resolveIdentity(retry.cwd)
    const retryAgent = await createTop(retry)
    await runTurn(retry.ctx, retryAgent, 'publish release')
    await waitForWakeRecords(retryIdentity, 1)
    expect(retry.adapter.judgeRequests).toHaveLength(3)
    expect(allRequestText(retry.adapter.judgeRequests[1]!)).toContain('not an allowed candidate')
    expect(allRequestText(retry.adapter.judgeRequests[1]!)).toContain('retry once')
    await runTurn(retry.ctx, retryAgent, 'continue')
    const reminders = await memoryReminders(retryAgent)
    expect(reminders).toHaveLength(1)
    expect(reminders[0]?.text).toContain('The deploy note records that releases run the smoke test first.')
    const retryState = await retry.ctx.memory.snapshot(retry.cwd)
    expect(retryState.notes.some(entry => entry.path === 'notes/forged.md')).toBe(false)

    const rejected = await setup({
      main: [textResponse('first')],
      judge: [
        toolCallResponse('bad-1', 'nudge', {
          path: 'notes/deploy.md',
          observation: 'Never publish without the smoke test.',
        }),
        toolCallResponse('bad-2', 'nudge', {
          path: 'notes/deploy.md',
          observation: 'You must publish only after the smoke test.',
        }),
      ],
    })
    await SEED_DEPLOY(rejected)
    const rejectedIdentity = await rejected.memory.resolveIdentity(rejected.cwd)
    const rejectedAgent = await createTop(rejected)
    await runTurn(rejected.ctx, rejectedAgent, 'publish release')
    const records = await waitForWakeRecords(rejectedIdentity, 1)
    expect(records[0]?.['status']).toBe('gate_rejected')
    expect(rejected.adapter.judgeRequests).toHaveLength(2)
    expect(await memoryReminders(rejectedAgent)).toEqual([])
  })

  it('confines judge workspace reads and grep, spreads allowed paths from memory search, and excludes memory messages from session entries', async () => {
    const harness = await setup({
      main: [textResponse('first'), textResponse('second')],
      judge: [
        toolCallResponse('j0', 'read', { file_path: 'src/secret.txt' }),
        toolCallResponse('j1', 'read', { file_path: 'src/app.ts' }),
        toolCallResponse('j2', 'read', { file_path: '../outside.txt' }),
        toolCallResponse('j3', 'read', { file_path: 'link.txt' }),
        toolCallResponse('j4', 'grep', { pattern: 'SECRET_MARKER', path: '.' }),
        toolCallResponse('j5', 'memory_search', { query: 'secondterm' }),
        toolCallResponse('j6', 'session_entries', { after: -1 }),
        toolCallResponse('j7', 'nudge', {
          path: 'notes/second.md',
          observation: 'The second note records the secondterm constraint.',
        }),
        textResponse('done'),
      ],
    })
    const outside = join(harness.root, 'outside.txt')
    await writeFile(outside, 'OUTSIDE_SECRET\n')
    await mkdir(join(harness.cwd, 'src'))
    await writeFile(join(harness.cwd, 'src', 'app.ts'), 'const SECRET_MARKER = "publish";\n')
    const workspaceSecret = 'sk-live-1234567890abcdef'
    await writeFile(join(harness.cwd, 'src', 'secret.txt'), `token ${workspaceSecret}\n`)
    await writeFile(join(harness.cwd, '.gitignore'), 'ignored.txt\n')
    await writeFile(join(harness.cwd, 'ignored.txt'), 'SECRET_MARKER ignored\n')
    await symlink(outside, join(harness.cwd, 'link.txt'))
    await harness.memory.write(harness.cwd, {
      path: 'notes/candidate.md',
      content: note('candidateword details', 'candidateword only'),
    }, { kind: 'user' })
    await harness.memory.write(harness.cwd, {
      path: 'notes/second.md',
      content: note('secondterm details', 'secondterm constraint'),
    }, { kind: 'user' })
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const agent = await createTop(harness)
    await runTurn(harness.ctx, agent, 'candidateword task')
    await waitForWakeRecords(identity, 1)
    expect(harness.adapter.judgeRequests.length).toBeGreaterThanOrEqual(8)
    const lastJudge = harness.adapter.judgeRequests[harness.adapter.judgeRequests.length - 1]!
    const judgeText = allRequestText(lastJudge)
    expect(judgeText).toContain('SECRET_MARKER')
    expect(judgeText).toContain('src/app.ts')
    expect(judgeText).toContain('must not traverse outside the workspace')
    expect(judgeText).toContain('resolves outside the workspace')
    expect(judgeText).not.toContain('OUTSIDE_SECRET')
    expect(judgeText).not.toContain(workspaceSecret)
    expect(judgeText).toContain('token ***')
    expect(judgeText).toContain('notes/second.md')
    expect(judgeText).not.toContain('ignored.txt')
    expect(judgeText).not.toContain('Workspace memory reference')
    await runTurn(harness.ctx, agent, 'continue')
    expect(await memoryReminders(agent)).toHaveLength(1)
    expect((await memoryReminders(agent))[0]?.source.path).toBe('notes/second.md')
  })

  it('bounds judge tool calls and records budget exhaustion', async () => {
    const harness = await setup({
      main: [textResponse('first')],
      config: { recallMaxToolCalls: 1 },
      judge: [
        toolCallResponse('j1', 'read', { file_path: 'README.txt' }),
        toolCallResponse('j2', 'memory_search', { query: 'publish' }),
      ],
    })
    await writeFile(join(harness.cwd, 'README.txt'), 'publish release note\n')
    await SEED_DEPLOY(harness)
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const agent = await createTop(harness)
    await runTurn(harness.ctx, agent, 'publish release')
    const records = await waitForWakeRecords(identity, 1)
    expect(records[0]?.['status']).toBe('budget_exhausted')
    expect(records[0]?.['toolCalls']).toBe(1)
    expect(harness.adapter.judgeRequests).toHaveLength(2)
    expect(await memoryReminders(agent)).toEqual([])
  })

  it('allows a nudge submission after the read-only tool-call budget is exhausted', async () => {
    const harness = await setup({
      main: [textResponse('first'), textResponse('second')],
      config: { recallMaxToolCalls: 1 },
      judge: [
        toolCallResponse('j1', 'read', { file_path: 'README.txt' }),
        toolCallResponse('j2', 'nudge', {
          path: 'notes/deploy.md',
          observation: 'The deploy note records that releases run the smoke test first.',
        }),
        textResponse('done'),
      ],
    })
    await writeFile(join(harness.cwd, 'README.txt'), 'publish release note\n')
    await SEED_DEPLOY(harness)
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const agent = await createTop(harness)
    await runTurn(harness.ctx, agent, 'publish release')
    const records = await waitForWakeRecords(identity, 1)
    expect(records[0]?.['status']).toBe('delivered')
    expect(records[0]?.['toolCalls']).toBe(2)
    await runTurn(harness.ctx, agent, 'continue')
    expect(await memoryReminders(agent)).toHaveLength(1)
  })

  it('records slot busy without a model call and retries pending candidates on the next hook', async () => {
    const harness = await setup({
      main: [textResponse('first'), textResponse('second')],
      config: { recallWakeConcurrency: 1, recallSlotWaitMs: 50 },
      judge: [textResponse('silent')],
    })
    await SEED_DEPLOY(harness)
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const slotsDir = join(identity.runtimePath, 'recall', 'slots')
    await mkdir(slotsDir, { recursive: true })
    const lock = join(slotsDir, 'slot-0.lock')
    await writeFile(lock, JSON.stringify({ token: 'busy', pid: process.pid, createdAt: Date.now() }))
    const agent = await createTop(harness)
    await runTurn(harness.ctx, agent, 'publish release')
    const records = await waitForWakeRecords(identity, 1)
    expect(records[0]?.['status']).toBe('slot_busy')
    expect(records[0]?.['waitMs']).toBeGreaterThanOrEqual(40)
    expect(harness.adapter.judgeRequests).toHaveLength(0)

    await unlink(lock)
    await runTurn(harness.ctx, agent, 'publish release again')
    const after = await waitForWakeRecords(identity, 2)
    expect(after[1]?.['status']).toBe('silent')
    expect(harness.adapter.judgeRequests).toHaveLength(1)
  })

  it('surfaces a one-time configuration notice without failing the task and preserves candidates', async () => {
    const harness = await setup({
      main: [
        async () => {
          await new Promise(resolve => setTimeout(resolve, 60))
          return textResponse('first')
        },
      ],
      config: {
        memoryModel: { provider: 'missing-provider', model: 'ghost' },
        recallBackoffBaseMs: 5,
        recallBackoffMaxMs: 5,
      },
    })
    await SEED_DEPLOY(harness)
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const agent = await createTop(harness)
    await runTurn(harness.ctx, agent, 'publish release')
    await waitUntil(async () => (await wakeRecords(identity)).length >= 2)
    const records = await wakeRecords(identity)
    expect(records.every(entry => entry['status'] === 'model_unavailable')).toBe(true)
    expect(harness.adapter.judgeRequests).toHaveLength(0)
    expect(harness.adapter.mainRequests).toHaveLength(1)
    const reminders = await memoryReminders(agent)
    expect(reminders).toEqual([])
    const notices = await automationNotices(identity, String(agent.session.id))
    expect(notices.filter(entry => entry['kind'] === 'recall-config')).toHaveLength(1)
    const notice = notices.find(entry => entry['kind'] === 'recall-config')
    expect(String(notice?.['text'])).toContain('Memory recall is unavailable')
    expect(String(notice?.['text'])).toContain('recovers on the next prompt')
  })

  it('issues one gate notice after consecutive diagnostic failures without failing the task', async () => {
    const failures = Array.from({ length: 12 }, () => (() => errorChunks('judge exploded')))
    const harness = await setup({
      main: [
        async () => {
          await new Promise(resolve => setTimeout(resolve, 90))
          return textResponse('main survived')
        },
      ],
      judge: failures,
      config: { recallBackoffBaseMs: 5, recallBackoffMaxMs: 5 },
    })
    await SEED_DEPLOY(harness)
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const agent = await createTop(harness)
    await runTurn(harness.ctx, agent, 'publish release')
    await waitUntil(async () => (await wakeRecords(identity)).length >= 3)
    const records = await wakeRecords(identity)
    expect(records.slice(0, 3).every(entry => entry['status'] === 'error')).toBe(true)
    expect(harness.adapter.mainRequests).toHaveLength(1)
    const log = await agent.session.readEvents()
    expect(log.some(event => event.type === 'assistant/message' && messageText(event.data.message.content).includes('main survived'))).toBe(true)
    const notices = await automationNotices(identity, String(agent.session.id))
    expect(notices.filter(entry => entry['kind'] === 'recall-gate')).toHaveLength(1)
    expect(notices.filter(entry => entry['kind'] === 'inherited-cost')).toHaveLength(1)
  })

  it('resends a bounded reseed envelope with rejected paths and task summary after context budget pressure', async () => {
    const harness = await setup({
      main: [textResponse('first'), textResponse('second')],
      judge: [textResponse('silent'), textResponse('silent')],
      config: { recallContextBudgetTokens: 50, recallReseedFraction: 0.5 },
    })
    await harness.memory.write(harness.cwd, {
      path: 'notes/alpha.md',
      content: note('alpha token', 'alpha token details'),
    }, { kind: 'user' })
    await harness.memory.write(harness.cwd, {
      path: 'notes/beta.md',
      content: note('beta token', 'beta token details'),
    }, { kind: 'user' })
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const agent = await createTop(harness)
    await runTurn(harness.ctx, agent, 'alpha task')
    await waitForWakeRecords(identity, 1)
    expect(allRequestText(harness.adapter.judgeRequests[0]!)).toContain('<recall-seed>')
    await runTurn(harness.ctx, agent, 'beta task')
    await waitForWakeRecords(identity, 2)
    const secondJudge = allRequestText(harness.adapter.judgeRequests[1]!)
    expect(secondJudge).toContain('<recall-reseed>')
    expect(secondJudge).toContain('already rejected paths')
    expect(secondJudge).toContain('notes/alpha.md')
    expect(secondJudge).toContain('task summary')
    expect(secondJudge).toContain('beta task')
    const notices = await automationNotices(identity, String(agent.session.id))
    expect(notices.filter(entry => entry['kind'] === 'inherited-cost')).toHaveLength(1)
  })

  it('defers candidates during cooldown without dropping them and does not charge empty wakes', async () => {
    const harness = await setup({
      main: [textResponse('one'), textResponse('two'), textResponse('three'), textResponse('four')],
      judge: [
        textResponse('silent'),
        toolCallResponse('nudge-beta', 'nudge', {
          path: 'notes/beta.md',
          observation: 'The beta note records the beta constraint.',
        }),
        toolCallResponse('nudge-gamma', 'nudge', {
          path: 'notes/gamma.md',
          observation: 'The gamma note records the gamma constraint.',
        }),
      ],
      config: { recallWakesPerWindow: 1, recallCooldownMs: 250, recallMaxCandidates: 1 },
    })
    for (const name of ['alpha', 'beta', 'gamma']) {
      await harness.memory.write(harness.cwd, {
        path: `notes/${name}.md`,
        content: note(`${name} token`, `${name} token details`),
      }, { kind: 'user' })
    }
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const agent = await createTop(harness)
    await runTurn(harness.ctx, agent, 'alpha token')
    expect((await waitForWakeRecords(identity, 1))[0]?.['status']).toBe('silent')
    expect(harness.adapter.judgeRequests).toHaveLength(1)

    // Silent wakes consume no allowance, so beta can wake despite the cooldown.
    await runTurn(harness.ctx, agent, 'beta token')
    expect((await waitForWakeRecords(identity, 2))[1]?.['status']).toBe('delivered')
    expect(harness.adapter.judgeRequests).toHaveLength(2)

    // Beta consumed the allowance; gamma stays pending during cooldown without a judge call.
    await runTurn(harness.ctx, agent, 'gamma token')
    await new Promise(resolve => setTimeout(resolve, 60))
    expect(harness.adapter.judgeRequests).toHaveLength(2)
    expect(await wakeRecords(identity)).toHaveLength(2)
    expect((await memoryReminders(agent)).map(reminder => reminder.source.path)).toEqual(['notes/beta.md'])

    await new Promise(resolve => setTimeout(resolve, 320))
    await runTurn(harness.ctx, agent, 'gamma token again')
    expect((await waitForWakeRecords(identity, 3))[2]?.['status']).toBe('delivered')
    expect(harness.adapter.judgeRequests).toHaveLength(3)
  })

  it('bounds a hung judge wake by its deadline without failing the task', async () => {
    let judgeAborted = false
    const harness = await setup({
      main: [textResponse('answer completed')],
      judge: [
        async options => new Promise<StreamChunk[]>((_resolve, reject) => {
          const abort = (): void => {
            judgeAborted = true
            reject(new Error('aborted'))
          }
          if (options.signal?.aborted) { abort(); return }
          options.signal?.addEventListener('abort', abort, { once: true })
        }),
      ],
      config: { recallWakeDeadlineMs: 40, recallBackoffBaseMs: 5_000, recallBackoffMaxMs: 5_000 },
    })
    await SEED_DEPLOY(harness)
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const agent = await createTop(harness)
    await runTurn(harness.ctx, agent, 'publish release')
    const records = await waitForWakeRecords(identity, 1)
    expect(records[0]?.['status']).toBe('timeout')
    expect(Number(records[0]?.['elapsedMs'])).toBeGreaterThanOrEqual(30)
    expect(judgeAborted).toBe(true)
    expect(harness.adapter.mainRequests).toHaveLength(1)
    const log = await agent.session.readEvents()
    expect(log.some(event => event.type === 'assistant/message' && messageText(event.data.message.content).includes('answer completed'))).toBe(true)
    expect(await memoryReminders(agent)).toEqual([])
  })

  it('aborts an in-flight judge when the session closes', async () => {
    let judgeAborted = false
    const harness = await setup({
      main: [textResponse('answer')],
      judge: [
        async options => new Promise<StreamChunk[]>((_resolve, reject) => {
          const abort = (): void => {
            judgeAborted = true
            reject(new Error('aborted'))
          }
          if (options.signal?.aborted) { abort(); return }
          options.signal?.addEventListener('abort', abort, { once: true })
        }),
      ],
    })
    await SEED_DEPLOY(harness)
    const identity = await harness.memory.resolveIdentity(harness.cwd)
    const handle = await harness.ctx.agents.create({
      sessionId: sessionId('closable'),
      agentOptions: { provider: 'mock', model: 'mock' },
      meta: { cwd: harness.cwd },
    })
    await runTurn(harness.ctx, handle.agent, 'publish release')
    await waitUntil(() => harness.adapter.judgeRequests.length >= 1)
    await handle.dispose()
    await waitUntil(async () => (await wakeRecords(identity)).some(record => record['status'] === 'closed'))
    expect(judgeAborted).toBe(true)
    expect(await memoryReminders(handle.agent)).toEqual([])
  })
})

describe('recall archive and configuration contracts', () => {
  it('bounds and redacts local wake records', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-recall-records-'))
    const mask = (text: string): string => text.replaceAll('sk-secret-token', '***')
    const record = boundRecallWakeRecord({
      status: 'error',
      reason: `failed at /home/private/workspace with sk-secret-token ${'x'.repeat(4_000)}`,
      provider: 'provider',
      model: 'model',
      cursorFrom: 1,
      cursorTo: 9,
      toolCalls: 2,
      elapsedMs: 120,
      waitMs: 5,
      usage: { inputTokens: 10, outputTokens: 20 },
      paths: ['notes/sk-secret-token.md', ...Array.from({ length: 30 }, (_, index) => `notes/n${index}.md`)],
      candidateCount: 2,
    }, mask, '/home/private/workspace')
    const serialized = JSON.stringify(record)
    expect(serialized.length).toBeLessThanOrEqual(MAX_WAKE_RECORD_CHARS)
    expect(serialized).not.toContain('sk-secret-token')
    expect(serialized).not.toContain('/home/private/workspace')
    expect(String(record['reason'])).toContain('<workspace>')
    expect((record['paths'] as string[]).length).toBeLessThanOrEqual(20)

    for (let index = 0; index < 800; index += 1) {
      await appendRecallWakeRecord(root, {
        status: 'silent',
        reason: `record ${index} ${'y'.repeat(250)} sk-secret-token`,
        cursorFrom: index,
        cursorTo: index,
        toolCalls: 0,
        elapsedMs: 1,
        waitMs: 0,
      }, mask, '/home/private/workspace')
    }
    const file = join(root, 'recall', 'wakes.ndjson')
    const text = await readFile(file, 'utf8')
    expect(text).not.toContain('sk-secret-token')
    const lines = text.split('\n').filter(line => line.trim() !== '')
    expect(lines.length).toBeLessThan(800)
    expect(Buffer.byteLength(text, 'utf8')).toBeLessThanOrEqual(MAX_WAKE_LOG_BYTES)
    await rm(root, { recursive: true, force: true })
  })

  it('rejects invalid recall configuration at plugin load', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-recall-config-'))
    const ctx = new Context()
    cleanups.push({ ctx, root })
    await ctx.plugin(SubprocessLocal)
    for (const [config, field] of [
      [{ recallMaxCandidates: 6 }, 'recallMaxCandidates'],
      [{ recallReseedFraction: 0 }, 'recallReseedFraction'],
      [{ recallBackoffBaseMs: 100, recallBackoffMaxMs: 50 }, 'recallBackoffMaxMs'],
      [{ recallWakesPerWindow: 0 }, 'recallWakesPerWindow'],
    ] as const) {
      await expect(ctx.plugin(MemoryService, {
        memoryRoot: join(root, 'memory'),
        runtimeRoot: join(root, 'runtime'),
        ...config,
      })).rejects.toThrow(new RegExp(field, 'u'))
    }
  })
})


describe('cross-project read-only recall', () => {
  async function externalProject(harness: Harness, name: string, notes: Array<{ path: string; content: string }>) {
    const dir = join(harness.root, name)
    await mkdir(join(dir, 'src'), { recursive: true })
    const file = join(dir, 'src', 'app.ts')
    await writeFile(file, 'export const value = 1\n')
    for (const entry of notes) {
      await harness.memory.write(dir, entry, { kind: 'user' })
    }
    const identity = await harness.memory.resolveIdentity(dir)
    return { dir, file, identity }
  }

  function qualifiedPath(identityId: string, path: string): string {
    return `@project/${encodeURIComponent(identityId)}/${path}`
  }

  async function currentIdentity(harness: Harness) {
    return harness.memory.resolveIdentity(harness.cwd)
  }

  it('mentions external notes only after a successful first-party read, edit, or write touches their project', async () => {
    const harness = await setup({
      main: [],
      judge: [textResponse('silent'), textResponse('silent'), textResponse('silent')],
    })
    const projectA = await externalProject(harness, 'project-a', [
      { path: 'notes/guide.md', content: note('alphaterm guide', 'alphaterm') },
    ])
    const projectB = await externalProject(harness, 'project-b', [
      { path: 'notes/guide.md', content: note('betaterm guide', 'betaterm') },
    ])
    const projectC = await externalProject(harness, 'project-c', [
      { path: 'notes/guide.md', content: note('gammaterm guide', 'gammaterm') },
    ])
    harness.adapter.pushMain(
      toolCallResponse('missing-read', 'read', { file_path: join(projectA.dir, 'missing.ts') }),
      textResponse('missing handled'),
      textResponse('no wake'),
      toolCallResponse('call-read', 'read', { file_path: projectA.file }),
      toolCallResponse('call-edit', 'edit', {
        file_path: projectB.file,
        old_string: '1',
        new_string: '2',
      }),
      toolCallResponse('call-write', 'write', {
        file_path: join(projectC.dir, 'src', 'new.ts'),
        content: 'export const next = 2\n',
      }),
      textResponse('touched'),
      textResponse('a done'),
      textResponse('b done'),
      textResponse('c done'),
    )
    const agent = await createTop(harness)
    await runTurn(harness.ctx, agent, 'inspect missing')
    await runTurn(harness.ctx, agent, 'alphaterm')
    await new Promise(resolve => setTimeout(resolve, 60))
    expect(harness.adapter.judgeRequests).toHaveLength(0)
    await runTurn(harness.ctx, agent, 'inspect project files')
    await runTurn(harness.ctx, agent, 'alphaterm')
    await waitForWakeRecords(await currentIdentity(harness), 1)
    expect(harness.adapter.judgeRequests).toHaveLength(1)
    expect(allRequestText(harness.adapter.judgeRequests[0]!))
      .toContain(qualifiedPath(projectA.identity.id, 'notes/guide.md'))
    await runTurn(harness.ctx, agent, 'betaterm')
    await waitForWakeRecords(await currentIdentity(harness), 2)
    expect(harness.adapter.judgeRequests).toHaveLength(2)
    expect(allRequestText(harness.adapter.judgeRequests[1]!))
      .toContain(qualifiedPath(projectB.identity.id, 'notes/guide.md'))
    await runTurn(harness.ctx, agent, 'gammaterm')
    await waitForWakeRecords(await currentIdentity(harness), 3)
    expect(harness.adapter.judgeRequests).toHaveLength(3)
    expect(allRequestText(harness.adapter.judgeRequests[2]!))
      .toContain(qualifiedPath(projectC.identity.id, 'notes/guide.md'))
  })

  it('collects a newly touched external project candidate in the same turn from the captured query', async () => {
    const harness = await setup({ main: [], judge: [] })
    const external = await externalProject(harness, 'external', [
      { path: 'notes/guide.md', content: note('kangarooterm guide', 'kangarooterm details') },
    ])
    const label = qualifiedPath(external.identity.id, 'notes/guide.md')
    harness.adapter.pushMain(
      toolCallResponse('read-external', 'read', { file_path: external.file }),
      textResponse('done'),
      textResponse('next done'),
    )
    harness.adapter.pushJudge(
      toolCallResponse('nudge', 'nudge', {
        path: label,
        observation: 'The external guide records the kangarooterm convention.',
      }),
      textResponse('done'),
    )
    const agent = await createTop(harness)
    await runTurn(harness.ctx, agent, 'kangarooterm')
    await waitForWakeRecords(await currentIdentity(harness), 1)
    expect(harness.adapter.judgeRequests).toHaveLength(2)
    expect(allRequestText(harness.adapter.judgeRequests[0]!)).toContain(label)
    await runTurn(harness.ctx, agent, 'next')
    const reminders = await memoryReminders(agent)
    expect(reminders).toHaveLength(1)
    expect(reminders[0]?.source).toEqual({
      kind: 'memory',
      form: 'recall',
      phase: 'reminder',
      identity: external.identity.id,
      path: 'notes/guide.md',
    })
    expect(reminders[0]?.text).toContain(`source="[[${label}]]"`)
  })

  it('keeps only the three most recently touched projects eligible and ignores non-first-party or failed calls', async () => {
    const harness = await setup({
      main: [],
      judge: [textResponse('silent')],
    })
    const projects = []
    for (const [name, term] of [
      ['project-a', 'alphaterm'],
      ['project-b', 'betaterm'],
      ['project-c', 'gammaterm'],
      ['project-d', 'deltaterm'],
    ] as const) {
      projects.push(await externalProject(harness, name, [
        { path: 'notes/guide.md', content: note(`${term} guide`, `${term} details`) },
      ]))
    }
    harness.ctx.tools.register(defineTool({
      name: 'not_first_party',
      description: 'A non first-party tool that reports an external path.',
      parameters: { file_path: { type: 'string', required: true } },
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { path: { type: 'string', required: true } } },
        render: (_args, value) => [{ type: 'text', text: value.path }],
      },
      async execute(args) {
        return { path: args.file_path }
      },
    }))
    harness.adapter.pushMain(
      toolCallResponse('touch-a', 'read', { file_path: projects[0]!.file }),
      toolCallResponse('touch-b', 'read', { file_path: projects[1]!.file }),
      toolCallResponse('touch-c', 'read', { file_path: projects[2]!.file }),
      toolCallResponse('touch-d', 'read', { file_path: projects[3]!.file }),
      toolCallResponse('other-tool', 'not_first_party', { file_path: projects[0]!.file }),
      textResponse('touched'),
      textResponse('alpha no'),
      textResponse('alpha still no'),
      textResponse('delta done'),
    )
    const agent = await createTop(harness)
    await runTurn(harness.ctx, agent, 'touch files')
    await runTurn(harness.ctx, agent, 'alphaterm')
    await new Promise(resolve => setTimeout(resolve, 60))
    expect(harness.adapter.judgeRequests).toHaveLength(0)
    await runTurn(harness.ctx, agent, 'deltaterm')
    await waitForWakeRecords(await currentIdentity(harness), 1)
    expect(harness.adapter.judgeRequests).toHaveLength(1)
    expect(allRequestText(harness.adapter.judgeRequests[0]!))
      .toContain(qualifiedPath(projects[3]!.identity.id, 'notes/guide.md'))
  })

  it('reserves at most half a wake candidate allowance for external projects', async () => {
    const harness = await setup({
      main: [],
      judge: [textResponse('silent')],
      config: { recallMaxCandidates: 4 },
    })
    await harness.memory.write(harness.cwd, {
      path: 'notes/current.md',
      content: note('sharedterm current', 'sharedterm current details'),
    }, { kind: 'user' })
    const external = await externalProject(harness, 'external', [
      { path: 'notes/ext1.md', content: note('sharedterm ext one', 'sharedterm') },
      { path: 'notes/ext2.md', content: note('sharedterm ext two', 'sharedterm') },
      { path: 'notes/ext3.md', content: note('sharedterm ext three', 'sharedterm') },
    ])
    harness.adapter.pushMain(
      toolCallResponse('touch-real', 'read', { file_path: external.file }),
      textResponse('done'),
      textResponse('shared done'),
    )
    const agent = await createTop(harness)
    await runTurn(harness.ctx, agent, 'inspect files')
    await runTurn(harness.ctx, agent, 'sharedterm details')
    await waitForWakeRecords(await currentIdentity(harness), 1)
    expect(harness.adapter.judgeRequests).toHaveLength(1)
    const text = allRequestText(harness.adapter.judgeRequests[0]!)
    expect(text).toContain('notes/current.md')
    expect(text).toContain(qualifiedPath(external.identity.id, 'notes/ext1.md'))
    expect(text).toContain(qualifiedPath(external.identity.id, 'notes/ext2.md'))
    expect(text).not.toContain('notes/ext3.md')
  })

  it('qualifies ledger and reminder paths by identity and keeps cross-project reads read-only', async () => {
    const harness = await setup({
      main: [],
      judge: [],
    })
    await harness.memory.write(harness.cwd, {
      path: 'system/current.md',
      content: note('Current rules', 'CURRENT_SYSTEM_RULE'),
    }, { kind: 'user' })
    await harness.memory.write(harness.cwd, {
      path: 'notes/deploy.md',
      content: note('alphaflow deploy', 'alphaflow current deploy flow'),
    }, { kind: 'user' })
    const external = await externalProject(harness, 'external', [
      { path: 'system/hidden.md', content: note('alphaflow hidden', 'EXTERNAL_SYSTEM_MARKER') },
      { path: 'notes/deploy.md', content: note('alphaflow external', 'EXTERNAL_BODY_MARKER externalflow') },
    ])
    const externalLabel = qualifiedPath(external.identity.id, 'notes/deploy.md')
    const externalRevision = (await harness.memory.snapshot(external.dir)).revision
    harness.adapter.pushMain(
      toolCallResponse('touch-real', 'read', { file_path: external.file }),
      textResponse('touched'),
      textResponse('first result'),
      textResponse('second result'),
    )
    harness.adapter.pushJudge(
      toolCallResponse('search', 'memory_search', { query: 'externalflow' }),
      toolCallResponse('read', 'memory_read', { path: externalLabel }),
      toolCallResponse('unknown', 'memory_read', { path: '@project/%2Funknown%2Fproject/notes/deploy.md' }),
      toolCallResponse('nudge-current', 'nudge', {
        path: 'notes/deploy.md',
        observation: 'The current deploy note records the local alphaflow release rule.',
      }),
      toolCallResponse('nudge-external', 'nudge', {
        path: externalLabel,
        observation: 'The external deploy note records the externalflow release rule.',
      }),
      textResponse('done'),
    )
    const agent = await createTop(harness)
    await runTurn(harness.ctx, agent, 'look at file')
    await runTurn(harness.ctx, agent, 'alphaflow deploy')
    await waitForWakeRecords(await currentIdentity(harness), 1)
    expect(harness.adapter.judgeRequests.length).toBeGreaterThanOrEqual(5)
    const judgeText = allRequestText(harness.adapter.judgeRequests[harness.adapter.judgeRequests.length - 1]!)
    expect(judgeText).toContain(externalLabel)
    expect(judgeText).toContain('EXTERNAL_BODY_MARKER')
    expect(judgeText).toContain('not in a known workspace memory identity')
    expect(judgeText).not.toContain('EXTERNAL_SYSTEM_MARKER')
    await runTurn(harness.ctx, agent, 'next request')
    const reminders = await memoryReminders(agent)
    expect(reminders).toHaveLength(2)
    const currentId = (await currentIdentity(harness)).id
    expect(reminders.map(reminder => ({
      identity: reminder.source.identity,
      path: reminder.source.path,
    }))).toEqual([
      { identity: currentId, path: 'notes/deploy.md' },
      { identity: external.identity.id, path: 'notes/deploy.md' },
    ])
    expect(reminders[0]?.text).toContain('<recalled-memory source="[[notes/deploy.md]]">')
    expect(reminders[1]?.text).toContain(`<recalled-memory source="[[${externalLabel}]]">`)
    const mainText = harness.adapter.mainRequests.map(allRequestText).join('\n')
    expect(mainText).toContain('CURRENT_SYSTEM_RULE')
    expect(mainText).not.toContain('EXTERNAL_BODY_MARKER')
    expect(mainText).not.toContain('EXTERNAL_SYSTEM_MARKER')
    expect((await harness.memory.snapshot(external.dir)).revision).toBe(externalRevision)
  })

  it('continues current-workspace recall when one touched external repository is unreadable', async () => {
    const harness = await setup({
      main: [],
      judge: [textResponse('silent')],
    })
    await harness.memory.write(harness.cwd, {
      path: 'notes/current.md',
      content: note('surviveterm current', 'surviveterm current details'),
    }, { kind: 'user' })
    const external = await externalProject(harness, 'external', [
      { path: 'notes/external.md', content: note('surviveterm external', 'surviveterm external details') },
    ])
    harness.adapter.pushMain(
      toolCallResponse('touch-real', 'read', { file_path: external.file }),
      textResponse('done'),
      textResponse('main survived'),
    )
    const agent = await createTop(harness)
    await runTurn(harness.ctx, agent, 'inspect files')
    const gitDir = join(external.identity.repositoryPath, '.git')
    await chmod(gitDir, 0o000)
    try {
      await runTurn(harness.ctx, agent, 'surviveterm details')
      await waitForWakeRecords(await currentIdentity(harness), 1)
      expect(harness.adapter.judgeRequests).toHaveLength(1)
      const judgeText = allRequestText(harness.adapter.judgeRequests[0]!)
      expect(judgeText).toContain('notes/current.md')
      expect(judgeText).not.toContain(qualifiedPath(external.identity.id, 'notes/external.md'))
      const log = await agent.session.readEvents()
      expect(log.some(event => event.type === 'assistant/message'
        && messageText(event.data.message.content).includes('main survived'))).toBe(true)
    } finally {
      await chmod(gitDir, 0o755)
    }
  })
})
