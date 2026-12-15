/**
 * Deployment configuration of persistent continuation mode and its load-time
 * validation.
 *
 * @module @deepseek-ai/dsh-persistent-mode/config
 */

/** Default per-run budget: twenty-four hours. */
export const DEFAULT_BUDGET_SECONDS = 86_400

/** Default deadline renewal interval: twelve hours. */
export const DEFAULT_REFRESH_INTERVAL_SECONDS = 43_200

/** Default bound on one `persistent_wait` call: twelve hours. */
export const DEFAULT_MAX_WAIT_SECONDS = 43_200

/** Deployment-owned persistent-mode configuration. */
export interface PersistentModeConfig {
  /** Policy rendered as the `persistent:policy` prompt section while the mode is active. */
  section: string
  /** Wall-clock budget of one run, in seconds; defaults to {@link DEFAULT_BUDGET_SECONDS}. */
  budgetSeconds?: number
  /**
   * Renew the current deadline to now plus the budget on the first check at
   * least this many seconds after the run started or last renewed; zero keeps
   * the deadline fixed. Defaults to {@link DEFAULT_REFRESH_INTERVAL_SECONDS}
   * and takes effect only when shorter than the budget.
   */
  refreshIntervalSeconds?: number
  /** Automatic continuations allowed in one run; omit for no continuation cap. */
  maxContinuations?: number
  /** Largest accepted `persistent_wait` interval, in seconds; defaults to {@link DEFAULT_MAX_WAIT_SECONDS}. */
  maxWaitSeconds?: number
}

/** Every configuration field materialized. */
export interface ResolvedPersistentModeConfig {
  readonly section: string
  readonly budgetSeconds: number
  readonly refreshIntervalSeconds: number
  readonly maxContinuations?: number
  readonly maxWaitSeconds: number
}

/** Validate one positive safe-integer configuration field. */
function positiveInteger(value: unknown, name: string, fallback: number): number {
  if (value === undefined) return fallback
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new Error(`PersistentModeConfig.${name} must be a positive safe integer`)
  }
  return value
}

/** Validate one non-negative safe-integer configuration field. */
function nonNegativeInteger(value: unknown, name: string, fallback: number): number {
  if (value === undefined) return fallback
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`PersistentModeConfig.${name} must be a non-negative safe integer`)
  }
  return value
}

/**
 * Validate deployment-owned persistent-mode configuration. Missing, blank or
 * non-string policy text, non-positive or non-integer limits, and unknown
 * fields fail at plugin load rather than being ignored.
 *
 * @param config Raw plugin config.
 * @returns A detached validated config.
 */
export function resolveConfig(config: PersistentModeConfig): ResolvedPersistentModeConfig {
  const section = (config as Partial<PersistentModeConfig>).section
  if (typeof section !== 'string') throw new Error('PersistentModeConfig needs a string `section`')
  if (section.trim() === '') throw new Error('PersistentModeConfig needs a non-empty `section`')
  const known = new Set(['section', 'budgetSeconds', 'refreshIntervalSeconds', 'maxContinuations', 'maxWaitSeconds'])
  const unknown = Object.keys(config).filter(key => !known.has(key))
  if (unknown.length > 0) {
    throw new Error(
      `PersistentModeConfig has unknown key(s) ${unknown.join(', ')} — config is { section, budgetSeconds, refreshIntervalSeconds, maxContinuations, maxWaitSeconds }`,
    )
  }
  return {
    section,
    budgetSeconds: positiveInteger(config.budgetSeconds, 'budgetSeconds', DEFAULT_BUDGET_SECONDS),
    refreshIntervalSeconds: nonNegativeInteger(config.refreshIntervalSeconds, 'refreshIntervalSeconds', DEFAULT_REFRESH_INTERVAL_SECONDS),
    ...config.maxContinuations === undefined
      ? {}
      : { maxContinuations: positiveInteger(config.maxContinuations, 'maxContinuations', 1) },
    maxWaitSeconds: positiveInteger(config.maxWaitSeconds, 'maxWaitSeconds', DEFAULT_MAX_WAIT_SECONDS),
  }
}
