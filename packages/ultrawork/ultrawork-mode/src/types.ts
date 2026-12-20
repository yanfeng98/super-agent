/**
 * Pure types of the ultrawork domain: the one home of the `ultrawork`
 * projection-key declaration, free of this package's host-side imports.
 *
 * @module @deepseek-ai/dsh-ultrawork-mode/types
 */

/**
 * The ultrawork projection's wire value. `active` is the logged mode in force
 * (the last `ultrawork/mode`, inactive before the first); `pending` is true
 * while a logged `/ultrawork` selection targets a state other than `active`,
 * has not failed through its paired `command/done`, and no later
 * `ultrawork/mode` event has recorded that state. Capability absence
 * (ultrawork-mode not composed) is the key's absence, never a value.
 */
export interface UltraworkProjection {
  active: boolean
  pending: boolean
}

/** Host state used to derive {@link UltraworkProjection}. */
export interface UltraworkUnitState {
  /** Logged ultrawork mode. */
  active: boolean
  /** The selection's target mode; null when no selection is outstanding. */
  wanted: boolean | null
  /** The latest ultrawork command awaiting its paired settlement. */
  running: { commandId: string; wanted: boolean } | null
  /** Whether a logged `ultrawork/mode` has ever activated ultrawork mode in this Session. */
  entered: boolean
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /** Ultrawork work mode folded from the command lifecycle and `ultrawork/mode` events. */
    ultrawork: UltraworkProjection
  }
}
