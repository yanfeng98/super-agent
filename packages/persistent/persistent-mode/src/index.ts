/**
 * Persistent continuation mode is logged per-agent collaboration state: while
 * it is active, a deployment-owned policy section, a status section and a
 * cache-safe run-budget context accompany each model request, the model may
 * pace itself with `persistent_wait` and declare completion with
 * `persistent_done`, and `/persistent` is the human entry point.
 *
 * The `persistent` projection folds the session log, so resume and fork
 * restore the mode. The process-local run, its deadline, its continuation
 * count and its armed flag never survive a restart; a resumed session
 * therefore stays disarmed until the next human request. This package
 * starts no automatic continuation itself: the same-session round driver is a
 * separate host plugin that reads this service's run view.
 *
 * See packages/persistent/persistent-mode/README.md.
 *
 * @module @deepseek-ai/dsh-persistent-mode
 */

import { setTimeout as wait } from 'node:timers/promises'
import { Context, Service } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Agent, PreStepDecision } from '@deepseek-ai/dsh-agent'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { ContextFormed, MessageId, MessageSource, UserMessage } from '@deepseek-ai/dsh-llm'
import type { Session } from '@deepseek-ai/dsh-session'
import { defineTool, ToolArgsError, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools'
import type { CommandDefinitionId } from '@deepseek-ai/dsh-commands'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import type {} from '@deepseek-ai/dsh-goal'
import type {} from '@deepseek-ai/dsh-plan-mode'
import type {} from '@deepseek-ai/dsh-session-projection'
import type { ProjectionHandle } from '@deepseek-ai/dsh-session-projection'
import { PersistentModeError } from './error.ts'
import { resolveConfig, type PersistentModeConfig, type ResolvedPersistentModeConfig } from './config.ts'
import { PERSISTENT_DONE, PERSISTENT_WAIT } from './names.ts'
import { persistentProjectionDefinition } from './projection.ts'
import { resolvePause } from './pause.ts'
import { budgetText, policyText, remainingMinutes, statusReport, statusText } from './prompt.ts'
import type {
  PersistentPauseReason, PersistentRunEndReason, PersistentRunView,
  PersistentStatusView, PersistentUnitState,
} from './types.ts'

export type * from './types.ts'
export type { PersistentModeConfig } from './config.ts'
export { PersistentModeError } from './error.ts'
export type { PersistentModeErrorCode } from './error.ts'

declare module '@deepseek-ai/dsh-llm/types' {
  interface MessageSourceMap {
    /** A committed user switch of persistent mode, narrated as a one-line notice. */
    'persistent-mode': { kind: 'persistent-mode' } & ContextFormed
    /** One automatic persistent continuation, identified by its positive run round. */
    persistent: { kind: 'persistent'; round: number }
  }
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /**
     * Whether persistent mode is in force from this point on: log-only,
     * whole-value replace. The last `persistent/mode` wins; a log with none
     * folds to inactive through the projection unit's fold.
     */
    'persistent/mode': { active: boolean }
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    persistentMode: PersistentModeController
  }

  interface Events {
    /**
     * Process-local persistent mode or run state changed for one session, so a
     * continuation driver can withdraw or re-evaluate its own work.
     * @mode emit
     * @param payload - the agent, its logged mode, and its current run snapshot.
     */
    'persistent/state-changed'(payload: {
      agent: Agent
      active: boolean
      run: PersistentRunView | undefined
    }): void
  }
}

/** The process-local run of one session. */
interface RunState {
  startedAt: number
  deadline: number
  budgetSeconds: number
  refreshIntervalSeconds: number
  /** Anchor of the current renewal interval; advanced whenever the deadline renews. */
  renewedAt: number
  continuations: number
  maxContinuations?: number
  armed: boolean
  /** Why arming was withdrawn while the run stays live. */
  disarm?: 'mode-switch'
  /** The admitted human message that anchored this run, for retry idempotence. */
  anchorMessageId?: MessageId | undefined
  ended?: { reason: PersistentRunEndReason; at: number }
}

/** Process-local mode, pending switch and run for one session. */
interface PersistentSessionState {
  /** A selected switch awaiting the next accepted in-turn pre-step. */
  pending: boolean | undefined
  run: RunState | undefined
  /** The turn whose first step admitted a human message, for a mid-turn mode commit. */
  humanTurn: number | undefined
}

/** The projection's logged value plus the live pause reasons of neighbouring modes. */
export class PersistentModeController extends Service {
  static inject = ['tools', 'systemPrompt', 'sessionProjections', 'agents']

  /** Validated deployment configuration. */
  private readonly config: ResolvedPersistentModeConfig
  private persistentProjectionHandle: ProjectionHandle<PersistentUnitState> | undefined
  /** Per-Agent denials hiding the two model-facing actions until the mode is selected or entered. */
  private readonly actionRestrictions = new WeakMap<Agent, () => void>()
  private readonly states = new WeakMap<Session, PersistentSessionState>()

  constructor(ctx: Context, config: PersistentModeConfig) {
    super(ctx, 'persistentMode')
    this.config = resolveConfig(config)
  }

  protected async [Service.init](): Promise<void> {
    const ctx = this.ctx
    ctx.systemPrompt.section({
      name: 'persistent:policy',
      retirement: 'Persistent mode can no longer start follow-up turns. Its instructions no longer apply.',
      order: ctx.systemPrompt.getSectionOrder('PERSISTENT_POLICY'),
      text: (context) => {
        if (context.agent === undefined || this.isSubagent(context.agent)) return ''
        const state = this.persistentState(context.agent.session)
        return state.entered || this.selectedActive(context.agent.session)
          ? policyText(this.config.section)
          : ''
      },
    })
    ctx.systemPrompt.section({
      name: 'persistent:status',
      retirement: 'Persistent mode is inactive.',
      order: ctx.systemPrompt.getSectionOrder('PERSISTENT_POLICY') + 1,
      replacement: '',
      text: (context) => {
        if (context.agent === undefined || this.isSubagent(context.agent)) return ''
        const state = this.persistentState(context.agent.session)
        const pending = this.pendingActive(context.agent.session)
        const active = pending ?? state.active
        if (!state.entered && !active) return ''
        const run = this.refreshRun(context.agent.session)
        return statusText(state.entered, active, active ? this.pauseOf(context.agent, run) : undefined)
      },
    })
    ctx.systemPrompt.context({
      name: 'persistent:budget',
      order: ctx.systemPrompt.getContextOrder('PERSISTENT_BUDGET'),
      interpolate: false,
      text: ({ agent }) => {
        if (agent === undefined || this.isSubagent(agent)) return ''
        const run = this.refreshRun(agent.session)
        return run === undefined || run.ended !== undefined ? '' : budgetText(run)
      },
    })
    this.persistentProjectionHandle = await ctx.sessionProjections.register(persistentProjectionDefinition)

    // The actions are registered for every scope once, so the tool catalog is
    // stable and a PTC root binds them; a per-Agent restriction keeps them out
    // of the request until that Agent first selects or enters the mode.
    ctx.effect(() => ctx.tools.register(this.waitTool()), 'dsh-persistent-mode: wait action')
    ctx.effect(() => ctx.tools.register(this.doneTool()), 'dsh-persistent-mode: completion action')

    // Pre-step is outside Session.append publication, so it can append the
    // log-only mode event inside an open turn without re-entering the session.
    ctx.on('agent/pre-step', async (
      { agent, turn, step, signal },
      next,
    ): Promise<PreStepDecision> => {
      const decision = await next()
      if (decision.kind === 'reject' || signal.aborted || this.isSubagent(agent)) return decision
      let boundary: { committed: boolean; narration?: UserMessage }
      try {
        boundary = this.onBoundary(agent.session)
      } catch (error: unknown) {
        ctx.logger.warn('dsh-persistent-mode: failed to append selected mode at step start: %o', error)
        return decision
      }
      this.offerActions(agent)
      const state = this.stateOf(agent.session)
      const human = decision.messages.filter(message => isHumanMessage(message.source))
      if (human.length > 0) {
        if (step === 1) state.humanTurn = turn
        if (this.loggedActive(agent.session)) {
          this.enterRun(agent, human[human.length - 1]?.id)
        }
      } else if (boundary.committed && this.loggedActive(agent.session)
        && state.humanTurn === turn && !this.hasLiveRun(agent.session)) {
        // The mode was switched on during a human turn: anchor the run at that
        // commit even though this step admits no new human message.
        this.enterRun(agent, undefined)
      }
      return boundary.narration === undefined
        ? decision
        : { ...decision, messages: [...decision.messages, boundary.narration] }
    })

    ctx.on('session/event', (session: Session, event) => {
      const agent = ctx.agents.get(session.id)
      if (agent === undefined || agent.session !== session) return
      switch (event.type) {
        case 'turn/end': {
          const reason = event.data.reason
          if (reason.kind === 'aborted') {
            this.finishRun(session, reason.reason.kind === 'disposed' ? 'disposed' : 'turn-cancelled')
          } else if (reason.kind === 'max-tokens') {
            this.finishRun(session, 'max-tokens')
          } else if (reason.kind === 'error') {
            this.finishRun(session, 'agent-error')
          }
          return
        }
        case 'user/message':
          if (event.data.source.kind === 'persistent') this.recordContinuation(session)
          return
        default:
          return
      }
    })

    ctx.on('agent/error', ({ agent }) => { this.finishRun(agent.session, 'agent-error') })
    ctx.on('agent/disposed', ({ agent }) => { this.finishRun(agent.session, 'disposed') })
    ctx.on('agent/created', ({ agent }) => {
      this.initializeAgent(agent)
      return undefined
    })
    // A blank Session's preset change moves its live Agent into this service's scope without a creation event.
    ctx.on('session/event', (session, event) => {
      if (event.type !== 'agent-preset/selected') return
      const agent = ctx.agents.get(session.id)
      if (agent !== undefined) this.offerActions(agent)
    })

    // The command child activates only when a command registry is composed.
    ctx.inject(['commands'], (commandCtx) => {
      commandCtx.commands.register({
        definitionId: brandString<CommandDefinitionId>('@deepseek-ai/dsh-persistent-mode'),
        name: 'persistent',
        description: 'Keep working after each answer until the work is complete',
        input: { hint: '[off|message]', attachments: true },
        handler: ({ agent, rawInput, attachments }) => {
          const message = rawInput.trim()
          if (message === 'off' && attachments.length > 0) {
            return { kind: 'error', text: 'Attachments cannot accompany /persistent off.' }
          }
          if (message === 'off') {
            const wasActive = this.loggedActive(agent.session)
            const outcome = this.set(agent, false)
            switch (outcome) {
              case 'committed':
                return { kind: 'success', text: 'Persistent mode off.' }
              case 'queued':
                return { kind: 'success', text: 'Turning persistent mode off from the next step.' }
              case 'cancelled':
                return { kind: 'success', text: 'Persistent mode entry cancelled.' }
              case 'noop':
                // Repeat the queued wording while an exit still awaits the
                // next accepted pre-step; only a truly inactive session reads
                // idempotent.
                return wasActive
                  ? { kind: 'success', text: 'Turning persistent mode off from the next step.' }
                  : { kind: 'success', text: 'Persistent mode is already off.' }
            }
          }
          const wasActive = this.selectedActive(agent.session)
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
          if (message === '' && attachments.length === 0 && wasActive) {
            return { kind: 'success', text: statusReport(this.status(agent), Date.now()) }
          }
          if (message === '' && attachments.length === 0) {
            return {
              kind: 'success',
              text: outcome === 'committed'
                ? 'Persistent mode on. The next request starts a run; use /persistent off to stop it.'
                : 'Entering persistent mode (applies from the next step). Use /persistent off to stop it.',
            }
          }
          return {
            kind: 'success',
            text: wasActive
              ? 'Persistent mode is already on; your message starts the next request.'
              : 'Persistent mode on; your message starts the next request under its policy.',
          }
        },
      })
    })

    // Agents created before this service loaded receive no creation event.
    for (const agent of ctx.agents.list()) this.initializeAgent(agent)
  }

  /**
   * Adopt a selection the projection still reports as pending but no live
   * process holds: a switch logged by a command whose step boundary never ran
   * (a restart, resume, fork or compaction) is otherwise never applied and
   * leaves the client waiting forever.
   */
  private adoptLoggedSelection(agent: Agent): void {
    const state = this.stateOf(agent.session)
    if (state.pending !== undefined) return
    const wanted = this.persistentState(agent.session).wanted
    if (wanted === null || wanted === this.loggedActive(agent.session)) return
    state.pending = wanted
    if (!wanted) this.disarmRun(agent.session)
  }

  /** Whether this Agent is a subagent session, which never inherits persistent mode. */
  private isSubagent(agent: Agent): boolean {
    return agent.session.header.origin === 'subagent'
  }

  /** Clear an inherited mode and establish action disclosure for one exact Agent. */
  private initializeAgent(agent: Agent): void {
    if (this.isSubagent(agent)) {
      const state = this.persistentState(agent.session)
      if (state.active || state.wanted !== null) agent.session.append('persistent/mode', { active: false })
      this.offerActions(agent)
      return
    }
    this.adoptLoggedSelection(agent)
    this.offerActions(agent)
  }

  private stateOf(session: Session): PersistentSessionState {
    const existing = this.states.get(session)
    if (existing !== undefined) return existing
    const state: PersistentSessionState = { pending: undefined, run: undefined, humanTurn: undefined }
    this.states.set(session, state)
    return state
  }

  private persistentState(session: Session): PersistentUnitState {
    if (this.persistentProjectionHandle === undefined) {
      throw new PersistentModeError(
        'persistent mode is not ready; await plugin activation before running an agent',
        'PERSISTENT_STATE_UNAVAILABLE',
      )
    }
    return this.persistentProjectionHandle.stateOf(session)
  }

  private loggedActive(session: Session): boolean {
    return this.persistentState(session).active
  }

  private pendingActive(session: Session): boolean | undefined {
    return this.stateOf(session).pending
  }

  /** The state a proposed step presents: a pending selection, else the logged state. */
  private selectedActive(session: Session): boolean {
    return this.pendingActive(session) ?? this.loggedActive(session)
  }

  private hasOpenTurn(session: Session): boolean {
    return this.ctx.agents.turnBoundaryOf(session).openTurnStartSeq !== null
  }

  /**
   * Read the logged persistent state and any selected state awaiting the next
   * accepted in-turn pre-step.
   *
   * @param agent The agent to read.
   * @returns Current logged state plus a pending selection, when present.
   */
  get(agent: Agent): { active: boolean; pending?: boolean } {
    const active = this.loggedActive(agent.session)
    const pending = this.stateOf(agent.session).pending
    return pending === undefined ? { active } : { active, pending }
  }

  /**
   * Select whether persistent mode should be active. Between turns the method
   * appends the change immediately because no in-turn pre-step will run until
   * another prompt starts a turn. During an open turn the selection remains
   * pending until the next accepted in-turn pre-step. Selecting the current or
   * already-pending state is a no-op.
   *
   * Switching off withdrawals automatic continuation at once, even while the
   * logged commit still waits for the step boundary, so a run cannot race a
   * human's stop request.
   *
   * @param agent The agent to switch.
   * @param active Whether persistent mode should be active.
   * @returns what happened: `committed`, `queued`, `cancelled`, or `noop`.
   */
  set(agent: Agent, active: boolean): 'committed' | 'queued' | 'cancelled' | 'noop' {
    const session = agent.session
    const state = this.stateOf(session)
    const target = state.pending ?? this.loggedActive(session)
    if (active === target) return 'noop'
    if (this.hasOpenTurn(session)) {
      state.pending = active
      if (!active) this.disarmRun(session)
      else if (this.hasLiveRun(session)) {
        const run = this.stateOf(session).run as RunState
        run.armed = true
        delete run.disarm
        this.emitChange(agent)
      }
      this.offerActions(agent)
      this.emitChange(agent)
      return this.loggedActive(session) === active ? 'cancelled' : 'queued'
    }
    // No open turn: commit now. Delete only after append succeeds so a
    // failed durable write leaves the selection retryable, not dropped.
    if (active === this.loggedActive(session)) {
      state.pending = undefined
      this.offerActions(agent)
      this.emitChange(agent)
      return 'cancelled'
    }
    session.append('persistent/mode', { active })
    state.pending = undefined
    if (!active) this.finishRun(session, 'mode-off')
    this.offerActions(agent)
    agent.inject(this.narration(active))
    this.emitChange(agent)
    return 'committed'
  }

  /**
   * Read the current process-local run, including a run that has ended.
   *
   * @param agent The agent to read.
   * @returns the run snapshot, or undefined before the first run in this process.
   */
  runOf(agent: Agent): PersistentRunView | undefined {
    return this.viewOf(this.refreshRun(agent.session))
  }

  /**
   * Read the mode, its run and the current pause reason.
   *
   * @param agent The agent to read.
   * @returns the status the `/persistent` command reports.
   */
  status(agent: Agent): PersistentStatusView {
    const session = agent.session
    const state = this.persistentState(session)
    const pending = this.pendingActive(session)
    const active = pending ?? state.active
    const run = this.refreshRun(session)
    const view = this.viewOf(run)
    const pause = active ? this.pauseOf(agent, run) : undefined
    return {
      active,
      pending: pending !== undefined && pending !== state.active,
      ...(view === undefined ? {} : { run: view }),
      ...(pause === undefined ? {} : { pause }),
      ...(this.config.maxContinuations === undefined ? {} : { maxContinuations: this.config.maxContinuations }),
    }
  }

  /** Commit a pending transition and return its notice for user selections. */
  private onBoundary(session: Session): { committed: boolean; narration?: UserMessage } {
    const state = this.stateOf(session)
    const pending = state.pending
    if (pending === undefined) return { committed: false }
    if (pending === this.loggedActive(session)) {
      state.pending = undefined
      return { committed: false }
    }
    session.append('persistent/mode', { active: pending })
    // Delete only after append succeeds so a later accepted in-turn pre-step
    // can retry a failed durable write.
    state.pending = undefined
    if (!pending) this.finishRun(session, 'mode-off')
    return { committed: true, narration: this.narration(pending) }
  }

  /** Build the notice accompanying a committed user-selected transition. */
  private narration(target: boolean): UserMessage {
    const text = target
      ? 'The user switched this session to persistent mode.'
      : 'The user switched persistent mode off for this session.'
    return createUserMessage({
      content: [{ type: 'text', text }],
      source: { kind: 'persistent-mode', form: 'notice', summary: text },
    })
  }

  /** Disclose the two actions once the mode is selected or has been entered; withdraw a cancelled first entry. */
  private offerActions(agent: Agent): void {
    const offered = !this.isSubagent(agent)
      && (this.selectedActive(agent.session) || this.persistentState(agent.session).entered)
    const restriction = this.actionRestrictions.get(agent)
    if (offered) {
      if (restriction === undefined) return
      this.actionRestrictions.delete(agent)
      restriction()
      return
    }
    if (restriction !== undefined) return
    this.actionRestrictions.set(agent, agent.ctx.tools.restrict({ deny: [PERSISTENT_WAIT, PERSISTENT_DONE] }))
  }

  private hasLiveRun(session: Session): boolean {
    const run = this.stateOf(session).run
    return run !== undefined && run.ended === undefined
  }

  /** Renew a rolling deadline or end an expired run on read, so every consumer sees the same state. */
  private refreshRun(session: Session): RunState | undefined {
    const run = this.stateOf(session).run
    if (run === undefined || run.ended !== undefined) return run
    const now = Date.now()
    // A renewal interval shorter than the budget rolls the deadline forward on
    // the first check after it elapses; after a long gap the fresh deadline
    // starts from now instead of replaying missed intervals.
    if (run.refreshIntervalSeconds > 0
      && run.refreshIntervalSeconds < run.budgetSeconds
      && now - run.renewedAt >= run.refreshIntervalSeconds * 1_000) {
      run.renewedAt = now
      run.deadline = now + run.budgetSeconds * 1_000
    }
    if (now >= run.deadline) {
      this.finishRun(session, 'deadline')
      return this.stateOf(session).run
    }
    return run
  }

  /** Apply the configured budget and caps to a run starting or resetting at now. */
  private configureRun(run: RunState, now: number): void {
    run.startedAt = now
    run.deadline = now + this.config.budgetSeconds * 1_000
    run.budgetSeconds = this.config.budgetSeconds
    run.refreshIntervalSeconds = this.config.refreshIntervalSeconds
    run.renewedAt = now
    run.continuations = 0
    if (this.config.maxContinuations === undefined) delete run.maxContinuations
    else run.maxContinuations = this.config.maxContinuations
  }

  /** Start a fresh run or reset the live one at a human anchor. */
  private enterRun(agent: Agent, anchor: MessageId | undefined): void {
    const state = this.stateOf(agent.session)
    const run = state.run
    if (run !== undefined && run.ended === undefined) {
      if (anchor !== undefined && run.anchorMessageId === anchor) return
      const now = Date.now()
      this.configureRun(run, now)
      run.armed = true
      delete run.disarm
      run.anchorMessageId = anchor
      this.emitChange(agent)
      return
    }
    const now = Date.now()
    state.run = {
      startedAt: now,
      deadline: now + this.config.budgetSeconds * 1_000,
      budgetSeconds: this.config.budgetSeconds,
      refreshIntervalSeconds: this.config.refreshIntervalSeconds,
      renewedAt: now,
      continuations: 0,
      ...(this.config.maxContinuations === undefined ? {} : { maxContinuations: this.config.maxContinuations }),
      armed: true,
      ...(anchor === undefined ? {} : { anchorMessageId: anchor }),
    }
    this.emitChange(agent)
  }

  private finishRun(session: Session, reason: PersistentRunEndReason): void {
    const state = this.stateOf(session)
    const run = state.run
    if (run === undefined || run.ended !== undefined) return
    run.ended = { reason, at: Date.now() }
    run.armed = false
    this.emitForSession(session)
  }

  /** Withdraw continuation authority while a pending mode switch stays on. */
  private disarmRun(session: Session): void {
    const run = this.refreshRun(session)
    if (run === undefined || run.ended !== undefined || !run.armed) return
    run.armed = false
    run.disarm = 'mode-switch'
  }

  /** Count one admitted automatic continuation and stop at an optional cap. */
  private recordContinuation(session: Session): void {
    const run = this.refreshRun(session)
    if (run === undefined || run.ended !== undefined) return
    run.continuations += 1
    if (run.maxContinuations !== undefined && run.continuations >= run.maxContinuations) {
      this.finishRun(session, 'continuation-limit')
      return
    }
    this.emitForSession(session)
  }

  /** Why automatic continuation is paused, when it is. */
  private pauseOf(agent: Agent, run: RunState | undefined): PersistentPauseReason | undefined {
    const plan = this.ctx.get('agentPresets')?.serviceFor(agent, 'planMode')?.get(agent)
    const goal = this.ctx.get('goals')?.get(agent)
    return resolvePause({
      planActive: plan !== undefined && (plan.pending ?? plan.active),
      goalArmed: goal !== undefined && goal.phase === 'active' && goal.activation === 'armed'
        && goal.roundsStarted < goal.maxGoalRounds,
      run: run === undefined
        ? undefined
        : { armed: run.armed, ended: run.ended !== undefined, disarm: run.disarm },
    })
  }

  private viewOf(run: RunState | undefined): PersistentRunView | undefined {
    if (run === undefined) return undefined
    return {
      startedAt: run.startedAt,
      deadline: run.deadline,
      budgetSeconds: run.budgetSeconds,
      refreshIntervalSeconds: run.refreshIntervalSeconds,
      continuations: run.continuations,
      ...(run.maxContinuations === undefined ? {} : { maxContinuations: run.maxContinuations }),
      armed: run.armed,
      ...(run.ended === undefined ? {} : { ended: { reason: run.ended.reason, at: run.ended.at } }),
    }
  }

  /** Publish one change for the live Agent of a Session, when one is still attached. */
  private emitForSession(session: Session): void {
    const agent = this.ctx.agents.get(session.id)
    /* v8 ignore next -- a Session may outlive its Agent during disposal */
    if (agent !== undefined && agent.session === session) this.emitChange(agent)
  }

  /** Publish one process-local state change for a live Agent. */
  private emitChange(agent: Agent): void {
    /* v8 ignore next -- callers read the live Agent from the registry */
    if (this.ctx.agents.get(agent.id) !== agent) return
    this.ctx.emit('persistent/state-changed', {
      agent,
      active: this.loggedActive(agent.session),
      run: this.viewOf(this.stateOf(agent.session).run),
    })
  }

  /** Read the live run or fail with the typed unavailable code. */
  private requireRun(agent: Agent, toolName: string): RunState {
    if (!this.loggedActive(agent.session)) {
      throw new PersistentModeError(
        `${toolName} requires an active persistent run, and persistent mode is off`,
        'PERSISTENT_NOT_ACTIVE',
      )
    }
    const run = this.refreshRun(agent.session)
    if (run === undefined || run.ended !== undefined) {
      throw new PersistentModeError(
        `${toolName} requires an active persistent run; the previous run ended and the next human request starts a new one`,
        'PERSISTENT_RUN_INACTIVE',
      )
    }
    return run
  }

  /** The bounded, cancellable, budget-aware wait action. */
  private waitTool(): ReturnType<typeof defineTool> {
    const maximum = this.config.maxWaitSeconds
    return defineTool({
      name: PERSISTENT_WAIT,
      host: 'independent',
      description: 'Wait for a bounded interval while external work advances, instead of polling tightly. '
        + `Accepts 1-${String(maximum)} whole seconds and is clamped to the run's remaining budget; `
        + 'the wait ends early when new human input arrives or Stop cancels the turn. '
        + 'Returns the current UTC time, whether new input interrupted the wait, and the remaining budget in whole minutes.',
      parameters: {
        seconds: {
          type: 'integer',
          required: true,
          description: `Whole seconds to wait, from 1 to ${String(maximum)}.`,
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            time: { type: 'string', required: true },
            remainingMinutes: { type: 'integer', required: true },
            modeActive: { type: 'boolean', required: true },
            runActive: { type: 'boolean', required: true },
            interrupted: { type: 'boolean', required: true },
          },
        },
        render: (_args, value) => {
          /* v8 ignore next -- a live run implies the mode is active */
          const mode = value.modeActive ? 'active' : 'inactive'
          const prefix = value.interrupted ? 'Wait ended early because new input arrived. ' : ''
          const text = prefix + (value.runActive
            ? `Current UTC time: ${value.time}. Persistent mode: ${mode}; the run is active with ${String(value.remainingMinutes)} minutes remaining.`
            : `Current UTC time: ${value.time}. Persistent mode: ${mode}; the run has ended, so no further automatic continuation starts until the next human request.`)
          return [{ type: 'text', text }]
        },
      },
      execute: async ({ seconds }, exec) => {
        if (!Number.isSafeInteger(seconds) || seconds < 1) {
          throw new ToolArgsError(['seconds must be a positive whole number'])
        }
        if (seconds > maximum) {
          throw new ToolArgsError([`seconds must not exceed ${String(maximum)}`])
        }
        const agent = exec.agent
        if (agent === undefined) throw new ToolContextUnavailableError(`${PERSISTENT_WAIT} requires a calling agent`)
        let run = this.requireRun(agent, PERSISTENT_WAIT)
        const now = Date.now()
        const remainingMs = Math.max(0, run.deadline - now)
        const waitMs = Math.min(seconds * 1_000, remainingMs)
        let interrupted = [...agent.inbox.nextStep, ...agent.inbox.nextTurn]
          .some(message => message.source.kind === 'user')
        const stop = new AbortController()
        const offInserted = agent.ctx.on('agent/inbox/inserted', ({ message }) => {
          if (message.source.kind !== 'user') return
          interrupted = true
          stop.abort()
        })
        try {
          if (waitMs > 0 && !interrupted) {
            try {
              await wait(waitMs, undefined, { signal: AbortSignal.any([exec.signal, stop.signal]) })
            } catch (error: unknown) {
              if (exec.signal.aborted || !stop.signal.aborted) throw error
            }
          }
        } finally {
          offInserted()
        }
        /* v8 ignore next -- the run cannot vanish while the action holds it */
        run = this.refreshRun(agent.session) ?? run
        return {
          time: new Date().toISOString(),
          remainingMinutes: run.ended === undefined ? remainingMinutes(run, Date.now()) : 0,
          modeActive: this.loggedActive(agent.session),
          runActive: run.ended === undefined,
          interrupted,
        }
      },
    })
  }

  /** The explicit completion action; it ends the run without disabling the mode. */
  private doneTool(): ReturnType<typeof defineTool> {
    return defineTool({
      name: PERSISTENT_DONE,
      host: 'independent',
      description: 'Declare that no further authorized, useful follow-up remains in this persistent run. '
        + 'It ends the run and stops automatic continuation, but leaves persistent mode on; '
        + 'the next human request starts a new run with a fresh budget.',
      parameters: {},
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            modeActive: { type: 'boolean', required: true },
            runActive: { type: 'boolean', required: true },
          },
        },
        render: (_args, value) => [{
          type: 'text',
          /* v8 ignore next -- a live run implies the mode is active */
          text: `Persistent run ended. Persistent mode is ${value.modeActive ? 'still on' : 'off'}; `
            + 'no further automatic continuation starts until the next human request.',
        }],
      },
      execute: (_args, exec) => {
        const agent = exec.agent
        if (agent === undefined) throw new ToolContextUnavailableError(`${PERSISTENT_DONE} requires a calling agent`)
        this.requireRun(agent, PERSISTENT_DONE)
        this.finishRun(agent.session, 'done')
        return Promise.resolve({ modeActive: true, runActive: false })
      },
    })
  }
}

/** Ordinary human input, as opposed to mode narration or automatic continuation. */
function isHumanMessage(source: MessageSource): boolean {
  return source.kind === 'user'
}

export default PersistentModeController
