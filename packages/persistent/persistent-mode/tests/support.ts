import { brandString } from '@deepseek-ai/dsh-brand'
import { Context } from '@deepseek-ai/cordis'
import { onTestFinished } from 'vitest'
import AgentRegistry, { agentEvents, type Agent, type Inbox } from '@deepseek-ai/dsh-agent'
import { createUnpublishedSession, MemorySessionDataService } from '@deepseek-ai/dsh-agent-loop-testkit'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { MessageSource, UserMessage } from '@deepseek-ai/dsh-llm'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { Session } from '@deepseek-ai/dsh-session-store'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import CommandRuntime from '@deepseek-ai/dsh-commands'
import { ToolStep } from '@deepseek-ai/dsh-tools/pipeline'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import { createScope } from '@deepseek-ai/dsh-scope'
import PersistentModeController, { type PersistentModeConfig } from '../src/index.ts'
import { persistentProjectionDefinition } from '../src/projection.ts'
import type { PersistentUnitState } from '../src/types.ts'

export const TEST_SECTION = 'Test persistent-mode instructions.'

export const TEST_CONFIG: PersistentModeConfig = {
  section: TEST_SECTION,
  budgetSeconds: 3_600,
  maxContinuations: 4,
  maxWaitSeconds: 30,
}

/** Mount the real projection seam, prompt and tool services with the plugin under test. */
export async function setup(config: PersistentModeConfig = TEST_CONFIG): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(MemorySessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(NativeToolRegistry)
  await ctx.plugin(CommandRuntime)
  await ctx.plugin(PersistentModeController, config)
  onTestFinished(() => ctx.fiber.dispose())
  return ctx
}

/**
 * A fake Agent over a real Session, entering the real registry so agent events
 * and the turn-boundary read see it.
 */
export async function agentWithSession(
  ctx: Context,
  id = 'agent-1',
  options: {
    logged?: readonly boolean[]
    seed?: (session: Session) => void
    source?: 'startup' | 'resume' | 'clear' | 'compact'
    subagent?: boolean
  } = {},
): Promise<Agent & { session: Session }> {
  const session = await createUnpublishedSession(ctx, {
    id: brandString<SessionId>(id),
    ...(options.subagent === true
      ? { meta: { origin: 'subagent' as const, parentSession: brandString<SessionId>('parent-session') } }
      : {}),
  })
  const inbox: Inbox = {
    nextStep: [],
    nextTurn: [],
    clear() {},
    append() {},
    prepend() {},
    replace() { return false },
    remove() { return false },
    splice() { return [] },
  }
  const agent = {
    id: brandString<SessionId>(id),
    session,
    options: {},
    inbox,
    inject(message: UserMessage) { session.append('user/message', message, { surfaceOp: 'append' }) },
    steer(message: UserMessage) { session.append('user/message', message, { surfaceOp: 'append' }) },
  } as Agent & { session: Session }
  let scoped!: Context
  await ctx.plugin(Object.assign((inner: Context) => { scoped = createScope(inner, agent).ctx }, { inject: ['tools'] }))
  ;(agent as { ctx?: Context }).ctx = scoped
  for (const value of options.logged ?? []) session.append('persistent/mode', { active: value })
  options.seed?.(session)
  const agents = ctx.get('agents')
  if (agents === undefined) await ctx.serial('agent/created', { agent, source: options.source ?? 'startup' })
  else {
    agents.enter(agent)
    await agents.announce(agent, options.source ?? 'startup')
  }
  return agent
}

/** Open a turn so a selection queues for the boundary flush. */
export function openTurn(session: Session, turn = 0): void {
  session.append('turn/start', { turn })
}

/** Close the open turn (the between-turns shape: selections commit immediately). */
export function closeTurn(
  ctx: Context,
  session: Session,
  turn = 0,
  reason:
    | { kind: 'completed' }
    | { kind: 'aborted'; reason: { kind: 'user' } | { kind: 'disposed' } }
    | { kind: 'max-tokens' }
    | { kind: 'error'; error: { message: string; code: string } } = { kind: 'completed' },
): void {
  const event = session.append('turn/end', { turn, reason })
  ctx.emit('session/event', session, event)
}

/** Dispatch the real pre-step waterfall and optionally its following step-start commit. */
export async function boundary(
  ctx: Context,
  agent: Agent,
  type: 'pre-step' | 'step-start',
  options: {
    human?: boolean
    step?: number
    turn?: number
    source?: MessageSource
    message?: UserMessage
  } = {},
): Promise<void> {
  const turn = options.turn ?? 1
  const step = options.step ?? 1
  const message = options.message ?? createUserMessage({
    content: [{ type: 'text', text: options.human === false ? 'boundary probe' : 'continue the task' }],
    source: options.source ?? { kind: 'user' },
  })
  const signal = new AbortController().signal
  const events = agentEvents(ctx, agent)
  const decision = await events.waterfall(
    'agent/pre-step',
    { modelSelection: { provider: 'mock', model: 'mock' }, messages: [message], turn, step, signal },
    () => Promise.resolve({ kind: 'enter' as const, messages: [message] }),
  )
  if (decision.kind === 'enter') {
    for (const appended of decision.messages.slice(1)) {
      agent.session.append('user/message', appended, { surfaceOp: 'append' })
    }
  }
  if (type === 'step-start') {
    const event = agent.session.append('step/start', { turn, step })
    ctx.emit('session/event', agent.session, event)
  }
}

/** Assemble the Agent's prompt as the agent loop does for a step. */
export async function assembleFor(ctx: Context, agent: Agent) {
  return ctx.systemPrompt.assemble({ agent, scope: agent, toolStep: ToolStep.capture(ctx.tools, agent) })
}

/** Fold the persistent unit over a log prefix. */
export function foldPersistent(events: readonly SessionEvent[], end = events.length): PersistentUnitState {
  let state: PersistentUnitState = persistentProjectionDefinition.init()
  let index = 0
  for (const event of events) {
    if (index >= end) break
    index++
    state = persistentProjectionDefinition.apply(state, event)
  }
  return state
}

/** Text of every non-human user message in the log, in order. */
export function noticeTexts(session: Session): string[] {
  const texts: string[] = []
  for (const event of session.snapshotEvents()) {
    if (event.type !== 'user/message' || event.data.source.kind === 'user') continue
    texts.push(event.data.content
      .filter((block): block is Extract<typeof block, { type: 'text' }> => block.type === 'text')
      .map(block => block.text)
      .join(''))
  }
  return texts
}

/** Find the first or last event of one type. */
export function findEvent<T extends SessionEvent['type']>(
  log: readonly SessionEvent[],
  type: T,
  position: 'first' | 'last' = 'first',
): Extract<SessionEvent, { type: T }> {
  const found = position === 'first'
    ? log.find(event => event.type === type)
    : log.findLast(event => event.type === type)
  if (found === undefined) throw new Error(`no ${type} event in the session log`)
  return found as Extract<SessionEvent, { type: T }>
}
