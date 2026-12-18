/**
 * Workspace memory session integration: registers the `memory` tool, the
 * `/memory` command, committed-memory baseline/update projections, the write
 * nudge, and settle-time reflection, facts extraction, and idle/close dream
 * triggers for top-level sessions.
 *
 * @module @deepseek-ai/dsh-memory-session
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Agent, PreStepDecision } from '@deepseek-ai/dsh-agent'
import type { Session, UserMessage } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-memory'
import type {} from '@deepseek-ai/dsh-session-projection'
import type {} from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-working-directory'
import { registerMemoryCommand } from './command.ts'
import {
  memoryContextProjectionDefinition,
  needsFreshBaseline,
  pinnedOf,
} from './context-projection.ts'
import { isTopLevelMemorySession } from './eligibility.ts'
import { memoryNudgeMessage, memoryProjectionMessage } from './source.ts'
import { MEMORY_TOOL_NAME, registerMemoryTool } from './tool.ts'

export type { MemoryContextProjectionState } from './context-projection.ts'
export type {
  MemoryBaselineSource,
  MemoryMessageSource,
  MemoryNudgeSource,
  MemoryReminderSource,
  MemoryUpdateSource,
} from './source.ts'

/** Cordis plugin name. */
export const name = 'memory-session'

/** Services required by the memory tool, projection, and automation hooks. */
export const inject = ['agents', 'memory', 'sessionProjections', 'tools', 'workingDirectory']

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function sessionCwd(ctx: Context, session: Session): string | undefined {
  try {
    return ctx.workingDirectory.get(session)
  } catch (error) {
    if (session.header.cwd !== undefined) return session.header.cwd
    ctx.logger.warn(`memory session directory unavailable: ${ctx.memory.mask(errorMessage(error))}`)
    return undefined
  }
}

async function writeNudgeFor(
  ctx: Context,
  agent: Agent,
  claimed: readonly UserMessage[],
  turn: number,
  signal: AbortSignal,
): Promise<UserMessage | undefined> {
  if (ctx.tools.get(MEMORY_TOOL_NAME, agent) === undefined) return undefined
  const cwd = sessionCwd(ctx, agent.session)
  if (cwd === undefined) return undefined
  const events = await agent.session.readEvents()
  let lastNudgeSeq = -1
  for (const event of events) {
    if (event.type === 'user/message' && event.data.source.kind === 'memory' && event.data.source.phase === 'nudge') {
      lastNudgeSeq = Math.max(lastNudgeSeq, event.seq)
    }
  }
  const commit = await ctx.memory.lastCommitForSession(cwd, String(agent.session.id), signal)
  signal.throwIfAborted()
  const countedTurns = new Set<string>()
  let eventTurn = 'unknown'
  let currentTurnStartedAt: number | undefined
  for (const event of events) {
    if (event.type === 'turn/start') {
      eventTurn = String(event.data.turn)
      if (eventTurn === String(turn)) currentTurnStartedAt = event.time
      continue
    }
    if (event.type !== 'user/message' || event.data.source.kind !== 'user') continue
    if (event.seq <= lastNudgeSeq) continue
    if (commit !== null && event.time <= commit.committedAt) continue
    countedTurns.add(eventTurn)
  }
  if (claimed.some(message => message.source.kind === 'user')
    && (commit === null || currentTurnStartedAt === undefined || currentTurnStartedAt > commit.committedAt)) {
    countedTurns.add(String(turn))
  }
  const turns = countedTurns.size
  if (turns < ctx.memory.config.writeNudgeTurns) return undefined
  const identity = await ctx.memory.resolveIdentity(cwd, signal)
  return memoryNudgeMessage({ identity: identity.id, turns })
}

/**
 * Register the host-only memory pin projection, the `memory` tool, the
 * pre-step projection/nudge injection listener, and the settle reflection and
 * prompt-acceptance hooks.
 * @param ctx - plugin context carrying the injected services.
 * @returns after the projection registration is ready.
 */
export async function apply(ctx: Context): Promise<void> {
  const projection = await ctx.sessionProjections.register(memoryContextProjectionDefinition)
  registerMemoryTool(ctx)
  registerMemoryCommand(ctx)
  ctx.on('session/event', (session, event) => {
    if (!isTopLevelMemorySession(session)) return
    if (event.type === 'user/message' && event.data.source.kind === 'user') {
      ctx.memory.cancelIdleDream(String(session.id))
      const cwd = sessionCwd(ctx, session)
      if (cwd === undefined) return
      void ctx.memory.notifyPromptAccepted({ cwd, sessionId: String(session.id) })
      return
    }
    if (event.type === 'turn/start') {
      ctx.memory.cancelIdleDream(String(session.id))
      return
    }
    if (event.type === 'compaction/end' && event.data.error === undefined) {
      const cwd = sessionCwd(ctx, session)
      if (cwd === undefined) return
      const turnId = event.data.turn === null ? undefined : String(event.data.turn)
      void ctx.memory.evaluateReflection({
        cwd,
        sessionId: String(session.id),
        trigger: 'compaction',
        ...turnId === undefined ? {} : { turnId },
      })
      return
    }
    if (event.type === 'turn/end') {
      const cwd = sessionCwd(ctx, session)
      if (cwd === undefined) return
      const sessionId = String(session.id)
      const turnId = String(event.data.turn)
      void ctx.memory.evaluateReflection({
        cwd,
        sessionId,
        trigger: 'steps',
        turnId,
      })
      void ctx.memory.evaluateFacts({
        cwd,
        sessionId,
        turnId,
      })
      void ctx.memory.scheduleIdleDream({ cwd, sessionId })
    }
  })
  const closingSessions = new Set<string>()
  const notifiedClosed = new Set<string>()
  const notifyClosed = (session: Session): void => {
    if (!isTopLevelMemorySession(session)) return
    const sessionId = String(session.id)
    if (notifiedClosed.has(sessionId)) return
    notifiedClosed.add(sessionId)
    ctx.memory.cancelIdleDream(sessionId)
    const cwd = sessionCwd(ctx, session)
    if (cwd === undefined) return
    void ctx.memory.notifySessionClosed({ cwd, sessionId })
  }
  ctx.on('agent/disposed', ({ agent }) => {
    const session = agent.session
    if (!isTopLevelMemorySession(session)) return
    closingSessions.add(String(session.id))
    notifyClosed(session)
  })
  ctx.on('session/disposed', (session) => {
    if (closingSessions.delete(String(session.id))) return
    notifyClosed(session)
  })
  ctx.on('agent/pre-step', async (
    { agent, messages, step, turn, signal },
    next,
  ): Promise<PreStepDecision> => {
    const decision = await next()
    if (decision.kind === 'reject') return decision
    if (step === 1 && decision.messages.length === 0) return decision
    if (!isTopLevelMemorySession(agent.session)) return decision
    const cwd = sessionCwd(ctx, agent.session)
    if (cwd === undefined) return decision
    const additions: UserMessage[] = []
    try {
      const state = projection.stateOf(agent.session)
      const pinned = pinnedOf(state)
      const plan = await ctx.memory.compileProjection(cwd, {
        ...pinned === null ? {} : { pinned },
        ...needsFreshBaseline(state) ? { forceBaseline: true, forceBaselineReason: 'compaction' } : {},
        signal,
      })
      if (plan.kind !== 'none') additions.push(memoryProjectionMessage(plan))
    } catch (error) {
      if (signal.aborted) signal.throwIfAborted()
      ctx.logger.warn(`memory projection skipped: ${ctx.memory.mask(errorMessage(error))}`)
    }
    try {
      const nudge = await writeNudgeFor(ctx, agent, messages, turn, signal)
      if (nudge !== undefined) additions.push(nudge)
    } catch (error) {
      if (signal.aborted) signal.throwIfAborted()
      ctx.logger.warn(`memory write nudge skipped: ${ctx.memory.mask(errorMessage(error))}`)
    }
    signal.throwIfAborted()
    if (additions.length === 0) return decision
    let insertAfter = decision.messages.findLastIndex(candidate => messages.includes(candidate))
    if (insertAfter < 0) insertAfter = decision.messages.findLastIndex(message => message.source.kind === 'user')
    return {
      ...decision,
      messages: decision.messages.toSpliced(insertAfter + 1, 0, ...additions),
    }
  })
}
