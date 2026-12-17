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
    /** A repository or Git operation failed. */
    'memory/failed': { readonly memoryCode: string }
  }
}
