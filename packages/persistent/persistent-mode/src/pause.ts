/**
 * The pause decision for automatic continuation: a pure fold over the current
 * run and the neighbouring continuation owners. Keeping the decision free of
 * service lookups lets every branch be exercised directly.
 *
 * @module @deepseek-ai/dsh-persistent-mode/pause
 */

import type { PersistentPauseReason } from './types.ts'

/** The process-local run facts the pause decision reads. */
export interface PauseRunState {
  readonly armed: boolean
  readonly ended: boolean
  readonly disarm?: 'compacted' | 'mode-switch' | undefined
}

/** Everything the pause decision reads. */
export interface PauseInputs {
  /** Plan mode is selected or active for the same Agent. */
  readonly planActive: boolean
  /** An active goal is armed and still has rounds. */
  readonly goalArmed: boolean
  /** The current run, when this process has one. */
  readonly run: PauseRunState | undefined
}

/**
 * Decide why automatic continuation is paused while the mode is active.
 *
 * @param inputs - the run plus the neighbouring mode and goal eligibility.
 * @returns the pause reason, or undefined when continuation may be scheduled.
 */
export function resolvePause(inputs: PauseInputs): PersistentPauseReason | undefined {
  const { planActive, goalArmed, run } = inputs
  if (planActive) return 'plan-mode'
  if (goalArmed) return 'goal'
  if (run === undefined) return undefined
  if (run.ended) return 'run-ended'
  if (!run.armed) return run.disarm ?? 'compacted'
  return undefined
}
