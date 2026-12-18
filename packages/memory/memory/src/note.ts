/**
 * Memory note format, path rules, and secret-safe validation errors.
 *
 * @module @deepseek-ai/dsh-memory/note
 */

import { posix, win32 } from 'node:path'
import { parseDocument } from 'yaml'
import { credentialCategories } from './credentials.ts'
import { MemoryError } from './error.ts'

/** Maximum accepted length of one repository-relative note path. */
const MAX_NOTE_PATH_CHARS = 512

/** Reserved property holding the non-empty note description. */
const DESCRIPTION_KEY = 'description'

/** One parsed committed memory note. */
export interface MemoryNote {
  /** Repository-relative `.md` path. */
  readonly path: string
  /** Non-empty trimmed `description` from the YAML frontmatter. */
  readonly description: string
  /** Markdown body after the closing frontmatter delimiter. */
  readonly body: string
  /** Complete stored Markdown text, including frontmatter. */
  readonly raw: string
}

/** Path validation plus screening decision for one note path. */
export interface NoteContentCheck {
  readonly description: string
  readonly body: string
}

function invalidPath(): never {
  throw new MemoryError(
    'memory note path must be a repository-relative .md path without absolute prefixes, traversal, backslashes, control characters, reserved .git segments, or instruction-file names',
    'MEMORY_INVALID_PATH',
  )
}

/**
 * Reject recognized credentials in a note path before path validation, naming
 * only the pattern categories.
 * @param path - untrusted note path value.
 * @returns nothing; asserts the value is a string and throws on credential matches.
 */
export function screenNotePath(path: unknown): asserts path is string {
  if (typeof path !== 'string') invalidPath()
  const categories = credentialCategories(path)
  if (categories.length > 0) {
    throw new MemoryError(
      `memory note path contains a recognized credential pattern (${categories.join(', ')})`,
      'MEMORY_CREDENTIAL_REJECTED',
      { categories },
    )
  }
}

/**
 * Whether a string is a valid repository-relative memory note path.
 * @param path - candidate path.
 * @returns true for a normalized repository-relative `.md` path with safe components.
 */
export function isValidNotePath(path: string): boolean {
  if (path.length === 0 || path.length > MAX_NOTE_PATH_CHARS) return false
  if (path.includes('\0') || path.includes('\\') || /[\r\n\t]/.test(path)) return false
  if (path.startsWith('/') || /^[A-Za-z]:/.test(path)) return false
  if (posix.isAbsolute(path) || win32.isAbsolute(path)) return false
  if (!path.endsWith('.md')) return false
  if (path.includes('//') || path.endsWith('/')) return false
  if (posix.normalize(path) !== path) return false
  const segments = path.split('/')
  for (const segment of segments) {
    if (segment === '' || segment === '.' || segment === '..') return false
    const lower = segment.toLowerCase()
    if (lower === '.git' || lower === 'agents.md' || lower === 'claude.md') return false
    if (/[\u0000-\u001f\u007f]/u.test(segment)) return false
  }
  return true
}

/**
 * Validate a note path and reject unsafe paths.
 * @param path - untrusted note path.
 * @returns the validated, unchanged repository-relative path.
 * @throws {@link MemoryError} `MEMORY_INVALID_PATH` for an unsafe path.
 */
export function assertValidNotePath(path: unknown): string {
  if (typeof path !== 'string' || !isValidNotePath(path)) invalidPath()
  return path
}

/**
 * Whether a validated path is under the reserved `system/` namespace.
 * @param path - validated memory note path.
 * @returns true when baseline projection includes the note body.
 */
export function isSystemNotePath(path: string): boolean {
  return path.startsWith('system/')
}

/**
 * Parse and validate complete Markdown note text with YAML frontmatter that
 * carries a non-empty string `description`.
 * @param content - candidate complete note text.
 * @returns the parsed description, body, and raw text.
 * @throws {@link MemoryError} `MEMORY_INVALID_NOTE` for malformed frontmatter or a missing description.
 */
export function parseNote(content: string): NoteContentCheck {
  if (!content.startsWith('---')) {
    throw new MemoryError('memory note is missing YAML frontmatter', 'MEMORY_INVALID_NOTE')
  }
  const lines = content.split(/\r?\n/)
  if (lines[0] !== '---') {
    throw new MemoryError('memory note is missing a frontmatter opening delimiter', 'MEMORY_INVALID_NOTE')
  }
  const close = lines.findIndex((line, index) => index > 0 && line === '---')
  if (close < 0) {
    throw new MemoryError('memory note frontmatter has no closing delimiter', 'MEMORY_INVALID_NOTE')
  }
  const yamlText = lines.slice(1, close).join('\n')
  if (yamlText.trim() === '') {
    throw new MemoryError('memory note frontmatter is empty', 'MEMORY_INVALID_NOTE')
  }
  let parsed: unknown
  try {
    const document = parseDocument(yamlText, { uniqueKeys: true, strict: true })
    if (document.errors.length > 0) {
      throw new MemoryError('memory note frontmatter is not valid YAML', 'MEMORY_INVALID_NOTE')
    }
    parsed = document.toJS()
  } catch (error) {
    if (error instanceof MemoryError) throw error
    throw new MemoryError('memory note frontmatter is not valid YAML', 'MEMORY_INVALID_NOTE')
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new MemoryError('memory note frontmatter must be a YAML mapping', 'MEMORY_INVALID_NOTE')
  }
  const description = (parsed as Record<string, unknown>)[DESCRIPTION_KEY]
  if (typeof description !== 'string' || description.trim() === '') {
    throw new MemoryError('memory note frontmatter requires a non-empty string description', 'MEMORY_INVALID_NOTE')
  }
  return {
    description: description.trim(),
    body: lines.slice(close + 1).join('\n'),
  }
}

/**
 * Parse one stored note at a validated path.
 * @param path - validated path.
 * @param raw - complete stored note text.
 * @returns the parsed note.
 */
export function parseStoredNote(path: string, raw: string): MemoryNote {
  const parsed = parseNote(raw)
  return { path, description: parsed.description, body: parsed.body, raw }
}

/**
 * Normalize a description for one-line model-facing headings.
 * @param description - parsed description.
 * @returns whitespace-collapsed description.
 */
export function displayDescription(description: string): string {
  return description.replace(/\s+/gu, ' ').trim()
}
