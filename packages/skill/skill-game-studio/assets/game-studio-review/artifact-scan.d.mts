/** Workspace-relative filesystem view used for catalog observations. */
export interface ArtifactReader {
  /** Lists the immediate regular files and directories in a path, with no links followed. */
  entries(path: string): Promise<readonly { name: string, type: 'file' | 'directory' | 'other' }[]>
  /** Reads a complete bounded UTF-8 artifact. Rejects unavailable or oversized contents. */
  text(path: string, maxBytes: number): Promise<string>
}

/** Observed catalog step. */
export interface ArtifactRow {
  key: string
  id: string
  name: string
  required: boolean
  repeatable: boolean
  status: 'PRESENT' | 'ABSENT' | 'SHORT' | 'PATTERN_MISS' | 'NO_CHECK' | 'UNKNOWN'
  glob?: string
  matched?: number
  min?: number
  alternatives?: string[]
  note?: string
}

/** Observations and denominator for one catalog scan. */
export interface ArtifactReport {
  revision: string
  routeCount: number
  noCheck: number
  rows: ArtifactRow[]
}

/**
 * Evaluate the pinned catalog against the supplied reader.
 * @param reader - Workspace-relative filesystem adapter.
 * @param selection - Optional phase or minimal route.
 * @returns Catalog observations.
 */
export function scanArtifacts(reader: ArtifactReader, selection?: { phase?: string, path?: string }): Promise<ArtifactReport>

/**
 * Display the observations and catalog notes.
 * @param report - Scan results to render.
 * @returns Text for the requester.
 */
export function formatArtifacts(report: ArtifactReport): string
