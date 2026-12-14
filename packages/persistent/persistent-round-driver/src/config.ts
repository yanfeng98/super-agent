/**
 * Deployment configuration of the automatic persistent-continuation driver and
 * its load-time validation.
 *
 * @module @deepseek-ai/dsh-persistent-round-driver/config
 */

/** Default re-check delay before one automatic continuation is submitted. */
export const DEFAULT_RECHECK_DELAY_MS = 2_000

/**
 * Deployment-owned driver configuration.
 *
 * Every eligibility condition is re-checked after this delay, so a person's
 * message, plan mode, an armed goal or a run change that lands while the
 * driver waits still supersedes the pending continuation.
 */
export interface Config {
  /** Delay between becoming eligible and submitting the continuation, in milliseconds; defaults to 2000. */
  recheckDelayMs?: number
}

/** Every configuration field materialized. */
export interface ResolvedConfig {
  readonly recheckDelayMs: number
}

/**
 * Validate deployment-owned driver configuration. A non-positive or
 * non-integer delay and any unknown field fail at plugin load rather than
 * being ignored.
 *
 * @param config - raw plugin config.
 * @returns a detached validated config.
 */
export function resolveConfig(config: Config): ResolvedConfig {
  const known = new Set(['recheckDelayMs'])
  const unknown = Object.keys(config).filter(key => !known.has(key))
  if (unknown.length > 0) {
    throw new Error(
      `PersistentRoundDriverConfig has unknown key(s) ${unknown.join(', ')} — config is { recheckDelayMs }`,
    )
  }
  const delay = config.recheckDelayMs ?? DEFAULT_RECHECK_DELAY_MS
  if (!Number.isSafeInteger(delay) || delay < 1) {
    throw new Error('PersistentRoundDriverConfig.recheckDelayMs must be a positive safe integer')
  }
  return { recheckDelayMs: delay }
}
