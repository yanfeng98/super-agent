/**
 * Deployment configuration of persistent continuation mode and its load-time
 * validation.
 *
 * @module @deepseek-ai/dsh-persistent-mode/config
 */

/** Default per-run budget: twelve hours. */
export const DEFAULT_BUDGET_SECONDS = 43_200

/** Default automatic-continuation cap per run. */
export const DEFAULT_MAX_CONTINUATIONS = 64

/** Default bound on one `persistent_wait` call: five minutes. */
export const DEFAULT_MAX_WAIT_SECONDS = 300

/** Deployment-owned persistent-mode configuration. */
export interface PersistentModeConfig {
  /** Policy rendered as the `persistent:policy` prompt section while the mode is active. */
  section: string
  /** Wall-clock budget of one run, in seconds; defaults to {@link DEFAULT_BUDGET_SECONDS}. */
  budgetSeconds?: number
  /** Automatic continuations allowed in one run; defaults to {@link DEFAULT_MAX_CONTINUATIONS}. */
  maxContinuations?: number
  /** Largest accepted `persistent_wait` interval, in seconds; defaults to {@link DEFAULT_MAX_WAIT_SECONDS}. */
  maxWaitSeconds?: number
}

/** Every configuration field materialized. */
export interface ResolvedPersistentModeConfig {
  readonly section: string
  readonly budgetSeconds: number
  readonly maxContinuations: number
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
  const known = new Set(['section', 'budgetSeconds', 'maxContinuations', 'maxWaitSeconds'])
  const unknown = Object.keys(config).filter(key => !known.has(key))
  if (unknown.length > 0) {
    throw new Error(
      `PersistentModeConfig has unknown key(s) ${unknown.join(', ')} — config is { section, budgetSeconds, maxContinuations, maxWaitSeconds }`,
    )
  }
  return {
    section,
    budgetSeconds: positiveInteger(config.budgetSeconds, 'budgetSeconds', DEFAULT_BUDGET_SECONDS),
    maxContinuations: positiveInteger(config.maxContinuations, 'maxContinuations', DEFAULT_MAX_CONTINUATIONS),
    maxWaitSeconds: positiveInteger(config.maxWaitSeconds, 'maxWaitSeconds', DEFAULT_MAX_WAIT_SECONDS),
  }
}
