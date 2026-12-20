/**
 * Ultrawork mode is a per-agent, log-only work mode. While it is active, each
 * model request carries one bundled directive; entry, exit and state are
 * logged per agent and recover across resume, fork and compaction.
 *
 * A selection made between turns commits immediately; one made during an open
 * turn settles at the next accepted in-turn pre-step. Command output stays
 * outside model history, and the mode grants no new authority.
 * The `ultrawork_done` action is disclosed from the first entry for the rest
 * of the Session; it exits the mode and fails with a typed error outside it.
 *
 * @module @deepseek-ai/dsh-ultrawork-mode
 */

import { Context, Service } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Agent, PreStepDecision } from '@deepseek-ai/dsh-agent'
import { defineTool, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { ContextFormed, UserMessage } from '@deepseek-ai/dsh-llm'
import type { Session } from '@deepseek-ai/dsh-session'
import type { CommandDefinitionId } from '@deepseek-ai/dsh-commands'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import type {} from '@deepseek-ai/dsh-plan-mode'
import type {} from '@deepseek-ai/dsh-session-projection'
import type { ProjectionHandle } from '@deepseek-ai/dsh-session-projection'
import { ULTRAWORK_DIRECTIVE } from './directive.ts'
import { ultraworkProjectionDefinition } from './projection.ts'
import { UltraworkModeError } from './error.ts'
import { ULTRAWORK_DONE } from './names.ts'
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
export { UltraworkModeError, type UltraworkModeErrorCode } from './error.ts'

/** Deployment-owned ultrawork guidance. */
export interface UltraworkModeConfig {
  /** Text appended after the bundled directive while ultrawork mode is active. */
  section: string
}

/**
 * Validate optional deployment-owned guidance. Without a config the bundled
 * directive stands alone; a supplied config must carry exactly one non-blank
 * string `section`. A missing, blank, non-string or unknown key fails at plugin
 * load rather than being ignored.
 *
 * @param config - raw plugin config, or `undefined` when none is configured.
 * @returns the validated config, or `undefined` when none was supplied.
 */
export function resolveConfig(config: UltraworkModeConfig | undefined): UltraworkModeConfig | undefined {
  if (config === undefined) return undefined
  const section = (config as Partial<UltraworkModeConfig>).section
  if (typeof section !== 'string') {
    throw new Error('UltraworkModeConfig needs a string `section`')
  }
  if (section.trim() === '') {
    throw new Error('UltraworkModeConfig needs a non-empty `section`')
  }
  const unknown = Object.keys(config).filter(key => key !== 'section')
  if (unknown.length > 0) {
    throw new Error(`UltraworkModeConfig has unknown key(s) ${unknown.join(', ')} — config is { section }`)
  }
  return { section }
}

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
 * It also owns the `ultrawork_done` completion action.
 */
export class UltraworkModeController extends Service {
  static inject = ['tools', 'systemPrompt', 'sessionProjections', 'agents']

  private ultraworkProjectionHandle: ProjectionHandle<UltraworkUnitState> | undefined

  /** Per-Agent denials hiding the completion action until the mode is selected or entered. */
  private readonly actionRestrictions = new WeakMap<Agent, () => void>()

  /** Validated deployment guidance appended after the bundled directive. */
  private readonly section: string | undefined

  /**
   * Latest selection per session awaiting the next accepted in-turn pre-step.
   * `narrate` is true for user selections and false for transitions whose own
   * result already narrates the change.
   */
  private readonly pendingIntents = new WeakMap<Session, { active: boolean; narrate: boolean }>()

  constructor(ctx: Context, config?: UltraworkModeConfig) {
    super(ctx, 'ultraworkMode')
    this.section = resolveConfig(config)?.section
  }

  protected async [Service.init](): Promise<void> {
    const ctx = this.ctx
    ctx.systemPrompt.section({
      name: 'ultrawork:directive',
      retirement: 'Ultrawork mode is no longer available. Its instructions no longer apply.',
      order: ctx.systemPrompt.getSectionOrder('ULTRAWORK_DIRECTIVE'),
      text: (context) => {
        if (context.agent === undefined) return ''
        if (this.planActive(context.agent)) return ''
        return this.selectedActive(context.agent.session) ? this.directiveText() : ''
      },
    })
    ctx.systemPrompt.section({
      name: 'ultrawork:status',
      retirement: 'Ultrawork mode is inactive.',
      order: ctx.systemPrompt.getSectionOrder('ULTRAWORK_DIRECTIVE') + 1,
      replacement: '',
      text: (context) => {
        if (context.agent === undefined) return ''
        if (this.planActive(context.agent)) return ''
        const state = this.ultraworkState(context.agent.session)
        const pending = this.pendingIntents.get(context.agent.session)
        const active = pending?.active ?? state.active
        if (!state.entered && !active) return ''
        return statusText(state.entered, active)
      },
    })
    this.ultraworkProjectionHandle = await ctx.sessionProjections.register(ultraworkProjectionDefinition)

    // The action is registered once in every scope so the tool catalog is
    // stable; a per-Agent restriction hides it until that Agent first selects
    // or enters the mode.
    ctx.effect(() => ctx.tools.register(this.doneTool()), 'dsh-ultrawork-mode: completion action')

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
      this.offerAction(agent)
      return narration === undefined
        ? decision
        : { ...decision, messages: [...decision.messages, narration] }
    })

    ctx.on('agent/created', ({ agent }) => { this.offerAction(agent) })
    ctx.on('session/event', (session, event) => {
      if (event.type !== 'agent-preset/selected') return
      const agent = ctx.agents.get(session.id)
      if (agent !== undefined) this.offerAction(agent)
    })
    // Agents created before this service loaded receive no creation event.
    for (const agent of ctx.agents.list()) this.offerAction(agent)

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

  /** The bundled directive followed by any validated deployment guidance. */
  private directiveText(): string {
    return this.section === undefined
      ? ULTRAWORK_DIRECTIVE
      : `${ULTRAWORK_DIRECTIVE}\n\n${this.section}`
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

  /**
   * Whether plan mode owns the request, including a selection awaiting the
   * next accepted step. Ultrawork guidance yields while plan mode is selected.
   */
  private planActive(agent: Agent): boolean {
    const presets = this.ctx.get('agentPresets')
    const plan = presets?.serviceFor(agent, 'planMode') ?? this.ctx.get('planMode')
    if (plan === undefined) return false
    const view = plan.get(agent)
    return view.pending ?? view.active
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
    return this.select(agent, active, true)
  }

  /** Apply a selection, optionally suppressing the user-switch notice. */
  private select(
    agent: Agent,
    active: boolean,
    narrate: boolean,
  ): 'committed' | 'queued' | 'cancelled' | 'noop' {
    const session = agent.session
    const pending = this.pendingIntents.get(session)
    const target = pending?.active ?? this.loggedActive(session)
    let outcome: 'committed' | 'queued' | 'cancelled' | 'noop'
    if (active === target) {
      outcome = 'noop'
    } else if (this.hasOpenTurn(session)) {
      this.pendingIntents.set(session, { active, narrate })
      outcome = this.loggedActive(session) === active ? 'cancelled' : 'queued'
    } else if (active === this.loggedActive(session)) {
      this.pendingIntents.delete(session)
      outcome = 'cancelled'
    } else {
      // Append before deleting the pending intent so a failed durable write
      // leaves the selection retryable, not dropped.
      session.append('ultrawork/mode', { active })
      this.pendingIntents.delete(session)
      if (narrate) agent.inject(this.narration(active))
      outcome = 'committed'
    }
    this.offerAction(agent)
    return outcome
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

  /**
   * Declare completion through the model-facing action: exit ultrawork mode.
   * A call outside an active mode fails with a typed error and changes nothing.
   * The exit follows the same step-boundary rule as `/ultrawork off`; the tool
   * result narrates it, so no user-switch notice is appended.
   *
   * @param agent The agent declaring completion.
   * @returns what happened to the selected mode.
   */
  private declareDone(agent: Agent): 'committed' | 'queued' | 'cancelled' | 'noop' {
    if (!this.selectedActive(agent.session)) {
      throw new UltraworkModeError(
        `${ULTRAWORK_DONE} requires an active ultrawork mode`,
        'ULTRAWORK_NOT_ACTIVE',
      )
    }
    return this.select(agent, false, false)
  }

  /** Disclose the completion action once the mode is selected or entered; withdraw a cancelled first entry. */
  private offerAction(agent: Agent): void {
    const offered = this.selectedActive(agent.session) || this.ultraworkState(agent.session).entered
    const restriction = this.actionRestrictions.get(agent)
    if (offered) {
      if (restriction === undefined) return
      this.actionRestrictions.delete(agent)
      restriction()
      return
    }
    if (restriction !== undefined) return
    this.actionRestrictions.set(agent, agent.ctx.tools.restrict({ deny: [ULTRAWORK_DONE] }))
  }

  /** The explicit completion action; it turns ultrawork mode off. */
  private doneTool(): ReturnType<typeof defineTool> {
    return defineTool({
      name: ULTRAWORK_DONE,
      host: 'independent',
      description: 'Declare that no further authorized, useful work remains in ultrawork mode. '
        + 'It turns ultrawork mode off, so the bundled directive no longer applies from the next accepted step; '
        + 'the person can re-enter with /ultrawork. It grants no authority and changes no permissions.',
      parameters: {},
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            modeActive: { type: 'boolean', required: true },
            pending: { type: 'boolean', required: true },
          },
        },
        render: (_args, value) => [{
          type: 'text',
          text: value.pending
            ? 'Ultrawork mode is off from the next step; the directive no longer applies then.'
            : 'Ultrawork mode is off; the directive no longer applies.',
        }],
      },
      execute: (_args, exec) => {
        const agent = exec.agent
        if (agent === undefined) throw new ToolContextUnavailableError(`${ULTRAWORK_DONE} requires a calling agent`)
        const outcome = this.declareDone(agent)
        return Promise.resolve({
          modeActive: this.selectedActive(agent.session),
          pending: outcome === 'queued',
        })
      },
    })
  }
}

export default UltraworkModeController
