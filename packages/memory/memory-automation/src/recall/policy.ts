/**
 * Pure wake decision for recall reminder candidates. Freshness is evaluated
 * before cooldown, so candidates with no fresh keys return `none` even during
 * cooldown; fresh candidates defer while consumed wake entries inside the
 * cooldown window reach `wakesPerWindow`, and otherwise wake up to
 * `maxCandidates` of them.
 *
 * @module @deepseek-ai/dsh-memory-automation/recall/policy
 */

/** One recall candidate keyed for freshness and deduplication checks. */
export interface RecallPolicyCandidate {
  readonly key: string
  readonly path: string
}

/** Outcome of the recall wake policy. */
export type RecallWakeDecision =
  | { readonly kind: 'none' }
  | { readonly kind: 'defer'; readonly fresh: readonly RecallPolicyCandidate[] }
  | { readonly kind: 'wake'; readonly candidates: readonly RecallPolicyCandidate[] }

/** Inputs evaluated by the recall wake policy. */
export interface RecallWakePolicyInput {
  readonly now: number
  readonly candidates: readonly RecallPolicyCandidate[]
  readonly judged: ReadonlySet<string>
  readonly shown: ReadonlySet<string>
  readonly pendingReminderKeys: ReadonlySet<string>
  readonly deliveredTimes: readonly number[]
  readonly pendingAcceptedTimes: readonly number[]
  readonly cooldownMs: number
  readonly wakesPerWindow: number
  readonly maxCandidates: number
}

/**
 * Decide whether fresh recall candidates wake a reminder, defer in cooldown, or stay silent.
 * @param input - current time, candidates, freshness sets, consumed-wake timestamps, and wake limits.
 * @returns `none` without fresh candidates or candidate capacity, `defer` with the fresh candidates during cooldown,
 * or `wake` with the capped candidate slice.
 */
export function decideRecallWake(input: RecallWakePolicyInput): RecallWakeDecision {
  const unique: RecallPolicyCandidate[] = []
  const seenKeys = new Set<string>()
  for (const candidate of input.candidates) {
    if (seenKeys.has(candidate.key)) continue
    seenKeys.add(candidate.key)
    unique.push(candidate)
  }
  const fresh = unique.filter(candidate =>
    !input.judged.has(candidate.key)
    && !input.shown.has(candidate.key)
    && !input.pendingReminderKeys.has(candidate.key))
  if (fresh.length === 0) return { kind: 'none' }
  if (input.maxCandidates <= 0) return { kind: 'none' }
  let recentWakeCount = 0
  for (const time of input.deliveredTimes) {
    if (input.now - time < input.cooldownMs) recentWakeCount += 1
  }
  for (const time of input.pendingAcceptedTimes) {
    if (input.now - time < input.cooldownMs) recentWakeCount += 1
  }
  if (recentWakeCount >= input.wakesPerWindow) return { kind: 'defer', fresh }
  return { kind: 'wake', candidates: fresh.slice(0, input.maxCandidates) }
}
