/**
 * Ultrawork mode is a per-agent, log-only work mode. While it is active, each
 * model request carries one bundled directive; entry, exit and state are
 * logged per agent and recover across resume, fork and compaction.
 *
 * A selection made between turns commits immediately; one made during an open
 * turn settles at the next accepted in-turn pre-step. Command output stays
 * outside model history, and the mode grants no new authority.
 *
 * @module @deepseek-ai/dsh-ultrawork-mode
 */

import { Context, Service } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Agent, PreStepDecision } from '@deepseek-ai/dsh-agent'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { ContextFormed, UserMessage } from '@deepseek-ai/dsh-llm'
import type { Session } from '@deepseek-ai/dsh-session'
import type { CommandDefinitionId } from '@deepseek-ai/dsh-commands'
import type {} from '@deepseek-ai/dsh-session-projection'
import type { ProjectionHandle } from '@deepseek-ai/dsh-session-projection'
import { ULTRAWORK_DIRECTIVE } from './directive.ts'
import { ultraworkProjectionDefinition } from './projection.ts'
import { UltraworkModeError } from './error.ts'
import { statusReport, statusText } from './prompt.ts'
import type { UltraworkUnitState } from './types.ts'

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    /** A committed user switch of ultrawork mode, narrated as a one-line notice. */
    'ultrawork-mode': { kind: 'ultrawork-mode' } & ContextFormed
  }
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /**
     * Whether ultrawork mode is in force from this point on: log-only,
     * non-surface, whole-value replace. The last `ultrawork/mode` wins; a log
     * with none folds to inactive through the projection unit's fold.
     */
    'ultrawork/mode': { active: boolean }
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    ultraworkMode: UltraworkModeController
  }
}

export type * from './types.ts'
export { ULTRAWORK_DIRECTIVE } from './directive.ts'
export { UltraworkModeError, type UltraworkModeErrorCode } from './error.ts'
export { ultraworkProjectionDefinition } from './projection.ts'

/** The view the bare command and client carriers read. */
export interface UltraworkStatus {
  /** The mode in force, including a pending switch. */
  active: boolean
  /** Whether a switch is waiting for the next accepted step. */
  pending: boolean
}

/**
 * `ctx.ultraworkMode`: owns logged ultrawork state, applies and narrates the
 * selected state at step start, and owns the `ultrawork:directive` section and
 * the `/ultrawork` command. Agent prompt assembly fails while the projection
 * reader is not ready; callers must await plugin activation before running an
 * agent.
 */
export class UltraworkModeController extends Service {
  static inject = ['systemPrompt', 'sessionProjections', 'agents']

  private ultraworkProjectionHandle: ProjectionHandle<UltraworkUnitState> | undefined

  /**
   * Latest selection per session awaiting the next accepted in-turn pre-step.
   * `narrate` is true for user selections and false for transitions whose own
   * result already narrates the change.
   */
  private readonly pendingIntents = new WeakMap<Session, { active: boolean; narrate: boolean }>()

  constructor(ctx: Context) {
    super(ctx, 'ultraworkMode')
  }

  protected async [Service.init](): Promise<void> {
    const ctx = this.ctx
    ctx.systemPrompt.section({
      name: 'ultrawork:directive',
      retirement: 'Ultrawork mode is no longer available. Its instructions no longer apply.',
      order: ctx.systemPrompt.getSectionOrder('ULTRAWORK_DIRECTIVE'),
      text: (context) => {
        if (context.agent === undefined) return ''
        return this.selectedActive(context.agent.session) ? ULTRAWORK_DIRECTIVE : ''
      },
    })
    ctx.systemPrompt.section({
      name: 'ultrawork:status',
      retirement: 'Ultrawork mode is inactive.',
      order: ctx.systemPrompt.getSectionOrder('ULTRAWORK_DIRECTIVE') + 1,
      replacement: '',
      text: (context) => {
        if (context.agent === undefined) return ''
        const state = this.ultraworkState(context.agent.session)
        const pending = this.pendingIntents.get(context.agent.session)
        const active = pending?.active ?? state.active
        if (!state.entered && !active) return ''
        return statusText(state.entered, active)
      },
    })
    this.ultraworkProjectionHandle = await ctx.sessionProjections.register(ultraworkProjectionDefinition)

    // Pre-step is outside Session.append publication, so it can append the
    // log-only mode event inside an open turn without re-entering the session.
    // A failed append remains pending for a later accepted in-turn pre-step,
    // and policy cannot block the step.
    ctx.on('agent/pre-step', async (
      { agent, signal },
      next,
    ): Promise<PreStepDecision> => {
      const decision = await next()
      if (decision.kind === 'reject' || signal.aborted) return decision
      let narration: UserMessage | undefined
      try {
        narration = this.onBoundary(agent.session)
      } catch (error) {
        ctx.logger.warn('dsh-ultrawork-mode: failed to append selected mode at step start: %o', error)
        return decision
      }
      return narration === undefined
        ? decision
        : { ...decision, messages: [...decision.messages, narration] }
    })

    // The command child activates only when a command registry is composed.
    ctx.inject(['commands'], (commandCtx) => {
      commandCtx.commands.register({
        definitionId: brandString<CommandDefinitionId>('@deepseek-ai/dsh-ultrawork-mode'),
        name: 'ultrawork',
        description: 'Enter or leave ultrawork mode, or report its status',
        input: { hint: '[off|message]', attachments: true },
        handler: ({ agent, rawInput, attachments }) => {
          const message = rawInput.trim()
          if (message === 'off' && attachments.length > 0) {
            return { kind: 'error', text: 'Attachments cannot accompany /ultrawork off.' }
          }
          if (message === 'off') {
            switch (this.set(agent, false)) {
              case 'committed':
                return { kind: 'success', text: 'Ultrawork mode off.' }
              case 'queued':
                return { kind: 'success', text: 'Turning ultrawork mode off from the next step.' }
              case 'cancelled':
                return { kind: 'success', text: 'Ultrawork mode entry cancelled.' }
              case 'noop': {
                const status = this.status(agent)
                return status.active
                  ? { kind: 'success', text: 'Turning ultrawork mode off from the next step.' }
                  : { kind: 'success', text: 'Ultrawork mode is already inactive.' }
              }
            }
          }
          const status = this.status(agent)
          const outcome = this.set(agent, true)
          if (message !== '' || attachments.length > 0) {
            agent.steer(createUserMessage({
              content: [
                ...attachments,
                ...(message === '' ? [] : [{ type: 'text' as const, text: message }]),
              ],
              source: { kind: 'user' },
            }))
          }
          if (message === '' && attachments.length === 0 && status.active) {
            const current = this.status(agent)
            return { kind: 'success', text: statusReport(current.active, current.pending) }
          }
          if (message === '' && attachments.length === 0) {
            return {
              kind: 'success',
              text: outcome === 'committed'
                ? 'Ultrawork mode on. Use /ultrawork off to leave.'
                : 'Entering ultrawork mode (applies from the next step). Use /ultrawork off to leave.',
            }
          }
          return {
            kind: 'success',
            text: status.active
              ? 'Ultrawork mode is already on; your message starts the next request.'
              : 'Ultrawork mode on; your message starts the next request under its directive.',
          }
        },
      })
    })
  }

  private loggedActive(session: Session): boolean {
    return this.ultraworkState(session).active
  }

  /** The state a proposed step presents: a pending selection, else the logged state. */
  private selectedActive(session: Session): boolean {
    return this.pendingIntents.get(session)?.active ?? this.loggedActive(session)
  }

  private hasOpenTurn(session: Session): boolean {
    return this.ctx.agents.turnBoundaryOf(session).openTurnStartSeq !== null
  }

  private ultraworkState(session: Session): UltraworkUnitState {
    if (this.ultraworkProjectionHandle === undefined) {
      throw new UltraworkModeError(
        'ultrawork mode is not ready; await plugin activation before running an agent',
        'ULTRAWORK_STATE_UNAVAILABLE',
      )
    }
    return this.ultraworkProjectionHandle.stateOf(session)
  }

  /**
   * Read the logged ultrawork state and any selected state awaiting the next
   * accepted in-turn pre-step.
   *
   * @param agent The agent to read.
   * @returns Current visible state plus a pending flag when a switch awaits.
   */
  get(agent: Agent): { active: boolean; pending?: boolean } {
    const active = this.loggedActive(agent.session)
    const pending = this.pendingIntents.get(agent.session)
    return pending === undefined ? { active } : { active, pending: pending.active }
  }

  /**
   * Read the status the bare `/ultrawork` command reports.
   *
   * @param agent The agent to read.
   * @returns The visible mode and whether a switch is pending.
   */
  status(agent: Agent): UltraworkStatus {
    const logged = this.ultraworkState(agent.session)
    const pending = this.pendingIntents.get(agent.session)
    const active = pending?.active ?? logged.active
    return {
      active,
      pending: pending !== undefined && pending.active !== logged.active,
    }
  }

  /**
   * Select whether ultrawork mode should be active. Between turns the method
   * appends the change immediately because no in-turn pre-step will run until
   * another prompt starts a turn. During an open turn the selection remains
   * pending until the next accepted in-turn pre-step. Repeated selection of
   * the current or already-pending state is a no-op.
   *
   * @param agent The agent to switch.
   * @param active Whether ultrawork mode should be active.
   * @returns what happened: `committed`, `queued`, `cancelled`, or `noop`.
   */
  set(agent: Agent, active: boolean): 'committed' | 'queued' | 'cancelled' | 'noop' {
    const session = agent.session
    const pending = this.pendingIntents.get(session)
    const target = pending?.active ?? this.loggedActive(session)
    if (active === target) return 'noop'
    if (this.hasOpenTurn(session)) {
      this.pendingIntents.set(session, { active, narrate: true })
      return this.loggedActive(session) === active ? 'cancelled' : 'queued'
    }
    // No open turn: commit now. Delete only after append succeeds so a
    // failed durable write leaves the selection retryable, not dropped.
    if (active === this.loggedActive(session)) {
      this.pendingIntents.delete(session)
      return 'cancelled'
    }
    session.append('ultrawork/mode', { active })
    this.pendingIntents.delete(session)
    agent.inject(this.narration(active))
    return 'committed'
  }

  /** Commit a pending transition and return its notice for user selections. */
  private onBoundary(session: Session): UserMessage | undefined {
    const pending = this.pendingIntents.get(session)
    if (pending === undefined) return
    const target = pending.active
    if (target === this.loggedActive(session)) {
      this.pendingIntents.delete(session)
      return
    }
    session.append('ultrawork/mode', { active: target })
    // Delete only after append succeeds so a later accepted in-turn pre-step
    // can retry a failed durable write.
    this.pendingIntents.delete(session)
    if (pending.narrate) return this.narration(target)
  }

  /** Build the notice accompanying a committed user-selected transition. */
  private narration(target: boolean): UserMessage {
    const text = target
      ? 'The user switched this session to ultrawork mode.'
      : 'The user switched ultrawork mode off for this session.'
    return createUserMessage({
      content: [{ type: 'text', text }],
      source: { kind: 'ultrawork-mode', form: 'notice', summary: text },
    })
  }
}

export default UltraworkModeController
