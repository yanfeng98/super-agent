/** Typed ultrawork-mode failures. @module */

import { HarnessError } from '@deepseek-ai/dsh-error'

/**
 * Every machine-routable ultrawork-mode failure:
 * - `ULTRAWORK_STATE_UNAVAILABLE`: the ultrawork projection reader is not registered yet; await plugin activation before running an agent.
 * - `ULTRAWORK_NOT_ACTIVE`: the caller's committed state is not ultrawork mode; the operation requires an active mode.
 */
export type UltraworkModeErrorCode =
  | 'ULTRAWORK_STATE_UNAVAILABLE'
  | 'ULTRAWORK_NOT_ACTIVE'

/** Typed ultrawork-mode failure; `code` is one {@link UltraworkModeErrorCode}. */
export class UltraworkModeError extends HarnessError {
  override readonly code: UltraworkModeErrorCode

  /**
   * @param message - reason and next step for the caller.
   * @param code - failure class.
   * @param options - standard `cause` chaining.
   */
  constructor(message: string, code: UltraworkModeErrorCode, options?: ErrorOptions) {
    super(message, code, options)
    this.name = 'UltraworkModeError'
    this.code = code
  }
}
