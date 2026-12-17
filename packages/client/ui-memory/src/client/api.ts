/**
 * Client-side call result types shared by the memory page and its injected
 * Remote callbacks. Keeps the page free of Remote transport imports.
 */
import type {
  MemoryJobView, MemoryWorkspaceNote, MemoryWorkspaceNoteDeleteValue, MemoryWorkspaceNoteWriteValue,
  MemoryWorkspaceNoticeAcknowledgeValue, MemoryWorkspaceSnapshot,
} from '@deepseek-ai/dsh-memory/client'

/** One failed memory page call, normalized from a Remote failure or transport error. */
export interface MemoryCallFailure {
  /** Stable Remote failure code, or `gateway/internal` for a thrown request. */
  readonly code: string
  /** Diagnostic message from the Host or transport. */
  readonly message: string
  /** Structured failure payload, when the failure carried one. */
  readonly details?: unknown
}

/** Outcome of one memory page Remote call. */
export type MemoryCallResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly failure: MemoryCallFailure }

/** Injected business face of the Workspace Memory page. */
export interface MemoryPageInjected {
  /** Read the committed snapshot of one workspace's memory repository. */
  readonly readSnapshot: (
    workspacePath: string,
    sessionId: string | undefined,
    signal: AbortSignal,
  ) => Promise<MemoryCallResult<MemoryWorkspaceSnapshot>>
  /** Read one committed note's stored content. */
  readonly readNote: (
    workspacePath: string,
    path: string,
    signal: AbortSignal,
  ) => Promise<MemoryCallResult<MemoryWorkspaceNote>>
  /** Commit one note write against the loaded revision. */
  readonly writeNote: (
    workspacePath: string,
    path: string,
    content: string,
    expectedRevision: string | null,
  ) => Promise<MemoryCallResult<MemoryWorkspaceNoteWriteValue>>
  /** Commit one note deletion against the loaded revision. */
  readonly deleteNote: (
    workspacePath: string,
    path: string,
    expectedRevision: string | null,
  ) => Promise<MemoryCallResult<MemoryWorkspaceNoteDeleteValue>>
  /** Enqueue manual reflection for one top-level session, live or stored. */
  readonly reflect: (
    workspacePath: string,
    sessionId: string,
  ) => Promise<MemoryCallResult<MemoryJobView>>
  /** Enqueue manual dream consolidation for one workspace. */
  readonly dream: (
    workspacePath: string,
    sessionId?: string,
  ) => Promise<MemoryCallResult<MemoryJobView>>
  /** Retry a parked or backed-off memory job. */
  readonly retryJob: (
    workspacePath: string,
    jobId?: string,
  ) => Promise<MemoryCallResult<MemoryJobView>>
  /** Acknowledge one one-time inherited-model cost notice. */
  readonly acknowledgeNotice: (
    workspacePath: string,
    sessionId: string,
    noticeId: string,
  ) => Promise<MemoryCallResult<MemoryWorkspaceNoticeAcknowledgeValue>>
}

/**
 * Read one string field from an opaque failure payload.
 * @param details - opaque failure details.
 * @param key - field name to read.
 * @returns the string value, or null when absent or not a string.
 */
export function failureString(details: unknown, key: string): string | null {
  if (typeof details !== 'object' || details === null) return null
  const value: unknown = Reflect.get(details, key)
  return typeof value === 'string' && value !== '' ? value : null
}

/**
 * Read one string-list field from an opaque failure payload.
 * @param details - opaque failure details.
 * @param key - field name to read.
 * @returns the string entries, or an empty list.
 */
export function failureStringList(details: unknown, key: string): readonly string[] {
  if (typeof details !== 'object' || details === null) return []
  const value: unknown = Reflect.get(details, key)
  if (!Array.isArray(value)) return []
  return value.filter((entry): entry is string => typeof entry === 'string')
}

/**
 * Read one integer field from an opaque failure payload.
 * @param details - opaque failure details.
 * @param key - field name to read.
 * @returns the finite number, or null when absent.
 */
export function failureNumber(details: unknown, key: string): number | null {
  if (typeof details !== 'object' || details === null) return null
  const value: unknown = Reflect.get(details, key)
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}
