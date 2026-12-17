/**
 * Typed failures for the workspace memory domain.
 *
 * @module @deepseek-ai/dsh-memory/error
 */

import { HarnessError } from '@deepseek-ai/dsh-llm'

/** Stable failure codes produced by the memory service and tool surface. */
export type MemoryErrorCode =
  | 'MEMORY_INVALID_CONFIG'
  | 'MEMORY_IDENTITY_UNAVAILABLE'
  | 'MEMORY_INVALID_PATH'
  | 'MEMORY_INVALID_NOTE'
  | 'MEMORY_NOTE_TOO_LARGE'
  | 'MEMORY_CREDENTIAL_REJECTED'
  | 'MEMORY_NOTE_NOT_FOUND'
  | 'MEMORY_CONFLICT'
  | 'MEMORY_LOCK_TIMEOUT'
  | 'MEMORY_GIT_FAILED'
  | 'MEMORY_INVALID_WRITER'
  | 'MEMORY_INVALID_REQUEST'
  | 'MEMORY_AUTOMATION_UNAVAILABLE'
  | 'MEMORY_SESSION_UNAVAILABLE'
  | 'MEMORY_JOB_NOT_FOUND'
  | 'MEMORY_JOB_NOT_RETRYABLE'
  | 'MEMORY_QUEUE_FULL'
  | 'MEMORY_MODEL_UNAVAILABLE'
  | 'MEMORY_WORKER_FAILED'

/**
 * One expected memory-domain failure. Messages never echo recognized
 * credential text; credential failures name only their pattern category.
 */
export class MemoryError extends HarnessError {
  override readonly code: MemoryErrorCode
  /** Pattern categories found by credential screening, when applicable. */
  readonly categories?: readonly string[]
  /** Current authoritative revision reported by a revision conflict. */
  readonly currentRevision?: string | null
  /** Expected revision reported by a revision conflict. */
  readonly expectedRevision?: string | null
  /** Additional structured fields for remote failure details. */
  readonly details?: Readonly<Record<string, unknown>>

  /**
   * Construct one memory-domain failure.
   * @param message - safe, actionable diagnostic.
   * @param code - stable failure code.
   * @param options - optional cause, credential categories, and conflict revisions.
   */
  constructor(
    message: string,
    code: MemoryErrorCode,
    options: ErrorOptions & {
      categories?: readonly string[]
      currentRevision?: string | null
      expectedRevision?: string | null
      details?: Readonly<Record<string, unknown>>
    } = {},
  ) {
    super(message, code, options)
    this.name = 'MemoryError'
    this.code = code
    if (options.categories !== undefined) this.categories = options.categories
    if (options.currentRevision !== undefined) this.currentRevision = options.currentRevision
    if (options.expectedRevision !== undefined) this.expectedRevision = options.expectedRevision
    if (options.details !== undefined) this.details = options.details
  }
}
