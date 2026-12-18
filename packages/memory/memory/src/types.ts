/**
 * Client-safe request, result, and Remote failure vocabulary for the
 * workspace memory management page. This module carries types only and imports
 * no host runtime.
 *
 * @module @deepseek-ai/dsh-memory/types
 */

/** One committed note summary in a workspace memory snapshot. */
export interface MemoryWorkspaceNoteSummary {
  /** Repository-relative note path. */
  readonly path: string
  /** Stored note description from frontmatter. */
  readonly description: string
  /** Whether the note lives under the reserved `system/` namespace. */
  readonly system: boolean
}

/** Request for the committed snapshot of one workspace's memory repository. */
export interface MemoryWorkspaceSnapshotRequest {
  /** Working directory whose workspace identity owns the memory repository. */
  readonly workspacePath: string
  /** Current top-level session used to report an inherited model and one-time notice. */
  readonly sessionId?: string
}

/** Whether the effective memory model is configured dedicated or inherited from a session. */
export type MemoryModelSource = 'dedicated' | 'inherited'

/** Effective background memory model and its availability. */
export interface MemoryModelStatus {
  /** Configured dedicated selection or inherited session selection. */
  readonly source: MemoryModelSource
  /** Effective provider route, absent when an inherited selection cannot be resolved. */
  readonly provider?: string
  /** Effective provider model id, absent when an inherited selection cannot be resolved. */
  readonly model?: string
  /** Effective adapter-owned reasoning effort, when explicitly selected. */
  readonly reasoningEffort?: string
  /** Whether the effective provider and model can currently be prepared. */
  readonly available: boolean
  /** Actionable reason the effective model is unavailable or degraded. */
  readonly degradation?: string
}

/** Kind of durable automatic memory job. */
export type MemoryJobKind = 'reflection' | 'facts' | 'dream'

/** Durable state of one automatic memory job. */
export type MemoryJobState = 'queued' | 'running' | 'backoff' | 'parked' | 'completed'

/** Why an automatic reflection was requested. */
export type MemoryReflectionTrigger = 'steps' | 'compaction' | 'manual'

/** Why a dream consolidation was requested. */
export type MemoryDreamTrigger = 'idle' | 'close' | 'manual'

/** Why an automatic memory job was requested. */
export type MemoryJobTrigger = MemoryReflectionTrigger | 'turns' | MemoryDreamTrigger

/** Structured visible failure of one memory job. */
export interface MemoryJobError {
  /** Stable failure code, such as a memory validation code or worker failure. */
  readonly code: string
  /** Credential-masked actionable diagnostic. */
  readonly message: string
}

/** User-visible summary of one durable memory automation job. */
export interface MemoryJobView {
  /** Stable job identity. */
  readonly id: string
  /** Job kind. */
  readonly kind: MemoryJobKind
  /** Current durable job state. */
  readonly state: MemoryJobState
  /** Trigger that created or upgraded the job. */
  readonly trigger: MemoryJobTrigger
  /** Originating top-level session identity, when known. */
  readonly sessionId?: string
  /** Originating turn identity, when the trigger occurred in a turn. */
  readonly turnId?: string
  /** Unix epoch milliseconds when the job was created. */
  readonly createdAt: number
  /** Unix epoch milliseconds of the latest state change. */
  readonly updatedAt: number
  /** Attempts started for the job. */
  readonly attempts: number
  /** Attempt limit before the job parks. */
  readonly maxAttempts: number
  /** Unix epoch milliseconds of the next retry while in `backoff`. */
  readonly nextAttemptAt?: number
  /** Committed revision the job draft started from, once running. */
  readonly baseRevision?: string | null
  /** Committed revision resulting from an accepted job, when it committed changes. */
  readonly resultRevision?: string
  /** Number of notes accepted and committed by the job. */
  readonly changedNotes?: number
  /** Latest failure while queued/running/backoff/parked. */
  readonly error?: MemoryJobError
  /** Effective model source captured when the job was triggered. */
  readonly modelSource: MemoryModelSource
  /** Captured provider route, when resolved at trigger time. */
  readonly provider?: string
  /** Captured model id, when resolved at trigger time. */
  readonly model?: string
}

/** Kinds of one-time user-visible memory notices surfaced outside model context. */
export type MemoryNoticeKind = 'inherited-cost' | 'recall-config' | 'recall-gate'

/** One pending one-time user-visible memory notice for a session. */
export interface MemoryNoticeView {
  /** Notice identity for acknowledgement. */
  readonly id: string
  /** Session the notice belongs to. */
  readonly sessionId: string
  /** Recognized notice kind. */
  readonly kind: MemoryNoticeKind
  /** Localized or plain-text notice body; never model context. */
  readonly text: string
  /** Unix epoch milliseconds when the notice was issued. */
  readonly createdAt: number
}

/** Committed workspace memory snapshot without note bodies. */
export interface MemoryWorkspaceSnapshot {
  /** Canonical workspace memory identity. */
  readonly identity: string
  /** Absolute path of the user-private memory repository. */
  readonly repositoryPath: string
  /** Absolute path of runtime state beside the repository. */
  readonly runtimePath: string
  /** Committed `HEAD` revision, or null when no commit exists. */
  readonly revision: string | null
  /** Committed notes sorted by path. */
  readonly notes: readonly MemoryWorkspaceNoteSummary[]
  /** Effective background memory model and dedicated/inherited status. */
  readonly model: MemoryModelStatus
  /** Durable automation jobs for this workspace identity, newest first. */
  readonly jobs: readonly MemoryJobView[]
  /** Pending one-time user-visible notice for the requested session, when any. */
  readonly notice?: MemoryNoticeView
  /** Visible degraded state of durable automation state, when unhealthy. */
  readonly degraded?: string
}

/** Request to enqueue a manual reflection for one workspace session. */
export interface MemoryWorkspaceReflectRequest {
  /** Working directory whose workspace identity owns the memory repository. */
  readonly workspacePath: string
  /** Top-level workspace session to reflect on, live or stored in this workspace. */
  readonly sessionId: string
}

/** Request to enqueue a manual dream consolidation for one workspace. */
export interface MemoryWorkspaceDreamRequest {
  /** Working directory whose workspace identity owns the memory repository. */
  readonly workspacePath: string
  /** Current top-level session used for inherited model selection and session attribution, when available. */
  readonly sessionId?: string
}

/** Request to retry a parked or backed-off memory job. */
export interface MemoryWorkspaceRetryRequest {
  /** Working directory whose workspace identity owns the memory repository. */
  readonly workspacePath: string
  /** Exact job identity, or omitted to retry the latest parked job. */
  readonly jobId?: string
}

/** Request to acknowledge one one-time memory notice for a session. */
export interface MemoryWorkspaceNoticeAcknowledgeRequest {
  /** Working directory whose workspace identity owns the memory repository. */
  readonly workspacePath: string
  /** Session that received the notice. */
  readonly sessionId: string
  /** Notice identity returned by the snapshot. */
  readonly noticeId: string
}

/** Result of acknowledging a memory notice. */
export interface MemoryWorkspaceNoticeAcknowledgeValue {
  /** Always true when the notice is no longer pending. */
  readonly acknowledged: true
}

/** Request to read one committed note for the user-facing editor. */
export interface MemoryWorkspaceNoteReadRequest {
  /** Working directory whose workspace identity owns the note. */
  readonly workspacePath: string
  /** Repository-relative note path. */
  readonly path: string
}

/** Complete stored note content and its committed revision. */
export interface MemoryWorkspaceNote {
  /** Committed `HEAD` revision containing the note. */
  readonly revision: string
  /** Repository-relative note path. */
  readonly path: string
  /** Stored note description from frontmatter. */
  readonly description: string
  /** Complete stored Markdown text including frontmatter. */
  readonly content: string
}

/** Request to create or replace one committed note from the Web page. */
export interface MemoryWorkspaceNoteWriteRequest {
  /** Working directory whose workspace identity owns the note. */
  readonly workspacePath: string
  /** Repository-relative note path. */
  readonly path: string
  /** Complete Markdown note text including frontmatter. */
  readonly content: string
  /** Revision the editor loaded; a moved `HEAD` fails with `memory/conflict`. */
  readonly expectedRevision: string | null
}

/** Result of committing one Web-page note write. */
export interface MemoryWorkspaceNoteWriteValue {
  /** New committed `HEAD` revision. */
  readonly revision: string
  /** Validated note path. */
  readonly path: string
  /** Whether the write created or updated the note. */
  readonly action: 'created' | 'updated'
}

/** Request to delete one committed note from the Web page. */
export interface MemoryWorkspaceNoteDeleteRequest {
  /** Working directory whose workspace identity owns the note. */
  readonly workspacePath: string
  /** Repository-relative note path. */
  readonly path: string
  /** Revision the page loaded; a moved `HEAD` fails with `memory/conflict`. */
  readonly expectedRevision: string | null
}

/** Result of committing one Web-page note deletion. */
export interface MemoryWorkspaceNoteDeleteValue {
  /** New committed `HEAD` revision. */
  readonly revision: string
  /** Deleted note path. */
  readonly path: string
  /** Always `deleted` when the operation succeeds. */
  readonly action: 'deleted'
}

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    /** The working directory could not resolve to a workspace memory identity. */
    'memory/workspace-unavailable': { readonly workspacePath: string }
    /** A note path failed repository path validation. */
    'memory/invalid-path': { readonly path: string }
    /** A note's Markdown or YAML frontmatter failed validation. */
    'memory/invalid-note': { readonly path: string }
    /** A request field was missing or malformed at the wire boundary. */
    'memory/invalid-request': { readonly field: string }
    /** A note exceeded the configured byte limit. */
    'memory/note-too-large': { readonly maxBytes: number }
    /** A note path or content matched a recognized credential pattern. */
    'memory/credential-rejected': { readonly categories: readonly string[] }
    /** No committed note exists at the requested path. */
    'memory/note-not-found': { readonly path: string }
    /** The optimistic expected revision no longer matches committed `HEAD`. */
    'memory/conflict': {
      readonly currentRevision: string | null
      readonly expectedRevision: string | null
    }
    /** Another writer held the repository write lock past the configured wait. */
    'memory/lock-timeout': { readonly timeoutMs: number }
    /** No automatic memory runtime is mounted in this composition. */
    'memory/automation-unavailable': { readonly operation: string }
    /** The requested top-level workspace session is unavailable or not eligible. */
    'memory/session-unavailable': { readonly sessionId: string }
    /** No matching memory job exists for this workspace. */
    'memory/job-not-found': { readonly jobId: string | null }
    /** The matching memory job is not in a retryable state. */
    'memory/job-not-retryable': { readonly state: string }
    /** The bounded automatic memory queue is full. */
    'memory/queue-full': {
      readonly scope: 'session' | 'workspace'
      readonly maxQueuedTotal: number
      readonly maxQueuedPerSession?: number
    }
    /** No usable provider/model is available for background memory work. */
    'memory/model-unavailable': {
      readonly source: string
      readonly provider: string | null
      readonly model: string | null
      readonly reason: string
    }
    /** A repository or Git operation failed. */
    'memory/failed': { readonly memoryCode: string }
  }
}
