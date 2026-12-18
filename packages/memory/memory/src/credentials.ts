/**
 * Credential screening and masking for memory paths, note content, and
 * model-bound renderings. Recognized matches never travel in error text.
 *
 * @module @deepseek-ai/dsh-memory/credentials
 */

/** Recognized credential pattern categories, in reporting priority order. */
export const CREDENTIAL_CATEGORIES = [
  'private-key',
  'bearer',
  'prefixed-key',
  'token',
  'key',
  'assignment',
  'whitespace-obfuscated',
] as const

/** One recognized credential pattern category. */
export type CredentialCategory = typeof CREDENTIAL_CATEGORIES[number]

interface CredentialPattern {
  readonly category: CredentialCategory
  readonly pattern: RegExp
  readonly accept?: (match: string) => boolean
}

const PATTERNS: readonly CredentialPattern[] = [
  {
    category: 'private-key',
    pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
  },
  {
    category: 'private-key',
    pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g,
  },
  {
    category: 'bearer',
    pattern: /\bBearer\s+[-\w.~+/]{8,}={0,2}/gi,
  },
  {
    category: 'prefixed-key',
    pattern: new RegExp(`\\b(?:${[
      'sk-[A-Za-z0-9_-]{8,}',
      'gh[pousr]_[A-Za-z0-9]{16,}',
      'github_pat_[A-Za-z0-9_]{20,}',
      'xox[abprs]-[A-Za-z0-9-]{10,}',
      'AKIA[0-9A-Z]{16}',
      'AIza[0-9A-Za-z_-]{20,}',
      'glpat-[A-Za-z0-9_-]{16,}',
      'npm_[A-Za-z0-9]{20,}',
      'pypi-[A-Za-z0-9_-]{16,}',
      'hf_[A-Za-z0-9]{20,}',
      '(?:rk|pk)_live_[A-Za-z0-9]{10,}',
    ].join('|')})\\b`, 'g'),
  },
  {
    category: 'token',
    pattern: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  },
  {
    category: 'key',
    pattern: /(?<![A-Za-z0-9+/=_-])[A-Za-z0-9+/]{32,}={0,2}(?![A-Za-z0-9+/=_-])/g,
    accept: (match) => {
      if (!/[0-9]/.test(match) || !/[A-Za-z]/.test(match)) return false
      // Commit ids are ordinary memory prose, not credentials.
      if (/^[0-9a-fA-F]{40}$/.test(match)) return false
      return true
    },
  },
  {
    category: 'assignment',
    pattern: new RegExp(`\\b(?:${[
      'api[_-]?key',
      'apikey',
      'secret[_-]?key',
      'access[_-]?key',
      'private[_-]?key',
      'client[_-]?secret',
      'auth[_-]?token',
      'access[_-]?token',
      'refresh[_-]?token',
      'password',
      'passwd',
      'pwd',
      'token',
      'secret',
    ].join('|')})\\b\\s*[:=]\\s*["']?[^\\s"',;]{4,}`, 'gi'),
  },
]

interface CredentialSpan {
  readonly category: CredentialCategory
  readonly start: number
  readonly end: number
}

interface NormalizedText {
  readonly text: string
  /** Original UTF-16 start offset indexed by normalized UTF-16 offset. */
  readonly starts: readonly number[]
  /** Original UTF-16 exclusive end offset indexed by normalized UTF-16 offset. */
  readonly ends: readonly number[]
}

/** Whether a code point is a zero-width or bidi-control obscuring character. */
function isZeroWidthCodePoint(codePoint: number): boolean {
  return codePoint === 0x00ad
    || (codePoint >= 0x200b && codePoint <= 0x200f)
    || (codePoint >= 0x202a && codePoint <= 0x202e)
    || codePoint === 0x2060
    || (codePoint >= 0x2061 && codePoint <= 0x2064)
    || (codePoint >= 0x2066 && codePoint <= 0x2069)
    || codePoint === 0xfeff
}

/** Whether a code point is a non-breaking space character. */
function isNonBreakingSpace(codePoint: number): boolean {
  return codePoint === 0x00a0 || codePoint === 0x2007 || codePoint === 0x202f
}

/**
 * Build a view of the text with obscuring characters removed, retaining a map
 * from normalized offsets back to the original UTF-16 range.
 * @param original - untrusted input.
 * @param removeSpaces - also remove ASCII spaces and tabs.
 * @returns normalized text and original offset maps.
 */
function normalize(original: string, removeSpaces: boolean): NormalizedText {
  let text = ''
  const starts: number[] = []
  const ends: number[] = []
  for (let index = 0; index < original.length;) {
    const codePoint = original.codePointAt(index) as number
    const width = codePoint > 0xffff ? 2 : 1
    if (!isZeroWidthCodePoint(codePoint)) {
      const space = isNonBreakingSpace(codePoint)
      const remove = (space || codePoint === 0x20 || codePoint === 0x09) && removeSpaces
      if (!remove) {
        const piece = space ? ' ' : original.slice(index, index + width)
        text += piece
        // Regex match indexes are UTF-16 offsets, so map every emitted code unit
        // (both units of a surrogate pair) back to the original code-point range.
        for (let unit = 0; unit < piece.length; unit += 1) {
          starts.push(index)
          ends.push(index + width)
        }
      }
    }
    index += width
  }
  return { text, starts, ends }
}

/**
 * Collect pattern matches from a normalized view, mapping them to original offsets.
 * @param view - normalized text and offset maps.
 * @returns mapped spans.
 */
function collectSpans(view: NormalizedText): CredentialSpan[] {
  const spans: CredentialSpan[] = []
  for (const candidate of PATTERNS) {
    const expression = new RegExp(candidate.pattern.source, candidate.pattern.flags)
    for (const match of view.text.matchAll(expression)) {
      if (match[0].length === 0) continue
      if (candidate.accept !== undefined && !candidate.accept(match[0])) continue
      const first = match.index
      const last = first + match[0].length - 1
      const start = view.starts[first]
      const end = view.ends[last]
      /* v8 ignore next -- every match index is a retained character of the non-empty view. */
      if (start === undefined || end === undefined) continue
      spans.push({ category: candidate.category, start, end })
    }
  }
  return spans
}

function overlaps(left: CredentialSpan, right: CredentialSpan): boolean {
  return left.start < right.end && right.start < left.end
}

function isWhitespaceObfuscated(original: string, span: CredentialSpan): boolean {
  const chunk = original.slice(span.start, span.end)
  if (!/\s/u.test(chunk)) return false
  const pieces = chunk.split(/\s+/u).filter(piece => piece !== '')
  if (pieces.length < 2 || !pieces.every(piece => piece.length <= 3)) return false
  const before = span.start > 0 ? original.slice(span.start - 1, span.start) : ''
  const after = span.end < original.length ? original.slice(span.end, span.end + 1) : ''
  return !/[A-Za-z0-9_]/u.test(before) && !/[A-Za-z0-9_]/u.test(after)
}

/** Relax word and lookaround boundaries for the space-compacted view; callers validate the mapped original span. */
function relaxWhitespacePattern(source: string): string {
  return source
    .replaceAll('\\b', '')
    .replace(/\(\?<![^)]*\)/gu, '')
    .replace(/\(\?![^)]*\)/gu, '')
}

function collectWhitespaceSpans(view: NormalizedText): CredentialSpan[] {
  const spans: CredentialSpan[] = []
  for (const candidate of PATTERNS) {
    const expression = new RegExp(relaxWhitespacePattern(candidate.pattern.source), candidate.pattern.flags)
    for (const match of view.text.matchAll(expression)) {
      if (match[0].length === 0) continue
      if (candidate.accept !== undefined && !candidate.accept(match[0])) continue
      const start = view.starts[match.index]
      const end = view.ends[match.index + match[0].length - 1]
      /* v8 ignore next -- every match index is a retained character of the non-empty view. */
      if (start === undefined || end === undefined) continue
      spans.push({ category: 'whitespace-obfuscated', start, end })
    }
  }
  return spans
}

/**
 * Locate every recognized credential span in text.
 * @param text - untrusted text.
 * @returns non-overlapping original-offset spans in reading order.
 */
function credentialSpans(text: string): CredentialSpan[] {
  const normalized = normalize(text, false)
  const spans = collectSpans(normalized)
  const compacted = normalize(text, true)
  for (const whitespaceSpan of collectWhitespaceSpans(compacted)) {
    if (!isWhitespaceObfuscated(text, whitespaceSpan)) continue
    if (!spans.some(span => overlaps(span, whitespaceSpan))) spans.push(whitespaceSpan)
  }
  spans.sort((left, right) => left.start - right.start || right.end - left.end)
  return spans
}

/**
 * List the recognized credential pattern categories present in text.
 * The order follows {@link CREDENTIAL_CATEGORIES}; matched text is never returned.
 * @param text - note path, content, or model-bound rendering to screen.
 * @returns distinct recognized pattern categories, empty when none match.
 */
export function credentialCategories(text: string): CredentialCategory[] {
  const found = new Set(credentialSpans(text).map(span => span.category))
  return CREDENTIAL_CATEGORIES.filter(category => found.has(category))
}

/**
 * Replace every recognized credential span with `***`, leaving surrounding
 * prose intact.
 * @param text - text to render toward a model or diagnostic.
 * @returns text with recognized credential material masked.
 */
export function maskCredentials(text: string): string {
  const spans = credentialSpans(text)
  if (spans.length === 0) return text
  const merged: { start: number; end: number }[] = []
  for (const span of spans) {
    const previous = merged.at(-1)
    if (previous !== undefined && span.start <= previous.end) {
      previous.end = Math.max(previous.end, span.end)
    } else {
      merged.push({ start: span.start, end: span.end })
    }
  }
  let output = ''
  let cursor = 0
  for (const span of merged) {
    output += text.slice(cursor, span.start) + '***'
    cursor = span.end
  }
  return output + text.slice(cursor)
}
