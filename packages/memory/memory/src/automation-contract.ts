/**
 * Host-only contract between the workspace memory service and an optional
 * automatic memory runtime. The runtime owns durable jobs, reflection
 * triggers, isolated drafts, model workers, and parent validation, while the
 * service exposes model and job status through its typed Remote.
 *
 * @module @deepseek-ai/dsh-memory/automation-contract
 */

import type {
  MemoryJobView,
  MemoryModelStatus,
  MemoryNoticeView,
  MemoryReflectionTrigger,
} from './types.ts'

/** Workspace status contributed by an automatic memory runtime. */
export interface MemoryAutomationStatus {
  /** Effective background memory model and dedicated/inherited availability. */
  readonly model: MemoryModelStatus
  /** Durable jobs for the workspace identity, newest first. */
  readonly jobs: readonly MemoryJobView[]
  /** Pending one-time notice for the requested session, when any. */
  readonly notice?: MemoryNoticeView
  /** Visible degraded state of durable automation state, when unhealthy. */
  readonly degraded?: string
}

/** Trigger input observed by the memory session integration. */
export interface MemoryTriggerNotification {
  /** Session working directory. */
  readonly cwd: string
  /** Top-level session identity. */
  readonly sessionId: string
  /** Current turn number when the trigger happened inside a turn. */
  readonly turnId?: string
}

/** Automatic memory runtime attached to the memory service. */
export interface MemoryAutomationFace {
  /**
   * Read the effective model, jobs, notice, and health for a workspace.
   * @param cwd - workspace working directory.
   * @param sessionId - current top-level session, when known.
   * @param signal - cancellation.
   * @returns the automation status.
   */
  status(cwd: string, sessionId: string | undefined, signal: AbortSignal): Promise<MemoryAutomationStatus>
  /**
   * Enqueue a manual reflection for one workspace session, live or stored.
   * @param input - workspace directory, session identity, and optional turn.
   * @returns the created or coalesced job view.
   */
  reflect(input: { readonly cwd: string; readonly sessionId: string; readonly turnId?: string }): Promise<MemoryJobView>
  /**
   * Enqueue a manual dream consolidation for one workspace.
   * @param input - workspace directory and optional current session identity.
   * @returns the created or coalesced job view.
   */
  dream(input: { readonly cwd: string; readonly sessionId?: string }): Promise<MemoryJobView>
  /**
   * Schedule the idle dream check for one top-level workspace session.
   * @param input - workspace directory and session identity.
   */
  scheduleIdleDream(input: { readonly cwd: string; readonly sessionId: string }): Promise<void>
  /**
   * Cancel a pending idle dream check for one session.
   * @param sessionId - top-level session identity.
   */
  cancelIdleDream(sessionId: string): void
  /**
   * Observe that a top-level workspace session closed and evaluate a close dream.
   * @param input - workspace directory and session identity.
   */
  notifySessionClosed(input: { readonly cwd: string; readonly sessionId: string }): Promise<void>
  /**
   * Retry a parked or backed-off job.
   * @param input - workspace directory and optional exact job identity.
   * @returns the retried job view.
   */
  retry(input: { readonly cwd: string; readonly jobId?: string }): Promise<MemoryJobView>
  /**
   * Acknowledge one pending one-time notice for a session.
   * @param input - workspace directory, session identity, and notice identity.
   */
  acknowledgeNotice(input: {
    readonly cwd: string
    readonly sessionId: string
    readonly noticeId: string
  }): Promise<void>
  /**
   * Record an accepted top-level user prompt in this workspace, releasing
   * startup-gated automatic work.
   * @param input - workspace directory and session identity.
   */
  notifyPromptAccepted(input: MemoryTriggerNotification): Promise<void>
  /**
   * Evaluate automatic reflection triggers at a settle boundary.
   * @param input - workspace directory, session identity, trigger kind, and turn.
   */
  evaluateReflection(input: MemoryTriggerNotification & {
    readonly trigger: Exclude<MemoryReflectionTrigger, 'manual'>
  }): Promise<void>
  /**
   * Record one settled top-level turn delta and enqueue facts extraction once
   * the configured debounce count is reached.
   * @param input - workspace directory, session identity, and settled turn.
   */
  evaluateFacts(input: MemoryTriggerNotification): Promise<void>
}
