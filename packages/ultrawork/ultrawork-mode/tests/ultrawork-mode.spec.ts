import { describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import {
  createUnpublishedSession, MemorySessionDataService,
} from '@deepseek-ai/dsh-agent-loop-testkit'
import { brandString } from '@deepseek-ai/dsh-brand'
import { KNOWN_SESSION_EVENT_TYPES, SESSION_FORMAT_VERSION, type SessionEvent, type SessionId, type UserMessage } from '@deepseek-ai/dsh-session'
import type { Session } from '@deepseek-ai/dsh-session-store'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { ToolCallId } from '@deepseek-ai/dsh-llm/types'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime, { type ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import AgentRegistry, { agentEvents, type Agent, type SessionStartSource } from '@deepseek-ai/dsh-agent'
import CommandRuntime from '@deepseek-ai/dsh-commands'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import { createScope } from '@deepseek-ai/dsh-scope'
import { ToolStep } from '@deepseek-ai/dsh-tools/pipeline'
import PlanModeController from '@deepseek-ai/dsh-plan-mode'
import UltraworkModeController, { type UltraworkModeConfig } from '../src/index.ts'
import { resolveConfig } from '../src/config.ts'
import { ULTRAWORK_DIRECTIVE } from '../src/directive.ts'
import { ultraworkProjectionDefinition } from '../src/projection.ts'
import { ULTRAWORK_DONE } from '../src/names.ts'
import type { UltraworkUnitState } from '../src/types.ts'

let callCounter = 0

/** Execute ultrawork_done through the real tool pipeline. */
function call(ctx: Context, agent?: Agent, args: unknown = {}): Promise<ToolExecutionResult> {
  return executeToolFixture(ctx, {
    callId: brandString<ToolCallId>(`call-done-${++callCounter}`),
    name: ULTRAWORK_DONE,
    arguments: args,
    signal: new AbortController().signal,
    ...agent === undefined ? {} : { agent },
  })
}

function modeEvents(session: Session): { active: boolean }[] {
  return session.snapshotEvents()
    .filter(event => event.type === 'ultrawork/mode')
    .map(event => event.data)
}

/** Fold the log with the projection unit's own fold, as replay does. */
function foldUltrawork(events: readonly SessionEvent[], end = events.length): UltraworkUnitState {
  let state = ultraworkProjectionDefinition.init()
  let index = 0
  for (const event of events) {
    if (index >= end) break
    index++
    state = ultraworkProjectionDefinition.apply(state, event)
  }
  return state
}

async function mountProjectionSeam(ctx: Context): Promise<void> {
  await ctx.plugin(MemorySessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(AgentRegistry)
}

async function setup(config?: UltraworkModeConfig): Promise<Context> {
  const ctx = new Context()
  await mountProjectionSeam(ctx)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(NativeToolRegistry)
  await ctx.plugin(UltraworkModeController, config)
  return ctx
}

const COEXISTENCE_PLAN_SECTION = 'Test plan-mode instructions for coexistence.'

/** Mount both modes in one context so the directive seam sees a real plan-mode read. */
async function coexistenceSetup(): Promise<Context> {
  const ctx = await setup()
  await ctx.plugin(PlanModeController, { section: COEXISTENCE_PLAN_SECTION })
  return ctx
}

async function agentWithSession(
  ctx: Context,
  id = 'agent-1',
  { active, owner, logged = active === undefined ? [] : [active], source = 'startup' }: {
    active?: boolean
    owner?: Agent
    /** States logged before creation, as a resumed, forked or compacted log carries them. */
    logged?: readonly boolean[]
    source?: SessionStartSource
  } = {},
): Promise<Agent & { session: Session }> {
  const session = await createUnpublishedSession(ctx, {
    id: brandString<SessionId>(id), ...owner === undefined ? {} : {
      header: {
        version: SESSION_FORMAT_VERSION, id: brandString<SessionId>(id), createdAt: 0,
        isSeeded: false, origin: 'subagent', parentSession: owner.id,
      },
    },
  })
  const agent = {
    id: brandString<SessionId>(id),
    session,
    options: {},
    inject(message: UserMessage) {
      session.append('user/message', message, { surfaceOp: 'append' })
    },
  } as Agent & { session: Session }
  let scoped!: Context
  await ctx.plugin(Object.assign((inner: Context) => { scoped = createScope(inner, agent).ctx }, {
    inject: ['tools'],
  }))
  ;(agent as { ctx?: Context }).ctx = scoped
  for (const value of logged) session.append('ultrawork/mode', { active: value })
  const agents = ctx.get('agents')
  if (agents === undefined) {
    await ctx.serial('agent/created', { agent, source })
  } else {
    agents.enter(agent)
    await agents.announce(agent, source)
  }
  return agent
}

async function assembleFor(ctx: Context, agent: Agent) {
  return ctx.systemPrompt.assemble({ agent, scope: agent, toolStep: ToolStep.capture(ctx.tools, agent) })
}

async function activeDirective(): Promise<string> {
  const ctx = await setup()
  const agent = await agentWithSession(ctx, 'directive-agent')
  ctx.ultraworkMode.set(agent, true)
  const assembly = await assembleFor(ctx, agent)
  return assembly.sections.find(section => section.name === 'ultrawork:directive')?.text ?? ''
}

async function boundary(ctx: Context, agent: Agent & { session: Session }, type: 'pre-step' | 'step-start'): Promise<void> {
  const events = agentEvents(ctx, agent)
  const message = createUserMessage({
    content: [{ type: 'text', text: 'boundary probe' }],
    source: { kind: 'user' },
  })
  const decision = await events.waterfall(
    'agent/pre-step',
    { modelSelection: { provider: 'mock', model: 'mock' }, messages: [message], turn: 1, step: 1, signal: new AbortController().signal },
    () => Promise.resolve({ kind: 'enter' as const, messages: [message] }),
  )
  if (decision.kind === 'enter') {
    for (const extra of decision.messages.slice(1)) {
      agent.session.append('user/message', extra, { surfaceOp: 'append' })
    }
  }
  if (type === 'step-start') {
    const event = agent.session.append('step/start', { turn: 1, step: 1 })
    ctx.emit('session/event', agent.session, event)
  }
}

function openTurn(session: Session, turn = 0): void {
  session.append('turn/start', { turn })
}

function closeTurn(session: Session, turn = 0): void {
  session.append('turn/end', { turn, reason: { kind: 'completed' } })
}

function commandTexts(session: Session): string[] {
  return session.snapshotEvents()
    .filter(event => event.type === 'user/message' && event.data.source.kind !== 'user')
    .map(event => (event.data as { content: { type: string; text?: string }[] }).content.map(block => block.text ?? '').join(''))
}

describe('ultrawork projection fold', () => {
  it('folds an empty log to inactive and takes the last ultrawork/mode otherwise', async () => {
    const session = await createUnpublishedSession(await (async () => {
      const ctx = new Context()
      await ctx.plugin(MemorySessionDataService)
      return ctx
    })(), { id: brandString<SessionId>('fold') })
    expect(foldUltrawork(session.snapshotEvents()).active).toBe(false)
    session.append('ultrawork/mode', { active: true })
    session.append('ultrawork/mode', { active: false })
    session.append('ultrawork/mode', { active: true })
    expect(foldUltrawork(session.snapshotEvents()).active).toBe(true)
    expect(foldUltrawork(session.snapshotEvents()).entered).toBe(true)
  })

  it('derives pending from an unsettled /ultrawork command and clears it on the mode event', async () => {
    // Command lifecycle events are log-only; build them through the real registry.
    const ctx = await setup()
    await ctx.plugin(CommandRuntime)
    await new Promise(resolve => setImmediate(resolve))
    const agent = await agentWithSession(ctx, 'fold-command-agent')
    openTurn(agent.session)
    await ctx.commands.execute(agent, '/ultrawork', [], new AbortController().signal)
    const settled = foldUltrawork(agent.session.snapshotEvents())
    expect(settled.wanted).toBe(true)
    expect(ultraworkProjectionDefinition.wire.view(settled)).toEqual({ active: false, pending: true })
    await boundary(ctx, agent, 'step-start')
    expect(foldUltrawork(agent.session.snapshotEvents()).active).toBe(true)
    expect(ultraworkProjectionDefinition.wire.view(foldUltrawork(agent.session.snapshotEvents())))
      .toEqual({ active: true, pending: false })
  })
})

describe('ctx.ultraworkMode: selection and step boundary', () => {
  it('commits between turns and queues during an open turn', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'idle-agent')
    expect(ctx.ultraworkMode.get(agent)).toEqual({ active: false })
    expect(ctx.ultraworkMode.set(agent, true)).toBe('committed')
    expect(foldUltrawork(agent.session.snapshotEvents()).active).toBe(true)
    expect(ctx.ultraworkMode.get(agent)).toEqual({ active: true })
    expect(ctx.ultraworkMode.set(agent, false)).toBe('committed')

    openTurn(agent.session)
    expect(ctx.ultraworkMode.set(agent, true)).toBe('queued')
    expect(ctx.ultraworkMode.get(agent)).toEqual({ active: false, pending: true })
    expect(ctx.ultraworkMode.set(agent, true)).toBe('noop')
    await boundary(ctx, agent, 'pre-step')
    expect(ctx.ultraworkMode.get(agent)).toEqual({ active: true })
    expect(commandTexts(agent.session)).toContain('The user switched this session to ultrawork mode.')
  })

  it('cancels a pending switch that returns to the logged state without appending', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'cancel-agent')
    openTurn(agent.session)
    expect(ctx.ultraworkMode.set(agent, true)).toBe('queued')
    closeTurn(agent.session)
    expect(ctx.ultraworkMode.set(agent, false)).toBe('cancelled')
    expect(agent.session.snapshotEvents().some(event => event.type === 'ultrawork/mode')).toBe(false)
    expect(ctx.ultraworkMode.get(agent)).toEqual({ active: false })
  })

  it('recovers the logged value on resume, fork and compaction', async () => {
    for (const source of ['resume', 'startup', 'compact'] as const) {
      const ctx = await setup()
      const agent = await agentWithSession(ctx, `recover-${source}`, { logged: [true], source })
      expect(ctx.ultraworkMode.get(agent)).toEqual({ active: true })
      expect((await assembleFor(ctx, agent)).sections.find(section => section.name === 'ultrawork:directive')?.text)
        .toBe(ULTRAWORK_DIRECTIVE)
    }
  })
})

describe('the assembled request', () => {
  it('carries the canonical directive only while the mode is active', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'assembly-agent')
    const before = await assembleFor(ctx, agent)
    expect(before.sections.find(section => section.name === 'ultrawork:directive')?.text).toBe('')

    ctx.ultraworkMode.set(agent, true)
    const active = await assembleFor(ctx, agent)
    expect(active.sections.find(section => section.name === 'ultrawork:directive')?.text).toBe(ULTRAWORK_DIRECTIVE)
    expect(active.sections.find(section => section.name === 'ultrawork:status')?.text)
      .toBe('Ultrawork mode is active. Follow the ultrawork directive.')

    ctx.ultraworkMode.set(agent, false)
    const after = await assembleFor(ctx, agent)
    expect(after.sections.find(section => section.name === 'ultrawork:directive')?.text).toBe('')
    expect(after.sections.find(section => section.name === 'ultrawork:status')?.text)
      .toBe('Ultrawork mode is inactive. The ultrawork directive no longer applies.')
  })
})

describe('coexistence with plan mode', () => {
  it('withholds ultrawork guidance while plan mode is active and restores it on exit', async () => {
    const ctx = await coexistenceSetup()
    const agent = await agentWithSession(ctx, 'coexist-agent')
    ctx.ultraworkMode.set(agent, true)

    const ultraworkOnly = await assembleFor(ctx, agent)
    expect(ultraworkOnly.sections.find(section => section.name === 'ultrawork:directive')?.text)
      .toBe(ULTRAWORK_DIRECTIVE)

    ctx.planMode.set(agent, true)
    const planned = await assembleFor(ctx, agent)
    expect(planned.sections.find(section => section.name === 'ultrawork:directive')?.text).toBe('')
    expect(planned.sections.find(section => section.name === 'ultrawork:status')?.text).toBe('')
    expect(planned.sections.find(section => section.name === 'plan:policy')?.text)
      .toContain(COEXISTENCE_PLAN_SECTION)
    expect(ctx.ultraworkMode.get(agent)).toEqual({ active: true })

    ctx.planMode.set(agent, false)
    const resumed = await assembleFor(ctx, agent)
    expect(resumed.sections.find(section => section.name === 'ultrawork:directive')?.text)
      .toBe(ULTRAWORK_DIRECTIVE)
    expect(resumed.sections.find(section => section.name === 'ultrawork:status')?.text)
      .toBe('Ultrawork mode is active. Follow the ultrawork directive.')
  })

  it('treats a pending plan-mode selection as active for directive suppression', async () => {
    const ctx = await coexistenceSetup()
    const agent = await agentWithSession(ctx, 'coexist-pending-agent')
    ctx.ultraworkMode.set(agent, true)
    openTurn(agent.session)
    ctx.planMode.set(agent, true)

    expect(ctx.planMode.get(agent)).toEqual({ active: false, pending: true })
    const assembly = await assembleFor(ctx, agent)
    expect(assembly.sections.find(section => section.name === 'ultrawork:directive')?.text).toBe('')
    expect(assembly.sections.find(section => section.name === 'plan:policy')?.text)
      .toContain(COEXISTENCE_PLAN_SECTION)
  })

  it('never places ultrawork and active plan guidance in one request', async () => {
    const ctx = await coexistenceSetup()
    const agent = await agentWithSession(ctx, 'coexist-no-conflict-agent')
    ctx.ultraworkMode.set(agent, true)
    ctx.planMode.set(agent, true)

    const assembly = await assembleFor(ctx, agent)
    const text = assembly.sections.map(section => section.text).join('\n')
    expect(text).not.toContain('Follow the ultrawork directive')
    expect(text).not.toContain('Keep working until the task is genuinely done')
    expect(assembly.sections.find(section => section.name === 'plan:status')?.text)
      .toBe('Plan mode is active. Follow the plan-mode instructions.')
  })
})

describe('the bundled directive', () => {
  it('binds the six behaviors into the model-visible text', async () => {
    const text = await activeDirective()
    expect(text).toBe(ULTRAWORK_DIRECTIVE)
    for (const phrase of [
      'Read the codebase before editing',
      'Keep detailed todos',
      'Delegate independent work',
      'in-process subagent tool',
      'superagent Ticket handoff',
      'Prove every step on the real surface',
      'A green test suite alone does not count as done',
      'Prepare each verified increment as a commit proposal carrying its evidence',
      'Do not commit on your own',
      'Keep working until the task is genuinely done',
    ]) {
      expect(text, `missing directive behavior: ${phrase}`).toContain(phrase)
    }
  })

  it('states the approval limit, no new authority and unchanged routing', async () => {
    const text = await activeDirective()
    for (const phrase of [
      "Every commit still requires the person's explicit approval",
      'grants no new authority',
      'Sandbox mode, approval policy, tool access, workspace scope and model routing stay unchanged',
    ]) {
      expect(text, `missing directive limit: ${phrase}`).toContain(phrase)
    }
  })

  it('has no keyword detection, tiering or upstream-model-specific variant', async () => {
    const text = await activeDirective()
    expect(text).toBe(ULTRAWORK_DIRECTIVE)
    for (const forbidden of [
      /\bkeyword\b/i,
      /\bulw\b/i,
      /\btier(?:ing|ed|s)?\b/i,
      /\b(?:light|heavy|lightweight)\b/i,
      /oh-my-openagent/i,
      /\bupstream\b/i,
      /\b(?:model|provider)[\s-]?specific\b/i,
    ]) {
      expect(text).not.toMatch(forbidden)
    }
  })
})

describe('deployment policy', () => {
  const section = 'Site policy: cite the evidence for every changed behavior.'

  it('accepts no config and rejects missing, blank, non-string and unknown keys', () => {
    expect(resolveConfig(undefined)).toBeUndefined()
    expect(() => resolveConfig({} as UltraworkModeConfig))
      .toThrow('needs a string `section`')
    expect(() => resolveConfig({ section: 5 } as unknown as UltraworkModeConfig))
      .toThrow('needs a string `section`')
    expect(() => resolveConfig({ section: '   ' }))
      .toThrow('needs a non-empty `section`')
    expect(() => resolveConfig({ section, tools: ['read'] } as unknown as UltraworkModeConfig))
      .toThrow('unknown key(s) tools — config is { section }')
  })

  it('returns a detached resolved config', () => {
    const config = { section }
    const resolved = resolveConfig(config)
    expect(resolved).toEqual(config)
    expect(resolved).not.toBe(config)
  })

  it('fails at plugin load for an invalid config', async () => {
    const ctx = new Context()
    await mountProjectionSeam(ctx)
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(NativeToolRegistry)
    await expect(ctx.plugin(UltraworkModeController, {} as UltraworkModeConfig))
      .rejects.toThrow('needs a string `section`')
  })

  it('appends the configured section after the bundled directive while the mode is active', async () => {
    const ctx = await setup({ section })
    const agent = await agentWithSession(ctx, 'policy-agent')
    const directive = (assembly: Awaited<ReturnType<typeof assembleFor>>) =>
      assembly.sections.find(item => item.name === 'ultrawork:directive')?.text

    expect(directive(await assembleFor(ctx, agent))).toBe('')
    ctx.ultraworkMode.set(agent, true)
    expect(directive(await assembleFor(ctx, agent))).toBe(`${ULTRAWORK_DIRECTIVE}\n\n${section}`)
    ctx.ultraworkMode.set(agent, false)
    expect(directive(await assembleFor(ctx, agent))).toBe('')
  })

  it('keeps the bundled directive unchanged without configuration', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'no-policy-agent')
    ctx.ultraworkMode.set(agent, true)
    expect((await assembleFor(ctx, agent)).sections.find(item => item.name === 'ultrawork:directive')?.text)
      .toBe(ULTRAWORK_DIRECTIVE)
  })
})

describe('commit authorization', () => {
  it('withholds autonomous commit in the active directive', async () => {
    const text = await activeDirective()
    expect(text).toBe(ULTRAWORK_DIRECTIVE)
    expect(text).toMatch(/Prepare each verified increment as a commit proposal[^\n]*Do not commit on your own/)
    expect(text).toContain("Every commit still requires the person's explicit approval")
  })

  it('adds no commit capability when the mode is activated', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'commit-authorization')
    const toolsBefore = ctx.tools.getAll(agent).map(tool => tool.name).sort()
    ctx.ultraworkMode.set(agent, true)
    // First entry discloses only the completion action, never a commit tool.
    expect(ctx.tools.getAll(agent).map(tool => tool.name).sort())
      .toEqual([...toolsBefore, ULTRAWORK_DONE].sort())
    expect(agent.session.snapshotEvents().map(event => event.type))
      .toEqual(['ultrawork/mode', 'user/message'])
  })
})

describe('/ultrawork', () => {
  async function commandContext(): Promise<Context> {
    const ctx = await setup()
    await ctx.plugin(CommandRuntime)
    await new Promise(resolve => setImmediate(resolve))
    return ctx
  }

  const signal = new AbortController().signal

  it('bare command enables, then reports status once active', async () => {
    const ctx = await commandContext()
    const agent = await agentWithSession(ctx, 'bare-agent')
    expect((await ctx.commands.execute(agent, '/ultrawork', [], signal))?.result).toEqual({
      kind: 'success',
      text: 'Ultrawork mode on. Use /ultrawork off to leave.',
    })
    expect(foldUltrawork(agent.session.snapshotEvents()).active).toBe(true)
    expect((await ctx.commands.execute(agent, '/ultrawork', [], signal))?.result).toEqual({
      kind: 'success',
      text: 'Ultrawork mode: on.',
    })
  })

  it('off disables and cancels a pending entry', async () => {
    const ctx = await commandContext()
    const inactive = await agentWithSession(ctx, 'inactive-off')
    expect((await ctx.commands.execute(inactive, '/ultrawork off', [], signal))?.result).toEqual({
      kind: 'success', text: 'Ultrawork mode is already inactive.',
    })

    const entering = await agentWithSession(ctx, 'entering-off')
    openTurn(entering.session)
    await ctx.commands.execute(entering, '/ultrawork', [], signal)
    expect((await ctx.commands.execute(entering, '/ultrawork off', [], signal))?.result).toEqual({
      kind: 'success', text: 'Ultrawork mode entry cancelled.',
    })
    expect(ctx.ultraworkMode.get(entering)).toEqual({ active: false, pending: false })
    await boundary(ctx, entering, 'step-start')
    expect(entering.session.snapshotEvents().some(event => event.type === 'ultrawork/mode')).toBe(false)

    const active = await agentWithSession(ctx, 'active-off', { active: true })
    openTurn(active.session)
    expect((await ctx.commands.execute(active, '/ultrawork off', [], signal))?.result).toEqual({
      kind: 'success', text: 'Turning ultrawork mode off from the next step.',
    })
    await boundary(ctx, active, 'step-start')
    expect(ctx.ultraworkMode.get(active)).toEqual({ active: false })
  })

  it('a message enables the mode and steers the text as the next ordinary user input', async () => {
    const ctx = await commandContext()
    const agent = await agentWithSession(ctx, 'message-agent')
    const steer = vi.fn<(message: UserMessage) => void>()
    Object.assign(agent, { steer })
    expect((await ctx.commands.execute(agent, '/ultrawork   draft the migration  ', [], signal))?.result)
      .toEqual({
        kind: 'success',
        text: 'Ultrawork mode on; your message starts the next request under its directive.',
      })
    expect(steer).toHaveBeenCalledOnce()
    const message = steer.mock.calls[0]?.[0]
    expect(message?.id).toBeTypeOf('string')
    expect(message).toMatchObject({
      role: 'user',
      content: [{ type: 'text', text: 'draft the migration' }],
      source: { kind: 'user' },
    })
    expect(ctx.ultraworkMode.get(agent)).toEqual({ active: true })
  })

  it('keeps command output out of the session log', async () => {
    const ctx = await commandContext()
    const agent = await agentWithSession(ctx, 'no-history-agent')
    await ctx.commands.execute(agent, '/ultrawork', [], signal)
    const log = agent.session.snapshotEvents()
    const texts = log.flatMap(event => event.type === 'user/message'
      ? event.data.content.filter(block => block.type === 'text').map(block => block.text)
      : [])
    expect(texts).not.toContain('Ultrawork mode on. Use /ultrawork off to leave.')
    // The only user-authored message is the mode-switch narration.
    expect(commandTexts(agent.session)).toEqual(['The user switched this session to ultrawork mode.'])
    expect(log.some(event => event.type === 'command/run' && event.data.name === 'ultrawork')).toBe(true)
    expect(log.some(event => event.type === 'command/done')).toBe(true)
  })
})

describe('ultrawork/mode persistence', () => {
  it('is admitted by the session read vocabulary so logged state survives reload', () => {
    expect(KNOWN_SESSION_EVENT_TYPES.has('ultrawork/mode')).toBe(true)
  })
})

describe('ultrawork_done', () => {
  const disclosed = (ctx: Context, agent: Agent): boolean =>
    ctx.tools.getAll(agent).some(tool => tool.name === ULTRAWORK_DONE)

  it('is disclosed from first entry and kept after the mode exits', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'done-latched')
    expect(disclosed(ctx, agent)).toBe(false)
    ctx.ultraworkMode.set(agent, true)
    expect(disclosed(ctx, agent)).toBe(true)
    ctx.ultraworkMode.set(agent, false)
    expect(disclosed(ctx, agent)).toBe(true)
  })

  it('withdraws a first entry cancelled before it commits', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'done-cancelled')
    openTurn(agent.session)
    expect(ctx.ultraworkMode.set(agent, true)).toBe('queued')
    expect(disclosed(ctx, agent)).toBe(true)
    expect(ctx.ultraworkMode.set(agent, false)).toBe('cancelled')
    expect(disclosed(ctx, agent)).toBe(false)
  })

  it('recovers disclosure for a resumed session that had entered', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'done-resume', { logged: [true], source: 'resume' })
    expect(disclosed(ctx, agent)).toBe(true)
  })

  it('fails with a typed error and no state change outside an active mode', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'done-inactive', { logged: [true] })
    ctx.ultraworkMode.set(agent, false)
    const before = modeEvents(agent.session)
    const result = await call(ctx, agent)
    expect(result.isError ? result.error.info : undefined).toEqual({
      name: 'UltraworkModeError', code: 'ULTRAWORK_NOT_ACTIVE',
    })
    expect(modeEvents(agent.session)).toEqual(before)
    expect(ctx.ultraworkMode.status(agent)).toEqual({ active: false, pending: false })
  })

  it('turns the mode off and logs the exit when called while active', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'done-active', { active: true })
    const result = await call(ctx, agent)
    expect(result.isError).toBe(false)
    expect(result.isError ? undefined : result.value).toEqual({ modeActive: false, pending: false })
    expect(modeEvents(agent.session).at(-1)).toEqual({ active: false })
    expect(ctx.ultraworkMode.status(agent)).toEqual({ active: false, pending: false })
    // The tool result narrates the exit, so no user-switch notice is appended.
    expect(commandTexts(agent.session)).toEqual([])
  })

  it('queues the exit to the next accepted step when the turn is open', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'done-open', { active: true })
    openTurn(agent.session)
    const result = await call(ctx, agent)
    expect(result.isError ? undefined : result.value).toEqual({ modeActive: false, pending: true })
    expect(modeEvents(agent.session).at(-1)).toEqual({ active: true })
    expect(ctx.ultraworkMode.status(agent)).toEqual({ active: false, pending: true })
    await boundary(ctx, agent, 'pre-step')
    expect(modeEvents(agent.session).at(-1)).toEqual({ active: false })
    expect(ctx.ultraworkMode.status(agent)).toEqual({ active: false, pending: false })
    expect(commandTexts(agent.session)).toEqual([])
  })

  it('reports the exited mode through the command and status section', async () => {
    const ctx = await setup()
    await ctx.plugin(CommandRuntime)
    await new Promise(resolve => setImmediate(resolve))
    const agent = await agentWithSession(ctx, 'done-command', { active: true })
    const signal = new AbortController().signal
    expect((await call(ctx, agent)).isError).toBe(false)
    expect((await ctx.commands.execute(agent, '/ultrawork off', [], signal))?.result).toEqual({
      kind: 'success', text: 'Ultrawork mode is already inactive.',
    })
    const assembled = await assembleFor(ctx, agent)
    expect(assembled.sections.find(section => section.name === 'ultrawork:status')?.text)
      .toBe('Ultrawork mode is inactive. The ultrawork directive no longer applies.')
  })

  it('fails with a typed context error when no agent is calling', async () => {
    const ctx = await setup()
    const result = await call(ctx)
    expect(result.isError ? result.error.info : undefined).toEqual({
      name: 'ToolContextUnavailableError', code: 'TOOL_CONTEXT_UNAVAILABLE',
    })
  })
})
