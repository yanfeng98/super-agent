/**
 * Identity-qualified note references shared by recall candidates, the judge,
 * the shown ledger, and reminder rendering. Paths from the current workspace
 * stay repository-relative; paths owned by another known memory identity use
 * an encoded `@project/<identity>/<path>` label so equal note paths in
 * different projects never collide.
 *
 * @module @deepseek-ai/dsh-memory-automation/recall/paths
 */

/** One committed memory note reference scoped to its owning memory identity. */
export interface RecallNoteRef {
  /** Workspace memory identity id that owns the note. */
  readonly identity: string
  /** Repository-relative note path inside that identity. */
  readonly path: string
}

const PROJECT_PATH_PREFIX = '@project/'

/**
 * Format one note reference as a model-visible path label. The current
 * workspace keeps its repository-relative path; other identities are prefixed
 * with their URI-encoded identity.
 * @param ref - note identity and repository-relative path.
 * @param currentIdentity - current workspace memory identity id.
 * @returns the display path label.
 */
export function formatRecallNotePath(ref: RecallNoteRef, currentIdentity: string): string {
  if (ref.identity === currentIdentity && !ref.path.startsWith(PROJECT_PATH_PREFIX)) return ref.path
  return `${PROJECT_PATH_PREFIX}${encodeURIComponent(ref.identity)}/${ref.path}`
}

/**
 * Parse a model-visible path label into its owning identity and repository path.
 * Labels outside the allowed identity set, malformed project labels, and empty
 * paths return null.
 * @param label - path label from a candidate, search result, or judge tool call.
 * @param currentIdentity - current workspace memory identity id.
 * @param allowedIdentities - identity ids the caller may access.
 * @returns the parsed note reference, or null when the label is not allowed.
 */
export function parseRecallNotePath(
  label: string,
  currentIdentity: string,
  allowedIdentities: ReadonlySet<string>,
): RecallNoteRef | null {
  if (label === '') return null
  if (!label.startsWith(PROJECT_PATH_PREFIX)) return { identity: currentIdentity, path: label }
  const rest = label.slice(PROJECT_PATH_PREFIX.length)
  const slash = rest.indexOf('/')
  if (slash <= 0 || slash === rest.length - 1) return null
  let identity: string
  try {
    identity = decodeURIComponent(rest.slice(0, slash))
  } catch (_invalidEncoding) {
    return null
  }
  if (!allowedIdentities.has(identity)) return null
  return { identity, path: rest.slice(slash + 1) }
}

/**
 * Split an identity-qualified ledger key back into its note reference.
 * @param key - ledger key produced from identity and path.
 * @returns the note reference, or null for a malformed key.
 */
export function splitRecallLedgerKey(key: string): RecallNoteRef | null {
  const separator = key.indexOf('\0')
  if (separator <= 0 || separator === key.length - 1) return null
  return { identity: key.slice(0, separator), path: key.slice(separator + 1) }
}
