/** Typed persistent-mode failures. @module */

import { HarnessError } from '@deepseek-ai/dsh-error'

/**
 * Every machine-routable persistent-mode failure:
 * - `PERSISTENT_NOT_ACTIVE`: persistent mode is off, so no run can be active.
 * - `PERSISTENT_RUN_INACTIVE`: the mode is on but the current run has ended.
 * - `PERSISTENT_STATE_UNAVAILABLE`: the projection reader is not registered
 *   yet; await plugin activation before running an agent.
 */
export type PersistentModeErrorCode =
  | 'PERSISTENT_NOT_ACTIVE'
  | 'PERSISTENT_RUN_INACTIVE'
  | 'PERSISTENT_STATE_UNAVAILABLE'

/** Typed persistent-mode failure; `code` is one {@link PersistentModeErrorCode}. */
export class PersistentModeError extends HarnessError {
  override readonly code: PersistentModeErrorCode

  /**
   * @param message - reason and next step for the caller.
   * @param code - failure class.
   * @param options - standard `cause` chaining.
   */
  constructor(message: string, code: PersistentModeErrorCode, options?: ErrorOptions) {
    super(message, code, options)
    this.name = 'PersistentModeError'
    this.code = code
  }
}
