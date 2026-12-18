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
/** Default accepted top-level user turns without a session memory commit before a write nudge. */
export const DEFAULT_WRITE_NUDGE_TURNS = 10
/** Default completed assistant steps between automatic reflection runs. */
export const DEFAULT_REFLECTION_STEPS = 25
/** Default idle time after a top-level session settles before an automatic dream consolidation. */
export const DEFAULT_DREAM_IDLE_MS = 30 * 60 * 1000
/** Default minimum interval between automatic dream consolidation runs for one workspace. */
export const DEFAULT_DREAM_MIN_INTERVAL_MS = 24 * 60 * 60 * 1000
/** Default character budget for one reflection session snapshot. */
export const DEFAULT_REFLECTION_SNAPSHOT_CHARS = 24_000
/** Default maximum model/tool loop iterations in one reflection worker run. */
export const DEFAULT_REFLECTION_MAX_STEPS = 8
/** Default maximum draft tool calls in one reflection worker run. */
export const DEFAULT_REFLECTION_MAX_TOOL_CALLS = 32
/** Default end-to-end deadline for one reflection worker run. */
export const DEFAULT_REFLECTION_TIMEOUT_MS = 120_000
/** Default settled top-level turns accumulated before facts extraction runs. */
export const DEFAULT_FACTS_DEBOUNCE_TURNS = 4
/** Default character budget for accumulated facts extraction turn deltas. */
export const DEFAULT_FACTS_SNAPSHOT_CHARS = 24_000
/** Default maximum model/tool loop iterations in one facts extraction worker run. */
export const DEFAULT_FACTS_MAX_STEPS = 8
/** Default maximum draft tool calls in one facts extraction worker run. */
export const DEFAULT_FACTS_MAX_TOOL_CALLS = 32
/** Default end-to-end deadline for one facts extraction worker run. */
export const DEFAULT_FACTS_TIMEOUT_MS = 120_000
/** Default per-request output-token cap for memory worker model calls. */
export const DEFAULT_WORKER_MAX_TOKENS = 2_048
/** Default first retry delay after a failed automatic memory job. */
export const DEFAULT_BACKOFF_BASE_MS = 1_000
/** Default maximum retry delay after a failed automatic memory job. */
export const DEFAULT_BACKOFF_MAX_MS = 300_000
/** Default failed attempts before an automatic memory job parks for manual retry. */
export const DEFAULT_MAX_ATTEMPTS = 5
/** Default maximum queued automatic jobs per top-level session and job kind (one coalesced waiting slot). */
export const DEFAULT_MAX_QUEUED_PER_SESSION = 1
/** Default maximum queued automatic memory jobs per workspace identity. */
export const DEFAULT_MAX_QUEUED_TOTAL = 16
/** Default maximum concurrently running memory workers per workspace identity. */
export const DEFAULT_MAX_ACTIVE_WRITERS = 1
/** Default maximum lexical recall candidates offered in one wake. */
export const DEFAULT_RECALL_MAX_CANDIDATES = 2
/** Largest accepted maximum recall candidates per wake. */
export const MAX_RECALL_CANDIDATES = 5
/** Default delivered recall wakes allowed per session inside one cooldown window. */
export const DEFAULT_RECALL_WAKES_PER_WINDOW = 2
/** Default recall delivery cooldown window in milliseconds. */
export const DEFAULT_RECALL_COOLDOWN_MS = 600_000
/** Default machine-wide concurrent recall wake leases per workspace identity. */
export const DEFAULT_RECALL_WAKE_CONCURRENCY = 2
/** Default maximum wait in milliseconds for a recall wake lease. */
export const DEFAULT_RECALL_SLOT_WAIT_MS = 15_000
/** Default end-to-end deadline in milliseconds for one recall wake. */
export const DEFAULT_RECALL_WAKE_DEADLINE_MS = 90_000
/** Default hard cap in milliseconds measured from recall wake admission. */
export const DEFAULT_RECALL_WAKE_HARD_CAP_MS = 300_000
/** Default read-only tool-call budget for one recall wake. */
export const DEFAULT_RECALL_MAX_TOOL_CALLS = 8
/** Default estimated token context budget for one recall sidecar. */
export const DEFAULT_RECALL_CONTEXT_BUDGET_TOKENS = 48_000
/** Default fraction of the recall sidecar budget that triggers a reseed. */
export const DEFAULT_RECALL_RESEED_FRACTION = 0.6
/** Default per-event character cap for captured user prompts. */
export const DEFAULT_RECALL_USER_PROMPT_CHARS = 4_000
/** Default per-event character cap for captured assistant text. */
export const DEFAULT_RECALL_ASSISTANT_TEXT_CHARS = 1_500
/** Default per-event character cap for captured tool arguments. */
export const DEFAULT_RECALL_TOOL_ARGS_CHARS = 400
/** Default per-event character cap for captured tool results. */
export const DEFAULT_RECALL_TOOL_RESULT_CHARS = 600
/** Default retained recent recall events before older events fold into the summary. */
export const DEFAULT_RECALL_RETAINED_EVENTS = 20
/** Default character bound for the folded recall event summary. */
export const DEFAULT_RECALL_SUMMARY_CHARS = 1_024
/** Default recall wake retry backoff base in milliseconds. */
export const DEFAULT_RECALL_BACKOFF_BASE_MS = 1_000
/** Default recall wake retry backoff maximum in milliseconds. */
export const DEFAULT_RECALL_BACKOFF_MAX_MS = 300_000
/** Default maximum user-text terms in one recall lexical query. */
export const DEFAULT_RECALL_MAX_USER_TERMS = 4
/** Default maximum tool-argument terms in one recall lexical query. */
export const DEFAULT_RECALL_MAX_TOOL_TERMS = 2

/** Largest accepted millisecond timer delay that Node timers represent without clamping. */
export const MAX_TIMER_MS = 2_147_483_647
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
  /** Dedicated model selection for background memory work; omitted inherits the triggering session model. */
  memoryModel?: MemoryModelConfig
  /** Accepted top-level user turns without a session memory commit before the write nudge; defaults to 10. */
  writeNudgeTurns?: number
  /** Completed assistant steps since the last reflection trigger before automatic reflection; defaults to 25. */
  reflectionSteps?: number
  /** Idle milliseconds after a top-level session settles before automatic dream consolidation; defaults to 1800000. */
  dreamIdleMs?: number
  /** Minimum milliseconds between automatic dream consolidation runs per workspace; defaults to 86400000. */
  dreamMinIntervalMs?: number
  /** Character budget for one bounded reflection session snapshot; defaults to 24000. */
  reflectionSnapshotChars?: number
  /** Maximum model/tool loop steps in one reflection worker run; defaults to 8. */
  reflectionMaxSteps?: number
  /** Maximum draft tool calls in one reflection worker run; defaults to 32. */
  reflectionMaxToolCalls?: number
  /** End-to-end deadline in milliseconds for one reflection worker run; defaults to 120000. */
  reflectionTimeoutMs?: number
  /**
   * Settled top-level turns accumulated before facts extraction; defaults to 4.
   * The pending window keeps at most this many most recent turns within the snapshot budget.
   */
  factsDebounceTurns?: number
  /** Character budget for accumulated facts extraction turn deltas; defaults to 24000. */
  factsSnapshotChars?: number
  /** Maximum model/tool loop steps in one facts extraction worker run; defaults to 8. */
  factsMaxSteps?: number
  /** Maximum draft tool calls in one facts extraction worker run; defaults to 32. */
  factsMaxToolCalls?: number
  /** End-to-end deadline in milliseconds for one facts extraction worker run; defaults to 120000. */
  factsTimeoutMs?: number
  /** Per-request output-token cap for memory worker model calls; defaults to 2048. */
  workerMaxTokens?: number
  /** First retry delay in milliseconds after a failed automatic memory job; defaults to 1000. */
  backoffBaseMs?: number
  /** Maximum retry delay in milliseconds after a failed automatic memory job; defaults to 300000. */
  backoffMaxMs?: number
  /** Failed attempts before an automatic memory job parks for manual retry; defaults to 5. */
  maxAttempts?: number
  /** Maximum queued automatic memory jobs per top-level session and job kind; defaults to 1 (one coalesced waiting slot). */
  maxQueuedPerSession?: number
  /** Maximum queued automatic memory jobs per workspace identity; defaults to 16. */
  maxQueuedTotal?: number
  /** Maximum concurrently running memory workers per workspace identity; defaults to 1. */
  maxActiveWriters?: number
  /** Maximum recall candidates offered per wake (0 disables recall wakes); defaults to 2. */
  recallMaxCandidates?: number
  /** Delivered recall wakes allowed per session inside one cooldown window; defaults to 2. */
  recallWakesPerWindow?: number
  /** Recall delivery cooldown window in milliseconds; defaults to 600000. */
  recallCooldownMs?: number
  /** Machine-wide concurrent recall wake leases per workspace identity; defaults to 2. */
  recallWakeConcurrency?: number
  /** Maximum milliseconds to wait for a recall wake lease; defaults to 15000. */
  recallSlotWaitMs?: number
  /** End-to-end deadline in milliseconds for one recall wake; defaults to 90000. */
  recallWakeDeadlineMs?: number
  /** Hard cap in milliseconds measured from recall wake admission; defaults to 300000. */
  recallWakeHardCapMs?: number
  /** Read-only tool-call budget for one recall wake; defaults to 8. */
  recallMaxToolCalls?: number
  /** Estimated token context budget for one recall sidecar; defaults to 48000. */
  recallContextBudgetTokens?: number
  /** Fraction of the sidecar budget that triggers a reseed; defaults to 0.6. */
  recallReseedFraction?: number
  /** Per-event character cap for captured user prompts; defaults to 4000. */
  recallUserPromptChars?: number
  /** Per-event character cap for captured assistant text; defaults to 1500. */
  recallAssistantTextChars?: number
  /** Per-event character cap for captured tool arguments; defaults to 400. */
  recallToolArgsChars?: number
  /** Per-event character cap for captured tool results; defaults to 600. */
  recallToolResultChars?: number
  /** Retained recent recall events before older events fold into the summary; defaults to 20. */
  recallRetainedEvents?: number
  /** Character bound for the folded recall event summary; defaults to 1024. */
  recallSummaryChars?: number
  /** Recall wake retry backoff base in milliseconds; defaults to 1000. */
  recallBackoffBaseMs?: number
  /** Recall wake retry backoff maximum in milliseconds; defaults to 300000. */
  recallBackoffMaxMs?: number
  /** Maximum user-text terms in one recall lexical query; defaults to 4. */
  recallMaxUserTerms?: number
  /** Maximum tool-argument terms in one recall lexical query; defaults to 2. */
  recallMaxToolTerms?: number
}

/** Configured dedicated memory model selection; provider and model must be supplied together. */
export interface MemoryModelConfig {
  /** Registered provider route for background memory work. */
  readonly provider?: string
  /** Provider-owned model id for background memory work. */
  readonly model?: string
  /** Adapter-owned reasoning effort; omitted uses adapter defaults. */
  readonly reasoningEffort?: string
}

/** Validated dedicated memory model selection. */
export interface ResolvedMemoryModelConfig {
  /** Registered provider route for background memory work. */
  readonly provider: string
  /** Provider-owned model id for background memory work. */
  readonly model: string
  /** Optional adapter-owned reasoning effort. */
  readonly reasoningEffort?: string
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
  lockTimeoutMs: z.number().step(1).min(1).max(MAX_TIMER_MS).default(DEFAULT_LOCK_TIMEOUT_MS),
  gitTimeoutMs: z.number().step(1).min(1).max(MAX_TIMER_MS).default(DEFAULT_GIT_TIMEOUT_MS),
  memoryModel: z.object({
    provider: z.string(),
    model: z.string(),
    reasoningEffort: z.string(),
  }),
  writeNudgeTurns: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(DEFAULT_WRITE_NUDGE_TURNS),
  reflectionSteps: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(DEFAULT_REFLECTION_STEPS),
  dreamIdleMs: z.number().step(1).min(1).max(MAX_TIMER_MS).default(DEFAULT_DREAM_IDLE_MS),
  dreamMinIntervalMs: z.number().step(1).min(1).max(MAX_TIMER_MS).default(DEFAULT_DREAM_MIN_INTERVAL_MS),
  reflectionSnapshotChars: z.number().step(1).min(MIN_PROJECTION_BUDGET_CHARS).max(Number.MAX_SAFE_INTEGER)
    .default(DEFAULT_REFLECTION_SNAPSHOT_CHARS),
  reflectionMaxSteps: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(DEFAULT_REFLECTION_MAX_STEPS),
  reflectionMaxToolCalls: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER)
    .default(DEFAULT_REFLECTION_MAX_TOOL_CALLS),
  reflectionTimeoutMs: z.number().step(1).min(1).max(MAX_TIMER_MS).default(DEFAULT_REFLECTION_TIMEOUT_MS),
  factsDebounceTurns: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(DEFAULT_FACTS_DEBOUNCE_TURNS),
  factsSnapshotChars: z.number().step(1).min(MIN_PROJECTION_BUDGET_CHARS).max(Number.MAX_SAFE_INTEGER)
    .default(DEFAULT_FACTS_SNAPSHOT_CHARS),
  factsMaxSteps: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(DEFAULT_FACTS_MAX_STEPS),
  factsMaxToolCalls: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(DEFAULT_FACTS_MAX_TOOL_CALLS),
  factsTimeoutMs: z.number().step(1).min(1).max(MAX_TIMER_MS).default(DEFAULT_FACTS_TIMEOUT_MS),
  workerMaxTokens: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(DEFAULT_WORKER_MAX_TOKENS),
  backoffBaseMs: z.number().step(1).min(1).max(MAX_TIMER_MS).default(DEFAULT_BACKOFF_BASE_MS),
  backoffMaxMs: z.number().step(1).min(1).max(MAX_TIMER_MS).default(DEFAULT_BACKOFF_MAX_MS),
  maxAttempts: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(DEFAULT_MAX_ATTEMPTS),
  maxQueuedPerSession: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(DEFAULT_MAX_QUEUED_PER_SESSION),
  maxQueuedTotal: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(DEFAULT_MAX_QUEUED_TOTAL),
  maxActiveWriters: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(DEFAULT_MAX_ACTIVE_WRITERS),
  recallMaxCandidates: z.number().step(1).min(0).max(MAX_RECALL_CANDIDATES)
    .default(DEFAULT_RECALL_MAX_CANDIDATES),
  recallWakesPerWindow: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER)
    .default(DEFAULT_RECALL_WAKES_PER_WINDOW),
  recallCooldownMs: z.number().step(1).min(1).max(MAX_TIMER_MS).default(DEFAULT_RECALL_COOLDOWN_MS),
  recallWakeConcurrency: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER)
    .default(DEFAULT_RECALL_WAKE_CONCURRENCY),
  recallSlotWaitMs: z.number().step(1).min(1).max(MAX_TIMER_MS).default(DEFAULT_RECALL_SLOT_WAIT_MS),
  recallWakeDeadlineMs: z.number().step(1).min(1).max(MAX_TIMER_MS).default(DEFAULT_RECALL_WAKE_DEADLINE_MS),
  recallWakeHardCapMs: z.number().step(1).min(1).max(MAX_TIMER_MS).default(DEFAULT_RECALL_WAKE_HARD_CAP_MS),
  recallMaxToolCalls: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER)
    .default(DEFAULT_RECALL_MAX_TOOL_CALLS),
  recallContextBudgetTokens: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER)
    .default(DEFAULT_RECALL_CONTEXT_BUDGET_TOKENS),
  recallReseedFraction: z.number().min(0.05).max(1).default(DEFAULT_RECALL_RESEED_FRACTION),
  recallUserPromptChars: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER)
    .default(DEFAULT_RECALL_USER_PROMPT_CHARS),
  recallAssistantTextChars: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER)
    .default(DEFAULT_RECALL_ASSISTANT_TEXT_CHARS),
  recallToolArgsChars: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER)
    .default(DEFAULT_RECALL_TOOL_ARGS_CHARS),
  recallToolResultChars: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER)
    .default(DEFAULT_RECALL_TOOL_RESULT_CHARS),
  recallRetainedEvents: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER)
    .default(DEFAULT_RECALL_RETAINED_EVENTS),
  recallSummaryChars: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(DEFAULT_RECALL_SUMMARY_CHARS),
  recallBackoffBaseMs: z.number().step(1).min(1).max(MAX_TIMER_MS)
    .default(DEFAULT_RECALL_BACKOFF_BASE_MS),
  recallBackoffMaxMs: z.number().step(1).min(1).max(MAX_TIMER_MS)
    .default(DEFAULT_RECALL_BACKOFF_MAX_MS),
  recallMaxUserTerms: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER)
    .default(DEFAULT_RECALL_MAX_USER_TERMS),
  recallMaxToolTerms: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER)
    .default(DEFAULT_RECALL_MAX_TOOL_TERMS),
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
  /** Validated dedicated memory model, or undefined when background work inherits the session model. */
  readonly memoryModel?: ResolvedMemoryModelConfig
  /** Accepted top-level user turns before a write nudge. */
  readonly writeNudgeTurns: number
  /** Completed assistant steps between automatic reflection triggers. */
  readonly reflectionSteps: number
  /** Idle milliseconds after a top-level session settles before automatic dream consolidation. */
  readonly dreamIdleMs: number
  /** Minimum milliseconds between automatic dream consolidation runs per workspace. */
  readonly dreamMinIntervalMs: number
  /** Character budget for one reflection session snapshot. */
  readonly reflectionSnapshotChars: number
  /** Maximum model/tool loop steps in one reflection worker run. */
  readonly reflectionMaxSteps: number
  /** Maximum draft tool calls in one reflection worker run. */
  readonly reflectionMaxToolCalls: number
  /** End-to-end deadline in milliseconds for one reflection worker run. */
  readonly reflectionTimeoutMs: number
  /** Settled top-level turns accumulated before facts extraction. */
  readonly factsDebounceTurns: number
  /** Character budget for accumulated facts extraction turn deltas. */
  readonly factsSnapshotChars: number
  /** Maximum model/tool loop steps in one facts extraction worker run. */
  readonly factsMaxSteps: number
  /** Maximum draft tool calls in one facts extraction worker run. */
  readonly factsMaxToolCalls: number
  /** End-to-end deadline in milliseconds for one facts extraction worker run. */
  readonly factsTimeoutMs: number
  /** Per-request output-token cap for memory worker model calls. */
  readonly workerMaxTokens: number
  /** First retry delay in milliseconds after a failed automatic memory job. */
  readonly backoffBaseMs: number
  /** Maximum retry delay in milliseconds after a failed automatic memory job. */
  readonly backoffMaxMs: number
  /** Failed attempts before an automatic memory job parks. */
  readonly maxAttempts: number
  /** Maximum queued automatic memory jobs per top-level session. */
  readonly maxQueuedPerSession: number
  /** Maximum queued automatic memory jobs per workspace identity. */
  readonly maxQueuedTotal: number
  /** Maximum concurrently running memory workers per workspace identity. */
  readonly maxActiveWriters: number
  /** Maximum recall candidates offered per wake; 0 disables recall wakes. */
  readonly recallMaxCandidates: number
  /** Delivered recall wakes allowed per session inside one cooldown window. */
  readonly recallWakesPerWindow: number
  /** Recall delivery cooldown window in milliseconds. */
  readonly recallCooldownMs: number
  /** Machine-wide concurrent recall wake leases per workspace identity. */
  readonly recallWakeConcurrency: number
  /** Maximum wait in milliseconds for a recall wake lease. */
  readonly recallSlotWaitMs: number
  /** End-to-end deadline in milliseconds for one recall wake. */
  readonly recallWakeDeadlineMs: number
  /** Hard cap in milliseconds measured from recall wake admission. */
  readonly recallWakeHardCapMs: number
  /** Read-only tool-call budget for one recall wake. */
  readonly recallMaxToolCalls: number
  /** Estimated token context budget for one recall sidecar. */
  readonly recallContextBudgetTokens: number
  /** Fraction of the sidecar budget that triggers a reseed. */
  readonly recallReseedFraction: number
  /** Per-event character cap for captured user prompts. */
  readonly recallUserPromptChars: number
  /** Per-event character cap for captured assistant text. */
  readonly recallAssistantTextChars: number
  /** Per-event character cap for captured tool arguments. */
  readonly recallToolArgsChars: number
  /** Per-event character cap for captured tool results. */
  readonly recallToolResultChars: number
  /** Retained recent recall events before older events fold into the summary. */
  readonly recallRetainedEvents: number
  /** Character bound for the folded recall event summary. */
  readonly recallSummaryChars: number
  /** Recall wake retry backoff base in milliseconds. */
  readonly recallBackoffBaseMs: number
  /** Recall wake retry backoff maximum in milliseconds. */
  readonly recallBackoffMaxMs: number
  /** Maximum user-text terms in one recall lexical query. */
  readonly recallMaxUserTerms: number
  /** Maximum tool-argument terms in one recall lexical query. */
  readonly recallMaxToolTerms: number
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

function boundedInteger(name: string, value: number, minimum: number, maximum: number): number {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new MemoryError(
      `memory: ${name} must be an integer between ${minimum} and ${maximum}`,
      'MEMORY_INVALID_CONFIG',
    )
  }
  return value
}

function unitFraction(name: string, value: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 1) {
    throw new MemoryError(`memory: ${name} must be a number greater than 0 and at most 1`, 'MEMORY_INVALID_CONFIG')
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
  const memoryModel = resolveMemoryModel(config.memoryModel)
  const backoffBaseMs = boundedInteger('backoffBaseMs', config.backoffBaseMs ?? DEFAULT_BACKOFF_BASE_MS, 1, MAX_TIMER_MS)
  const backoffMaxMs = boundedInteger('backoffMaxMs', config.backoffMaxMs ?? DEFAULT_BACKOFF_MAX_MS, 1, MAX_TIMER_MS)
  if (backoffMaxMs < backoffBaseMs) {
    throw new MemoryError('memory: backoffMaxMs must be greater than or equal to backoffBaseMs', 'MEMORY_INVALID_CONFIG')
  }
  const recallBackoffBaseMs = boundedInteger(
    'recallBackoffBaseMs',
    config.recallBackoffBaseMs ?? DEFAULT_RECALL_BACKOFF_BASE_MS,
    1,
    MAX_TIMER_MS,
  )
  const recallBackoffMaxMs = boundedInteger(
    'recallBackoffMaxMs',
    config.recallBackoffMaxMs ?? DEFAULT_RECALL_BACKOFF_MAX_MS,
    1,
    MAX_TIMER_MS,
  )
  if (recallBackoffMaxMs < recallBackoffBaseMs) {
    throw new MemoryError(
      'memory: recallBackoffMaxMs must be greater than or equal to recallBackoffBaseMs',
      'MEMORY_INVALID_CONFIG',
    )
  }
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
    lockTimeoutMs: boundedInteger('lockTimeoutMs', config.lockTimeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS, 1, MAX_TIMER_MS),
    gitTimeoutMs: boundedInteger('gitTimeoutMs', config.gitTimeoutMs ?? DEFAULT_GIT_TIMEOUT_MS, 1, MAX_TIMER_MS),
    ...memoryModel === undefined ? {} : { memoryModel },
    writeNudgeTurns: positiveInteger('writeNudgeTurns', config.writeNudgeTurns ?? DEFAULT_WRITE_NUDGE_TURNS, 1),
    reflectionSteps: positiveInteger('reflectionSteps', config.reflectionSteps ?? DEFAULT_REFLECTION_STEPS, 1),
    dreamIdleMs: boundedInteger('dreamIdleMs', config.dreamIdleMs ?? DEFAULT_DREAM_IDLE_MS, 1, MAX_TIMER_MS),
    dreamMinIntervalMs: boundedInteger(
      'dreamMinIntervalMs',
      config.dreamMinIntervalMs ?? DEFAULT_DREAM_MIN_INTERVAL_MS,
      1,
      MAX_TIMER_MS,
    ),
    reflectionSnapshotChars: positiveInteger(
      'reflectionSnapshotChars',
      config.reflectionSnapshotChars ?? DEFAULT_REFLECTION_SNAPSHOT_CHARS,
      MIN_PROJECTION_BUDGET_CHARS,
    ),
    reflectionMaxSteps: positiveInteger('reflectionMaxSteps', config.reflectionMaxSteps ?? DEFAULT_REFLECTION_MAX_STEPS, 1),
    reflectionMaxToolCalls: positiveInteger(
      'reflectionMaxToolCalls',
      config.reflectionMaxToolCalls ?? DEFAULT_REFLECTION_MAX_TOOL_CALLS,
      1,
    ),
    reflectionTimeoutMs: boundedInteger(
      'reflectionTimeoutMs',
      config.reflectionTimeoutMs ?? DEFAULT_REFLECTION_TIMEOUT_MS,
      1,
      MAX_TIMER_MS,
    ),
    factsDebounceTurns: positiveInteger(
      'factsDebounceTurns',
      config.factsDebounceTurns ?? DEFAULT_FACTS_DEBOUNCE_TURNS,
      1,
    ),
    factsSnapshotChars: positiveInteger(
      'factsSnapshotChars',
      config.factsSnapshotChars ?? DEFAULT_FACTS_SNAPSHOT_CHARS,
      MIN_PROJECTION_BUDGET_CHARS,
    ),
    factsMaxSteps: positiveInteger('factsMaxSteps', config.factsMaxSteps ?? DEFAULT_FACTS_MAX_STEPS, 1),
    factsMaxToolCalls: positiveInteger(
      'factsMaxToolCalls',
      config.factsMaxToolCalls ?? DEFAULT_FACTS_MAX_TOOL_CALLS,
      1,
    ),
    factsTimeoutMs: boundedInteger('factsTimeoutMs', config.factsTimeoutMs ?? DEFAULT_FACTS_TIMEOUT_MS, 1, MAX_TIMER_MS),
    workerMaxTokens: positiveInteger('workerMaxTokens', config.workerMaxTokens ?? DEFAULT_WORKER_MAX_TOKENS, 1),
    backoffBaseMs,
    backoffMaxMs,
    maxAttempts: positiveInteger('maxAttempts', config.maxAttempts ?? DEFAULT_MAX_ATTEMPTS, 1),
    maxQueuedPerSession: positiveInteger(
      'maxQueuedPerSession',
      config.maxQueuedPerSession ?? DEFAULT_MAX_QUEUED_PER_SESSION,
      1,
    ),
    maxQueuedTotal: positiveInteger('maxQueuedTotal', config.maxQueuedTotal ?? DEFAULT_MAX_QUEUED_TOTAL, 1),
    maxActiveWriters: positiveInteger('maxActiveWriters', config.maxActiveWriters ?? DEFAULT_MAX_ACTIVE_WRITERS, 1),
    recallMaxCandidates: boundedInteger(
      'recallMaxCandidates',
      config.recallMaxCandidates ?? DEFAULT_RECALL_MAX_CANDIDATES,
      0,
      MAX_RECALL_CANDIDATES,
    ),
    recallWakesPerWindow: positiveInteger(
      'recallWakesPerWindow',
      config.recallWakesPerWindow ?? DEFAULT_RECALL_WAKES_PER_WINDOW,
      1,
    ),
    recallCooldownMs: boundedInteger('recallCooldownMs', config.recallCooldownMs ?? DEFAULT_RECALL_COOLDOWN_MS, 1, MAX_TIMER_MS),
    recallWakeConcurrency: positiveInteger(
      'recallWakeConcurrency',
      config.recallWakeConcurrency ?? DEFAULT_RECALL_WAKE_CONCURRENCY,
      1,
    ),
    recallSlotWaitMs: boundedInteger('recallSlotWaitMs', config.recallSlotWaitMs ?? DEFAULT_RECALL_SLOT_WAIT_MS, 1, MAX_TIMER_MS),
    recallWakeDeadlineMs: boundedInteger(
      'recallWakeDeadlineMs',
      config.recallWakeDeadlineMs ?? DEFAULT_RECALL_WAKE_DEADLINE_MS,
      1,
      MAX_TIMER_MS,
    ),
    recallWakeHardCapMs: boundedInteger(
      'recallWakeHardCapMs',
      config.recallWakeHardCapMs ?? DEFAULT_RECALL_WAKE_HARD_CAP_MS,
      1,
      MAX_TIMER_MS,
    ),
    recallMaxToolCalls: positiveInteger(
      'recallMaxToolCalls',
      config.recallMaxToolCalls ?? DEFAULT_RECALL_MAX_TOOL_CALLS,
      1,
    ),
    recallContextBudgetTokens: positiveInteger(
      'recallContextBudgetTokens',
      config.recallContextBudgetTokens ?? DEFAULT_RECALL_CONTEXT_BUDGET_TOKENS,
      1,
    ),
    recallReseedFraction: unitFraction(
      'recallReseedFraction',
      config.recallReseedFraction ?? DEFAULT_RECALL_RESEED_FRACTION,
    ),
    recallUserPromptChars: positiveInteger(
      'recallUserPromptChars',
      config.recallUserPromptChars ?? DEFAULT_RECALL_USER_PROMPT_CHARS,
      1,
    ),
    recallAssistantTextChars: positiveInteger(
      'recallAssistantTextChars',
      config.recallAssistantTextChars ?? DEFAULT_RECALL_ASSISTANT_TEXT_CHARS,
      1,
    ),
    recallToolArgsChars: positiveInteger(
      'recallToolArgsChars',
      config.recallToolArgsChars ?? DEFAULT_RECALL_TOOL_ARGS_CHARS,
      1,
    ),
    recallToolResultChars: positiveInteger(
      'recallToolResultChars',
      config.recallToolResultChars ?? DEFAULT_RECALL_TOOL_RESULT_CHARS,
      1,
    ),
    recallRetainedEvents: positiveInteger(
      'recallRetainedEvents',
      config.recallRetainedEvents ?? DEFAULT_RECALL_RETAINED_EVENTS,
      1,
    ),
    recallSummaryChars: positiveInteger(
      'recallSummaryChars',
      config.recallSummaryChars ?? DEFAULT_RECALL_SUMMARY_CHARS,
      1,
    ),
    recallBackoffBaseMs,
    recallBackoffMaxMs,
    recallMaxUserTerms: positiveInteger(
      'recallMaxUserTerms',
      config.recallMaxUserTerms ?? DEFAULT_RECALL_MAX_USER_TERMS,
      1,
    ),
    recallMaxToolTerms: positiveInteger(
      'recallMaxToolTerms',
      config.recallMaxToolTerms ?? DEFAULT_RECALL_MAX_TOOL_TERMS,
      1,
    ),
  }
}

function resolveMemoryModel(config: MemoryModelConfig | undefined): ResolvedMemoryModelConfig | undefined {
  if (config === undefined) return undefined
  const hasProvider = config.provider !== undefined
  const hasModel = config.model !== undefined
  if (!hasProvider && !hasModel) {
    if (config.reasoningEffort !== undefined) {
      throw new MemoryError(
        'memory: memoryModel.reasoningEffort requires memoryModel.provider and memoryModel.model',
        'MEMORY_INVALID_CONFIG',
      )
    }
    return undefined
  }
  if (!hasProvider || !hasModel
    || typeof config.provider !== 'string' || config.provider.trim() === ''
    || typeof config.model !== 'string' || config.model.trim() === '') {
    throw new MemoryError(
      'memory: memoryModel.provider and memoryModel.model must be non-empty strings supplied together',
      'MEMORY_INVALID_CONFIG',
    )
  }
  if (config.reasoningEffort !== undefined
    && (typeof config.reasoningEffort !== 'string' || config.reasoningEffort.trim() === '')) {
    throw new MemoryError('memory: memoryModel.reasoningEffort must be a non-empty string when supplied', 'MEMORY_INVALID_CONFIG')
  }
  return {
    provider: config.provider.trim(),
    model: config.model.trim(),
    ...config.reasoningEffort === undefined ? {} : { reasoningEffort: config.reasoningEffort.trim() },
  }
}
