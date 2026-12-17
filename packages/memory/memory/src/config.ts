/**
 * Validated deployment configuration for the workspace memory service.
 *
 * @module @deepseek-ai/dsh-memory/config
 */

import { isAbsolute, resolve } from 'node:path'
import z from '@deepseek-ai/schemastery'
import { dshPath, expandHomePath } from '@deepseek-ai/dsh-home-paths'
import { MemoryError } from './error.ts'

/** Default maximum UTF-8 byte length of one memory note file. */
export const DEFAULT_MAX_NOTE_BYTES = 32 * 1024
/** Default character budget for projected `system/` note bodies. */
export const DEFAULT_SYSTEM_BUDGET_CHARS = 8_000
/** Default character budget for projected external note path/description entries. */
export const DEFAULT_EXTERNAL_BUDGET_CHARS = 4_000
/** Default character budget for one coalesced memory update message. */
export const DEFAULT_UPDATE_BUDGET_CHARS = 6_000
/** Default maximum wait for the per-repository cross-process write lock. */
export const DEFAULT_LOCK_TIMEOUT_MS = 10_000
/** Default maximum duration of one git maintenance command. */
export const DEFAULT_GIT_TIMEOUT_MS = 15_000

/** Smallest accepted projection or update budget. */
export const MIN_PROJECTION_BUDGET_CHARS = 128
/** Smallest accepted note byte limit. */
export const MIN_MAX_NOTE_BYTES = 256

/**
 * Deployment configuration for {@link MemoryService}. Omitted fields use the
 * documented defaults; invalid values fail plugin load.
 */
export interface Config {
  /** Root directory holding per-identity memory repositories; defaults to `$DSH_HOME/data/memory`. */
  memoryRoot?: string
  /** Root directory holding runtime write locks beside the repositories; defaults to `$DSH_HOME/state/memory`. */
  runtimeRoot?: string
  /** Maximum UTF-8 byte length accepted for one note file; must be at least 256. */
  maxNoteBytes?: number
  /** Character budget for `system/` note headings and bodies in one baseline projection; must be at least 128. */
  systemBudgetChars?: number
  /** Character budget for external note path/description entries in one baseline projection; must be at least 128. */
  externalBudgetChars?: number
  /** Character budget for change entries in one update projection; must be at least 128. */
  updateBudgetChars?: number
  /** Maximum milliseconds a commit waits for the per-repository write lock; defaults to 10000. */
  lockTimeoutMs?: number
  /** Maximum milliseconds one git command may run before termination; defaults to 15000. */
  gitTimeoutMs?: number
}

/** Schemastery validation for {@link Config}. */
export const Config: z<Config> = z.object({
  memoryRoot: z.string(),
  runtimeRoot: z.string(),
  maxNoteBytes: z.number().step(1).min(MIN_MAX_NOTE_BYTES).max(Number.MAX_SAFE_INTEGER).default(DEFAULT_MAX_NOTE_BYTES),
  systemBudgetChars: z.number().step(1).min(MIN_PROJECTION_BUDGET_CHARS).max(Number.MAX_SAFE_INTEGER)
    .default(DEFAULT_SYSTEM_BUDGET_CHARS),
  externalBudgetChars: z.number().step(1).min(MIN_PROJECTION_BUDGET_CHARS).max(Number.MAX_SAFE_INTEGER)
    .default(DEFAULT_EXTERNAL_BUDGET_CHARS),
  updateBudgetChars: z.number().step(1).min(MIN_PROJECTION_BUDGET_CHARS).max(Number.MAX_SAFE_INTEGER)
    .default(DEFAULT_UPDATE_BUDGET_CHARS),
  lockTimeoutMs: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(DEFAULT_LOCK_TIMEOUT_MS),
  gitTimeoutMs: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(DEFAULT_GIT_TIMEOUT_MS),
})

/** Fully resolved, validated memory service configuration. */
export interface ResolvedConfig {
  /** Absolute root directory holding per-identity memory repositories. */
  readonly memoryRoot: string
  /** Absolute root directory holding per-identity runtime state. */
  readonly runtimeRoot: string
  /** Maximum UTF-8 byte length accepted for one note file. */
  readonly maxNoteBytes: number
  /** Character budget for projected `system/` note content. */
  readonly systemBudgetChars: number
  /** Character budget for projected external note entries. */
  readonly externalBudgetChars: number
  /** Character budget for one update projection. */
  readonly updateBudgetChars: number
  /** Maximum wait in milliseconds for the per-repository write lock. */
  readonly lockTimeoutMs: number
  /** Maximum duration in milliseconds of one git command. */
  readonly gitTimeoutMs: number
}

/**
 * Resolve a configured root directory, validating it is an absolute path
 * after tilde expansion.
 * @param name - configuration field name for diagnostics.
 * @param configured - explicit root or the computed default.
 * @returns the normalized absolute directory.
 */
function resolveRoot(name: string, configured: string): string {
  if (configured.trim() === '') {
    throw new MemoryError(`memory: ${name} must be a non-empty path`, 'MEMORY_INVALID_CONFIG')
  }
  const expanded = expandHomePath(configured)
  if (!isAbsolute(expanded)) {
    throw new MemoryError(`memory: ${name} must be an absolute path`, 'MEMORY_INVALID_CONFIG')
  }
  return resolve(expanded)
}

/**
 * Validate one integer configuration field.
 * @param name - configuration field name for diagnostics.
 * @param value - resolved value.
 * @param minimum - inclusive lower bound.
 * @returns the validated value.
 */
function positiveInteger(name: string, value: number, minimum: number): number {
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new MemoryError(`memory: ${name} must be an integer >= ${minimum}`, 'MEMORY_INVALID_CONFIG')
  }
  return value
}

/**
 * Resolve and validate a possibly partial configuration outside Loader
 * normalization.
 * @param config - plugin configuration.
 * @returns every field materialized and validated.
 * @throws {@link MemoryError} `MEMORY_INVALID_CONFIG` for invalid values.
 */
export function resolveConfig(config: Config = {}): ResolvedConfig {
  return {
    memoryRoot: resolveRoot('memoryRoot', config.memoryRoot ?? dshPath('data', 'memory')),
    runtimeRoot: resolveRoot('runtimeRoot', config.runtimeRoot ?? dshPath('state', 'memory')),
    maxNoteBytes: positiveInteger('maxNoteBytes', config.maxNoteBytes ?? DEFAULT_MAX_NOTE_BYTES, MIN_MAX_NOTE_BYTES),
    systemBudgetChars: positiveInteger(
      'systemBudgetChars',
      config.systemBudgetChars ?? DEFAULT_SYSTEM_BUDGET_CHARS,
      MIN_PROJECTION_BUDGET_CHARS,
    ),
    externalBudgetChars: positiveInteger(
      'externalBudgetChars',
      config.externalBudgetChars ?? DEFAULT_EXTERNAL_BUDGET_CHARS,
      MIN_PROJECTION_BUDGET_CHARS,
    ),
    updateBudgetChars: positiveInteger(
      'updateBudgetChars',
      config.updateBudgetChars ?? DEFAULT_UPDATE_BUDGET_CHARS,
      MIN_PROJECTION_BUDGET_CHARS,
    ),
    lockTimeoutMs: positiveInteger('lockTimeoutMs', config.lockTimeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS, 1),
    gitTimeoutMs: positiveInteger('gitTimeoutMs', config.gitTimeoutMs ?? DEFAULT_GIT_TIMEOUT_MS, 1),
  }
}
