/**
 * Same-session automatic continuation for persistent mode.
 *
 * The driver submits one attributed follow-up turn after each normal turn that
 * ends in an active, armed persistent run. The mode service owns the run, its
 * budget, the continuation cap and the pause reasons; this plugin owns the
 * scheduling, the delay re-checks and the race fence between an automatic
 * continuation and human input, plan mode and an armed goal.
 *
 * See packages/persistent/persistent-round-driver/README.md.
 *
 * @module @deepseek-ai/dsh-persistent-round-driver
 */

import { setTimeout as wait } from 'node:timers/promises'
import { FiberState } from '@deepseek-ai/cordis'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent, PreStepDecision } from '@deepseek-ai/dsh-agent'
import type { ContinuationAttempt } from '@deepseek-ai/dsh-agent/continuation-fence'
import { ContinuationFence } from '@deepseek-ai/dsh-agent/continuation-fence'
import type { ContinuationFenceSpec } from '@deepseek-ai/dsh-agent/continuation-fence'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { ContentBlock, MessageSource } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-goal'
import type { PersistentRunView } from '@deepseek-ai/dsh-persistent-mode'
import type {} from '@deepseek-ai/dsh-persistent-mode'
import type { Session, SessionEvent, UserMessage } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-plan-mode'
import type {} from '@deepseek-ai/dsh-subagent'
import { resolveConfig, type Config } from './config.ts'
import { renderPersistentRoundPrompt } from './prompt.ts'

export type { Config } from './config.ts'

export const name = 'persistent-round-driver'
export const inject = ['agents', 'persistentMode']

/** Identity reserved before one automatic continuation enters the agent inbox. */
interface PersistentRoundIdentity {
  readonly round: number
}

/** Serialized process-local scheduling state for one exact Agent lifecycle. */
interface DriverState {
  readonly agent: Agent
  readonly fence: ContinuationFence<PersistentRoundIdentity>
  requested: boolean
  run: Promise<void> | undefined
  stopping: boolean
  /** A driver failure stops scheduling until the next human request. */
  failed: boolean
  /** The re-check delay, aborted by teardown. */
  delay: AbortController | undefined
}

/** Whether a source identifies an automatic, positive-numbered continuation. */
function isPersistentSource(source: MessageSource): source is { kind: 'persistent'; round: number } {
  return source.kind === 'persistent' && source.round > 0
}

/** Source vocabulary the shared fence uses for persistent continuations. */
const persistentFenceSpec: ContinuationFenceSpec<PersistentRoundIdentity> = {
  identityOf: source => isPersistentSource(source) ? { round: source.round } : undefined,
  sameIdentity: (left, right) => left.round === right.round,
  displaced: source => source.kind === 'persistent',
}

/**
 * Install automatic persistent continuation and its race fences.
 *
 * @param ctx - plugin context; the driver's scheduling and listeners are disposed with it.
 * @param config - the re-check delay, validated at load.
 */
export function apply(ctx: Context, config: Config): void {
  const { recheckDelayMs } = resolveConfig(config)
  const states = new Map<Agent, DriverState>()

  /** Create state for one exact currently live Agent. */
  function stateFor(agent: Agent): DriverState {
    let state = states.get(agent)
    if (state === undefined) {
      state = {
        agent,
        fence: new ContinuationFence(persistentFenceSpec),
        delay: undefined,
        failed: false,
        requested: false,
        run: undefined,
        stopping: false,
      }
      states.set(agent, state)
    }
    return state
  }

  // Releases drivers still joining subagents when the plugin unloads.
  const unloading = Promise.withResolvers<void>()

  /** Remove one still-queued continuation so later human input is never stranded. */
  function removeQueued(state: DriverState, attempt: Readonly<ContinuationAttempt<PersistentRoundIdentity>>): void {
    try {
      state.agent.inbox.remove(attempt.messageId)
    } catch (error: unknown) {
      ctx.logger.warn(`persistent-round-driver: could not withdraw continuation for agent "${state.agent.id}": ${renderThrown(error)}`)
    }
  }

  /**
   * Withdraw every unadmitted continuation the current state no longer authorizes.
   *
   * A queued message is removed from the inbox; a claimed one cannot be, so it
   * is invalidated and the pre-step listener rejects it with displaced messages
   * restored.
   */
  function withdrawUnauthorized(state: DriverState): void {
    const attempt = state.fence.attempt
    if (attempt === undefined) return
    if (attempt.phase === 'queued') {
      removeQueued(state, attempt)
      state.fence.clear()
      return
    }
    if (attempt.phase === 'claimed') state.fence.invalidate()
  }

  /** Whether the exact Agent is live, idle and free of inner scheduling state. */
  function readyToDrive(state: DriverState): boolean {
    return ctx.fiber.state === FiberState.ACTIVE
      && !state.stopping
      && !state.failed
      && ctx.agents.get(state.agent.id) === state.agent
      && state.agent.status === 'idle'
      && !state.fence.competing
  }

  /**
   * Read the run and the mode's authority without requiring an idle agent.
   *
   * The service resolves the live pause reasons (plan mode, an armed goal, an
   * ended run, a compacted session, a pending switch), so precedence is live
   * rather than cached here. The pre-step admission check uses this read too:
   * it runs while the agent is already `running`.
   */
  function authorizedRun(state: DriverState): PersistentRunView | undefined {
    const { agent } = state
    const presence = ctx.persistentMode.get(agent)
    if (!presence.active || presence.pending !== undefined) return undefined
    const status = ctx.persistentMode.status(agent)
    if (status.pause !== undefined) return undefined
    const run = status.run
    if (run === undefined || run.ended !== undefined || !run.armed) return undefined
    return run
  }

  /** Settle the fence at an idle point and re-evaluate scheduling. */
  function settleAtIdle(state: DriverState): void {
    state.fence.settleCompeting()
    const attempt = state.fence.attempt
    if (attempt !== undefined) {
      // A reservation still queued at idle cannot run; withdraw it so human
      // input queued behind it is not stranded. A claimed or admitted attempt
      // has already settled with its turn, so the next pass starts fresh.
      if (attempt.phase === 'queued') removeQueued(state, attempt)
      state.fence.clear()
    }
    requestDrive(state)
  }

  /** Wait the configured delay, re-checking nothing; teardown aborts it. */
  async function recheckDelay(state: DriverState): Promise<boolean> {
    const controller = new AbortController()
    state.delay = controller
    try {
      await wait(recheckDelayMs, undefined, { signal: controller.signal })
      return true
    } catch {
      // The only rejection is the teardown abort.
      return false
    } finally {
      state.delay = undefined
    }
  }

  /** Join the agent's progressing descendants before reserving a continuation. */
  async function awaitDescendants(state: DriverState): Promise<boolean> {
    const subagents = ctx.get('subagents')
    if (subagents === undefined) return true
    await Promise.race([subagents.waitForTreeWork(state.agent), unloading.promise])
    return !state.stopping
  }

  /** Reserve at most one attributed continuation for the live run. */
  async function drive(state: DriverState): Promise<void> {
    if (!readyToDrive(state)) return
    // A live reservation owns the next step; only its settlement starts a new
    // scheduling pass.
    if (state.fence.attempt !== undefined) return
    let run = authorizedRun(state)
    if (run === undefined) return
    if (!await recheckDelay(state)) return
    if (!readyToDrive(state)) return
    run = authorizedRun(state)
    if (run === undefined) return
    if (!await awaitDescendants(state)) return
    if (!readyToDrive(state)) return
    run = authorizedRun(state)
    if (run === undefined) return

    const round = run.continuations + 1
    const content: readonly ContentBlock[] = renderPersistentRoundPrompt(run, round, Date.now())
    const message = createUserMessage({ content, source: { kind: 'persistent', round } })
    state.fence.reserve({ round }, message)
    try {
      state.agent.followup(message)
    } catch (error: unknown) {
      state.fence.clear()
      state.failed = true
      ctx.logger.warn(`persistent-round-driver: could not queue continuation ${String(round)} for agent "${state.agent.id}": ${renderThrown(error)}`)
    }
  }

  /** Fail closed unless the claimed prompt is still this fence's exact reservation for a live run. */
  function validReservation(
    state: DriverState,
    content: readonly ContentBlock[],
    source: { kind: 'persistent'; round: number },
  ): boolean {
    if (!state.fence.claimable(content, source)) return false
    const run = authorizedRun(state)
    return run !== undefined && source.round === run.continuations + 1
  }

  /** Run one reservation check and stop automatic work when the mode read fails. */
  function claimAuthorized(
    state: DriverState,
    content: readonly ContentBlock[],
    source: { kind: 'persistent'; round: number },
    phase: 'pre-step' | 'post-decision',
  ): boolean {
    try {
      return validReservation(state, content, source)
    } catch (error: unknown) {
      ctx.logger.warn(`persistent-round-driver: ${phase} check failed for agent "${state.agent.id}": ${renderThrown(error)}`)
      state.failed = true
      return false
    }
  }

  /** Drain one coalesced scheduling request, containing a failing pass. */
  async function drain(state: DriverState): Promise<void> {
    while (state.requested && !state.stopping) {
      state.requested = false
      try {
        await drive(state)
      } catch (error: unknown) {
        state.failed = true
        ctx.logger.warn(`persistent-round-driver: driver failed for agent "${state.agent.id}": ${renderThrown(error)}`)
      }
    }
  }

  /** Coalesce triggers onto one agent-local serialized driver. */
  function requestDrive(state: DriverState): void {
    /* v8 ignore next -- teardown closes admission before its await; this repels a notification delivered inside that window */
    if (state.stopping) return
    state.requested = true
    if (state.run !== undefined) return
    let started: Promise<void>
    try {
      started = ctx.agents.withoutInitiator(() => drain(state))
    } catch (error: unknown) {
      state.failed = true
      ctx.logger.warn(`persistent-round-driver: could not start driver for agent "${state.agent.id}": ${renderThrown(error)}`)
      return
    }
    state.run = started
    const settle = (): void => {
      state.run = undefined
      if (state.requested && !state.stopping) requestDrive(state)
    }
    void started.then(settle, (error: unknown) => {
      state.failed = true
      ctx.logger.warn(`persistent-round-driver: driver task rejected for agent "${state.agent.id}": ${renderThrown(error)}`)
      settle()
    })
  }

  /** Stop one driver at unload and collect the work it owns to drain. */
  function stopDriver(state: DriverState): Promise<void>[] {
    state.stopping = true
    state.delay?.abort()
    const waits: Promise<void>[] = []
    const attempt = state.fence.attempt
    if (attempt !== undefined) {
      state.fence.invalidate()
      if (attempt.phase === 'queued') removeQueued(state, attempt)
      else if (state.agent.status === 'running') {
        state.agent.cancel({ kind: 'parent' })
        waits.push(state.agent.whenIdle())
      }
    }
    if (state.run !== undefined) waits.push(state.run)
    return waits
  }

  /** Process one durable session event of an Agent this driver follows. */
  function onSessionEvent(session: Session, event: SessionEvent): void {
    const agent = ctx.agents.get(session.id)
    if (agent === undefined || agent.session !== session) return
    const state = stateFor(agent)
    switch (event.type) {
      case 'user/message':
        state.fence.trackAdmission(event.data.id)
        // A human request starts a fresh run; a driver failure only stopped
        // scheduling within the previous one.
        if (event.data.source.kind === 'user') state.failed = false
        return
      case 'turn/end': {
        const reason = event.data.reason
        if (reason.kind === 'completed') return
        // The mode service ends the run on every abnormal outcome; this driver
        // withdraws its own unadmitted prompt instead of waiting for the next pass.
        withdrawUnauthorized(state)
        return
      }
      case 'plan/mode':
      case 'persistent/mode':
      case 'goal/change':
        requestDrive(state)
        return
      default:
        return
    }
  }

  ctx.effect(function* () {
    ctx.on('agent/created', ({ agent }) => {
      const state = stateFor(agent)
      state.fence.reset()
      state.failed = false
    })
    ctx.on('agent/disposed', ({ agent }) => {
      const state = states.get(agent)
      state?.delay?.abort()
      states.delete(agent)
    })
    ctx.on('agent/status', ({ agent, status }) => {
      if (status !== 'idle') return
      settleAtIdle(stateFor(agent))
    })
    ctx.on('agent/error', ({ agent }) => {
      // The mode service ends the run; no later continuation may be scheduled.
      withdrawUnauthorized(stateFor(agent))
    })

    ctx.on('agent/inbox/inserted', ({ agent, message }) => {
      if (!agent.inbox.nextTurn.some(candidate => candidate.id === message.id)) return
      const state = stateFor(agent)
      state.fence.trackInsertion(message)
      if (message.source.kind === 'user') state.failed = false
      if (state.fence.attempt?.phase === 'queued' && state.fence.attempt.stale) {
        // A person's prompt is already queued ahead of this automatic one.
        removeQueued(state, state.fence.attempt)
        state.fence.clear()
      }
      requestDrive(state)
    })
    ctx.on('agent/inbox/claimed', ({ agent, message }) => {
      stateFor(agent).fence.trackClaim(message)
    })
    ctx.on('agent/inbox/discarded', ({ agent, message }) => {
      stateFor(agent).fence.trackDiscard(message)
    })
    ctx.on('session/event', onSessionEvent)

    ctx.on('persistent/state-changed', ({ agent, active, run }) => {
      const state = stateFor(agent)
      if (!active || run === undefined || run.ended !== undefined || !run.armed) {
        withdrawUnauthorized(state)
      }
      requestDrive(state)
    })

    /** Reject one stale reservation and restore the messages it displaced. */
    function withdrawStale(
      state: DriverState,
      agent: Agent,
      messages: readonly UserMessage[],
      submitted: UserMessage & { source: { kind: 'persistent'; round: number } },
    ): PreStepDecision {
      state.fence.expire(submitted.source)
      state.fence.restoreDisplaced(agent.inbox, messages, submitted.id)
      requestDrive(state)
      return { kind: 'reject' }
    }

    /** Run the later pre-step listeners, releasing the reservation if they throw. */
    async function runDownstream(
      state: DriverState,
      signal: AbortSignal,
      next: () => Promise<PreStepDecision>,
    ): Promise<PreStepDecision> {
      try {
        return await next()
      } catch (error: unknown) {
        if (!signal.aborted) {
          // A throwing downstream hook drops the whole step proposal; clear the
          // reservation before the balanced no-step turn returns to idle.
          state.fence.clear()
          requestDrive(state)
        }
        throw error
      }
    }

    ctx.on('agent/pre-step', async ({ agent, messages, signal }, next): Promise<PreStepDecision> => {
      const submitted = messages.find((message): message is UserMessage & { source: { kind: 'persistent'; round: number } } =>
        isPersistentSource(message.source))
      if (submitted === undefined) return next()
      const state = stateFor(agent)
      if (!claimAuthorized(state, submitted.content, submitted.source, 'pre-step')) {
        return withdrawStale(state, agent, messages, submitted)
      }
      const decision = await runDownstream(state, signal, next)
      if (signal.aborted) {
        if (decision.kind === 'enter') state.fence.restoreDisplaced(agent.inbox, decision.messages, submitted.id)
        return decision
      }
      if (decision.kind === 'reject') {
        // A downstream rejection is not retried automatically; the next human
        // request decides whether the work continues.
        state.fence.clear()
        state.failed = true
        return decision
      }
      if (!claimAuthorized(state, submitted.content, submitted.source, 'post-decision')) {
        state.fence.clear()
        return withdrawStale(state, agent, decision.messages, submitted)
      }
      return decision
    })

    // Loading a lifecycle driver over existing agents never starts automatic
    // work from state an earlier producer instance left behind; only a later
    // human request starts a run this driver may continue.
    for (const agent of ctx.agents.list()) stateFor(agent)

    // Yielded after listener registration, so this close runs first and the
    // composite effect removes listeners only after its promise settles.
    yield async () => {
      unloading.resolve()
      const waits = [...states.values()].flatMap(stopDriver)
      await Promise.allSettled(waits)
      states.clear()
    }
  }, 'persistent-round-driver lifecycle')
}

/** Human-readable unexpected values for logs. */
function renderThrown(value: unknown): string {
  return value instanceof Error ? value.message : String(value)
}
