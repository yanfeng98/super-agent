/**
 * Provider-routed model-request retry policy on the agent loop's request
 * recovery extension point. Each scheduled retry is durable before its cancellable wait.
 *
 * @module @deepseek-ai/dsh-llm-retry
 */

import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { z as zod } from 'zod'
import type { Agent, RequestFinishAction, RequestFinishPayload } from '@deepseek-ai/dsh-agent'
import { isAvailabilityFailureCode, isConnectionFailureCode, isQuotaFailureCode, resolveRetryPolicy } from '@deepseek-ai/dsh-llm'
import type {
  LlmFailure, ResolvedConnectionRetryPolicy, ResolvedNormalRetryPolicy, ResolvedRetryBackoff, ResolvedRetryPolicy,
} from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-session-projection'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { RetryId } from './brand.ts'
import type { LlmRetryEventData } from './types.ts'

export type { LlmRetryEventData, LlmRetryStartedEventData } from './types.ts'
export { RetryId } from './brand.ts'

export const name = 'llm-retry'
export const inject = ['agents', 'sessionProjections']

/** This policy executor has no config; providers own `retryPolicy`. */
export type Config = Readonly<Record<string, never>>

/** Runtime schema for {@link Config}. */
export const Config = z.object({}) as unknown as z<Config>

function validateConfig(config: Config): void {
  const [key] = Object.keys(config)
  if (key === undefined) return
  if (key === 'retryPolicy') {
    throw new Error('llm-retry: retryPolicy belongs under each provider configuration')
  }
  throw new Error(`llm-retry: unknown key "${key}"`)
}

/** Non-serializable hooks used to make timing policy deterministic in tests. */
export interface RetryInternals {
  /** Random sample in the inclusive zero-to-one range used for jitter. */
  random?: () => number
}

type DownstreamOutcome =
  | { readonly type: 'decision'; readonly decision: RequestFinishAction }
  | { readonly type: 'error'; readonly error: unknown }

async function settleDownstream(
  next: () => Promise<RequestFinishAction>,
): Promise<DownstreamOutcome> {
  try {
    return { type: 'decision', decision: await next() }
  } catch (error: unknown) {
    return { type: 'error', error }
  }
}

function localDelay(config: ResolvedRetryBackoff, retry: number, random: () => number): number {
  const exponent = Math.min(retry - 1, 1024)
  const exponential = Math.min(config.initialDelayMs * 2 ** exponent, config.maxDelayMs)
  const jitter = 1 - config.jitterRatio + 2 * config.jitterRatio * random()
  return Math.min(exponential * jitter, config.maxDelayMs)
}

function retryPolicyKey(policy: ResolvedRetryPolicy): string {
  return policy.mode === 'always'
    ? JSON.stringify([policy.mode, policy.initialDelayMs, policy.maxDelayMs, policy.jitterRatio])
    : JSON.stringify([
      policy.mode,
      policy.maxRetries,
      [...policy.retryableCodes].sort(),
      policy.initialDelayMs,
      policy.maxDelayMs,
      policy.jitterRatio,
    ])
}

function connectionPolicyKey(
  policy: ResolvedNormalRetryPolicy,
  connection: ResolvedConnectionRetryPolicy,
): string {
  // A connection chain has its own behavior facts, so changing only the
  // transient budget or backoff must not restart it, and changing its
  // eligibility or reconnection schedule must.
  return JSON.stringify([
    'connection',
    connection.unbounded,
    connection.maxRetries,
    connection.initialDelayMs,
    connection.maxDelayMs,
    connection.jitterRatio,
    [...policy.retryableCodes].sort(),
  ])
}

function retryStateKey(provider: string, policyKey: string): string {
  return JSON.stringify([provider, policyKey])
}

/** The reconnection policy for one failure, when the route and code select it. */
function connectionFor(policy: ResolvedRetryPolicy, code: string): ResolvedConnectionRetryPolicy | undefined {
  return policy.mode === 'normal' && isConnectionFailureCode(code) ? policy.connection : undefined
}

/** Normal finite limits used when an unbounded provider mode runs under a fallback chain. */
const NORMAL_FINITE_LIMITS: ResolvedNormalRetryPolicy = resolveRetryPolicy(undefined, 'llm-retry fallback-chain normal limit') as ResolvedNormalRetryPolicy

function cancellableDelay(delayMs: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false)
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve(true)
    }, delayMs)
    function onAbort(): void {
      clearTimeout(timer)
      resolve(false)
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

interface RetryStateEntry {
  retry: number
  retryId: RetryId
}

type LlmRetryState = Record<string, RetryStateEntry>

// The cast bridges the branded retry id, which Zod cannot express directly.
const llmRetryStateSchema: zod.ZodType<LlmRetryState> = zod.record(zod.string(), zod.object({
  retry: zod.number().int().nonnegative(),
  retryId: zod.string(),
})) as unknown as zod.ZodType<LlmRetryState>

/**
 * Install provider-routed normal or unbounded request recovery.
 * Recovery admitted during activation awaits projection registration. A
 * registration failure propagates; cancellation or disposal suppresses retries.
 * @param ctx - plugin context that owns the listener and active waits.
 * @param config - empty executor config; provider registrations own policy.
 * @param internals - non-serializable deterministic hooks for tests.
 * @returns when recovery listeners and their projection are ready.
 */
export async function apply(ctx: Context, config: Config = {}, internals: RetryInternals = {}): Promise<void> {
  validateConfig(config)
  const projectionReady = ctx.sessionProjections.register({
    key: 'llmRetry',
    stateVersion: 1,
    stateSchema: llmRetryStateSchema,
    init: () => ({}),
    apply: (state, event) => {
      if (event.type === 'step/start' || event.type === 'turn/end'
        || event.type === 'model/fallback-switch' || event.type === 'model/selection'
        || event.type === 'model/chain-selection') return {}
      if (event.type !== 'llm/retry') return state
      const key = retryStateKey(event.data.provider, event.data.policyKey)
      const entry = state[key]
      if (entry?.retry === event.data.retry && entry.retryId === event.data.retryId) return state
      return { ...state, [key]: { retry: event.data.retry, retryId: event.data.retryId } }
    },
  })
  const random = internals.random ?? Math.random
  const lifetime = new AbortController()
  const active = new Set<Promise<RequestFinishAction>>()

  function track(operation: Promise<RequestFinishAction>): Promise<RequestFinishAction> {
    const tracked = operation.finally(() => active.delete(tracked))
    active.add(tracked)
    return tracked
  }

  async function backoff(
    agent: Agent,
    turn: number,
    step: number,
    failure: LlmFailure,
    provider: string,
    policy: ResolvedRetryPolicy,
    policyKey: string,
    retry: number,
    retryId: RetryId,
    delayMs: number,
    maxRetries: number | undefined,
    signal: AbortSignal,
  ): Promise<RequestFinishAction> {
    const fusedSignal = AbortSignal.any([signal, lifetime.signal])
    const eventData: LlmRetryEventData = {
      retryId,
      turn,
      step,
      provider,
      mode: policy.mode,
      policyKey,
      retry,
      ...maxRetries === undefined ? {} : { maxRetries },
      delayMs,
      failure,
    }
    agent.session.append('llm/retry', eventData)
    if (!await cancellableDelay(delayMs, fusedSignal)) return
    agent.session.append('llm/retry-started', { retryId, turn, step, retry })
    return { kind: 'retry' }
  }

  async function recover(
    { agent, turn, step, config: { provider }, reason, retryPolicy: policy, signal, fallbackChain }: RequestFinishPayload,
    next: () => Promise<RequestFinishAction>,
  ): Promise<RequestFinishAction> {
    if (reason.kind !== 'error' && reason.kind !== 'aborted') return next()
    const { failure } = reason
    if (policy === undefined) return next()
    const llmRetryProjectionHandle = await projectionReady
    if (signal.aborted || ctx.fiber.uid === null || lifetime.signal.aborted) return
    const chainScoped = fallbackChain !== undefined
    const availability = isAvailabilityFailureCode(failure.code)
    if (chainScoped && availability && isQuotaFailureCode(failure.code)) return next()
    let alwaysDownstream: DownstreamOutcome | undefined
    if (policy.mode === 'always') {
      const fusedSignal = AbortSignal.any([signal, lifetime.signal])
      // The loop and plugin lifetime stay open until delegated recovery settles.
      // An abort then wins before the decision or fallback can mutate later state.
      const downstream = await settleDownstream(next)
      alwaysDownstream = downstream
      if (fusedSignal.aborted) return
      if (downstream.type === 'error') {
        ctx.logger.warn(
          `llm-retry: provider "${provider}" always policy ignored a downstream recovery failure: %o`,
          downstream.error,
        )
      }
      if (downstream.type === 'decision' && downstream.decision?.kind === 'retry') {
        return downstream.decision
      }
    } else if (!policy.retryableCodes.includes(failure.code)) {
      return next()
    }
    // Always mode already settled its downstream recovery; reuse that outcome
    // instead of invoking the waterfall's next callback twice.
    const delegate = async (): Promise<RequestFinishAction> => {
      if (alwaysDownstream === undefined) return next()
      if (alwaysDownstream.type === 'error') throw alwaysDownstream.error
      return alwaysDownstream.decision
    }

    const connection = connectionFor(policy, failure.code)
    const policyKey = connection !== undefined && policy.mode === 'normal'
      ? connectionPolicyKey(policy, connection)
      : retryPolicyKey(policy)
    const retryState = llmRetryProjectionHandle.stateOf(agent.session)
    const previous = retryState[retryStateKey(provider, policyKey)]
    const previousRetry = previous?.retry ?? 0
    // A connection chain has its own budget and backoff; an unbounded chain
    // keeps reconnecting until success, cancellation, or disposal. A selected
    // fallback chain gives availability failures a finite per-entry budget so
    // the loop can advance: explicit chain limits cap finite policies, and
    // unbounded provider modes use the chain limit or their normal finite limit.
    let maxRetries: number | undefined
    if (connection === undefined) {
      if (policy.mode === 'normal') {
        maxRetries = policy.maxRetries
        if (chainScoped && availability && fallbackChain.retryLimit !== undefined) {
          maxRetries = Math.min(maxRetries, fallbackChain.retryLimit)
        }
      } else if (chainScoped && availability) {
        maxRetries = fallbackChain.retryLimit
          ?? (isConnectionFailureCode(failure.code)
            ? NORMAL_FINITE_LIMITS.connection.maxRetries
            : NORMAL_FINITE_LIMITS.maxRetries)
      }
    } else if (connection.unbounded) {
      if (chainScoped && availability) {
        maxRetries = fallbackChain.retryLimit ?? connection.maxRetries
      }
    } else {
      maxRetries = connection.maxRetries
      if (chainScoped && availability && fallbackChain.retryLimit !== undefined) {
        maxRetries = Math.min(maxRetries, fallbackChain.retryLimit)
      }
    }
    if (maxRetries !== undefined && previousRetry >= maxRetries) return delegate()
    const retry = previousRetry + 1
    const retryId = previous?.retryId ?? brandString<RetryId>(randomUUID())
    const backoffPolicy: ResolvedRetryBackoff = connection ?? policy
    let delayMs: number
    if (failure.providerRetryAfterMs !== undefined
      && Number.isFinite(failure.providerRetryAfterMs)
      && failure.providerRetryAfterMs > 0) {
      if (failure.providerRetryAfterMs > backoffPolicy.maxDelayMs) {
        // Bounded chains honor the provider instruction by delegating; always
        // mode and unbounded connection chains keep reconnecting locally.
        const unboundedMode = policy.mode === 'always' || (connection !== undefined && connection.unbounded)
        if (maxRetries !== undefined && !unboundedMode) return delegate()
        delayMs = localDelay(backoffPolicy, retry, random)
      } else {
        delayMs = failure.providerRetryAfterMs
      }
    } else {
      delayMs = localDelay(backoffPolicy, retry, random)
    }

    return backoff(
      agent, turn, step, failure, provider, policy, policyKey, retry, retryId, delayMs, maxRetries, signal,
    )
  }

  const disposeListener = ctx.on('agent/request-finish', (
    payload,
    next: () => Promise<RequestFinishAction>,
  ) => {
    return track(recover(payload, next))
  })

  ctx.effect(() => async () => {
    disposeListener()
    lifetime.abort(new Error('llm-retry plugin disposed'))
    await Promise.allSettled([...active])
  }, 'llm-retry: abort and drain active recovery')
  await projectionReady
}
