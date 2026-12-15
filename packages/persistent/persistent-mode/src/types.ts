/**
 * Pure types of the persistent-mode domain: the ONE home of the `persistent`
 * projection-key declaration and the run vocabulary the `/persistent` status
 * and the client chip carry, free of this package's host-side value imports.
 *
 * @module @deepseek-ai/dsh-persistent-mode/types
 */

/** The persistent projection's wire value. */
export interface PersistentProjection {
  /**
   * The logged mode in force (the last `persistent/mode`, inactive before the
   * first). Capability absence is the key's absence, never a value.
   */
  active: boolean
  /**
   * True while a logged `/persistent` selection targets a state other than
   * `active`, has not failed through its paired `command/done`, and no later
   * `persistent/mode` event has recorded that state.
   */
  pending: boolean
}

/** Host state used to derive {@link PersistentProjection}. */
export interface PersistentUnitState {
  /** Logged persistent mode. */
  active: boolean
  /** The selection's target mode; null when no selection is outstanding. */
  wanted: boolean | null
  /** The latest persistent command awaiting its paired settlement. */
  running: { commandId: string; wanted: boolean } | null
  /** Whether a logged `persistent/mode` has ever activated persistent mode in this Session. */
  entered: boolean
}

/** Why the process-local run stopped scheduling automatic continuation. */
export type PersistentRunEndReason =
  | 'done'
  | 'deadline'
  | 'continuation-limit'
  | 'mode-off'
  | 'turn-cancelled'
  | 'max-tokens'
  | 'agent-error'
  | 'disposed'

/** Why automatic continuation is currently paused while the mode stays on. */
export type PersistentPauseReason =
  | 'plan-mode'
  | 'goal'
  | 'run-ended'
  | 'mode-switch'

/** One process-local persistent run. Never durable, never shared across processes. */
export interface PersistentRunView {
  /** Epoch milliseconds of the run's current anchor (admission or commit). */
  readonly startedAt: number
  /** Absolute epoch-millisecond deadline. */
  readonly deadline: number
  /** The configured budget this run was anchored with, in whole seconds. */
  readonly budgetSeconds: number
  /** Configured deadline renewal interval in seconds; zero keeps the deadline fixed. */
  readonly refreshIntervalSeconds: number
  /** Automatic continuations admitted in this run. */
  readonly continuations: number
  /** The configured automatic-continuation cap, absent when the run has no cap. */
  readonly maxContinuations?: number
  /** Whether the next idle continuation may be scheduled. */
  readonly armed: boolean
  /** Present once the run stopped; a later human request starts a fresh one. */
  readonly ended?: { readonly reason: PersistentRunEndReason; readonly at: number }
}

/** One observable summary of the mode, its run and any pause, for the command and tests. */
export interface PersistentStatusView {
  /** Logged mode. */
  readonly active: boolean
  /** A requested switch is waiting for the next accepted in-step. */
  readonly pending: boolean
  /** The current run, including an ended run's final counters. */
  readonly run?: PersistentRunView
  /** Why automatic continuation is paused while the mode is active. */
  readonly pause?: PersistentPauseReason
  /** The configured automatic-continuation cap, for a run that has not started yet. */
  readonly maxContinuations?: number
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /** Persistent-mode state folded from the persistent command lifecycle and `persistent/mode` events. */
    persistent: PersistentProjection
  }
}
