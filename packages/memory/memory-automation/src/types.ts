/**
 * Internal durable state vocabulary for the automatic workspace memory
 * runtime. These records are persisted under the identity runtime directory
 * and projected into client-safe job and notice views by the service.
 *
 * @module @deepseek-ai/dsh-memory-automation/types
 */

import type {
  MemoryJobError,
  MemoryJobKind,
  MemoryJobState,
  MemoryJobTrigger,
  MemoryModelSource,
  MemoryNoticeKind,
} from '@deepseek-ai/dsh-memory'

/** One persisted automation job record. */
export interface PersistedJob {
  /** Stable job identity. */
  readonly id: string
  /** Job kind: reflection over the session, facts extraction from settled turns, or dream consolidation. */
  readonly kind: MemoryJobKind
  /** Durable job state. */
  readonly state: MemoryJobState
  /** Trigger that created or upgraded the job. */
  readonly trigger: MemoryJobTrigger
  /** Originating top-level session identity, when known. */
  readonly sessionId?: string
  /** Originating turn identity, when triggered in a turn. */
  readonly turnId?: string
  /** Unix epoch milliseconds when the job was created. */
  readonly createdAt: number
  /** Unix epoch milliseconds of the latest state change. */
  readonly updatedAt: number
  /** Attempts started for the job. */
  readonly attempts: number
  /** Attempt limit captured from configuration at creation. */
  readonly maxAttempts: number
  /** Unix epoch milliseconds of the next retry while in backoff. */
  readonly nextAttemptAt?: number
  /** Base committed revision captured when the draft started. */
  readonly baseRevision?: string | null
  /** Committed revision accepted from the draft. */
  readonly resultRevision?: string
  /** Number of notes accepted and committed. */
  readonly changedNotes?: number
  /** Latest failure diagnostic. */
  readonly error?: MemoryJobError
  /** Effective model source captured at trigger time. */
  readonly modelSource: MemoryModelSource
  /** Captured provider route. */
  readonly provider?: string
  /** Captured model id. */
  readonly model?: string
  /** Captured reasoning effort. */
  readonly reasoningEffort?: string
  /** Whether the job must wait for an accepted user prompt after startup. */
  readonly requiresPrompt?: true
  /** Bounded credential-masked session snapshot input preserved for retries. */
  readonly input?: string
}

/** One persisted settled top-level turn delta awaiting facts extraction. */
export interface PersistedFactsDelta {
  /** Turn number the delta was captured from. */
  readonly turnId: string
  /** Bounded credential-masked user and assistant text from the settled turn. */
  readonly text: string
  /** Unix epoch milliseconds when the turn settled. */
  readonly createdAt: number
}

/** One persisted one-time session notice. */
export interface PersistedNotice {
  /** Notice identity for acknowledgement. */
  readonly id: string
  /** Recognized notice kind. */
  readonly kind: MemoryNoticeKind
  /** Notice text; never model context. */
  readonly text: string
  /** Unix epoch milliseconds when issued. */
  readonly createdAt: number
  /** Whether the user acknowledged the notice. */
  readonly acknowledged: boolean
}

/** Complete durable state for one workspace identity. */
export interface PersistedState {
  /** Schema version for fail-closed validation. */
  readonly version: 1
  /** Durable jobs, bounded by completed-history pruning. */
  readonly jobs: PersistedJob[]
  /** One-time notices keyed by session identity. */
  readonly notices: Record<string, PersistedNotice[]>
  /** Total session step count at the latest accepted reflection trigger, keyed by session identity. */
  readonly sessionSteps: Record<string, number>
  /** Settled turn deltas awaiting facts debounce, keyed by session identity. */
  readonly pendingFacts: Record<string, PersistedFactsDelta[]>
  /** Unix epoch milliseconds when the latest dream consolidation was triggered, when any. */
  readonly lastDreamAt?: number
}

/** Configuration-derived limits for one job attempt. */
export interface WorkerLimits {
  /** Maximum model/tool loop steps. */
  readonly maxSteps: number
  /** Maximum draft tool calls. */
  readonly maxToolCalls: number
  /** End-to-end attempt deadline in milliseconds. */
  readonly timeoutMs: number
  /** Per-request output-token cap. */
  readonly maxTokens: number
  /** Maximum characters in one note. */
  readonly maxNoteBytes: number
}

/** Effective model selection captured for one job. */
export interface JobModel {
  /** Dedicated or inherited source. */
  readonly source: MemoryModelSource
  /** Provider route, when resolved. */
  readonly provider?: string
  /** Model id, when resolved. */
  readonly model?: string
  /** Reasoning effort, when configured or captured. */
  readonly reasoningEffort?: string
}
