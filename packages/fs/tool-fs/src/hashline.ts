/**
 * Hash-anchored line edit primitives: per-line content hashes, `LINE#HASH`
 * reference validation with stale-line remapping, edit normalization, ordering,
 * deduplication, overlap detection, autocorrection, and BOM/CRLF preservation.
 * @module @deepseek-ai/dsh-tool-fs/hashline
 */

import { HarnessError } from '@deepseek-ai/dsh-llm'
import { assertNever } from '@deepseek-ai/dsh-util-values'

/** Characters used for each nibble of a two-character line hash. */
export const NIBBLE_STR = 'ZPMQVRWSNKTXJBYH'

/** Mapping of every byte value to its two-character line hash. */
export const HASHLINE_DICT = Array.from({ length: 256 }, (_, index) => {
  const high = index >>> 4
  const low = index & 0x0f
  return `${NIBBLE_STR[high] as string}${NIBBLE_STR[low] as string}`
})

/** Valid `LINE#HASH` reference pattern. */
export const HASHLINE_REF_PATTERN = /^([0-9]+)#([ZPMQVRWSNKTXJBYH]{2})$/

/** Closed set of hash-anchored edit failure codes. */
export const HASHLINE_ERROR_CODES = [
  'HASHLINE_MISMATCH',
  'HASHLINE_INVALID_REF',
  'HASHLINE_INVALID_EDIT',
  'HASHLINE_OVERLAP',
  'HASHLINE_NO_CHANGES',
] as const

/** One hash-anchored edit failure code. */
export type HashlineErrorCode = typeof HASHLINE_ERROR_CODES[number]

/** Typed failure raised while preparing or validating hash-anchored edits. */
export class HashlineError extends HarnessError {
  override readonly code: HashlineErrorCode

  /**
   * @param message - model-facing explanation.
   * @param code - stable machine-routable failure code.
   * @param options - standard error chaining.
   */
  constructor(message: string, code: HashlineErrorCode, options?: ErrorOptions) {
    super(message, code, options)
    this.name = 'HashlineError'
    this.code = code
  }
}

/**
 * Edit operation accepted by `hashline_edit`: all operations reference the
 * original file snapshot; the engine applies them bottom-up.
 */
export type HashlineOp = 'replace' | 'append' | 'prepend'

/** Tool-shaped edit operation before normalization. */
export interface RawHashlineEdit {
  op?: HashlineOp
  pos?: string
  end?: string
  lines?: string | string[] | null
}

/** Replace one anchored line or an inclusive anchored range. */
export interface ReplaceEdit {
  op: 'replace'
  pos: string
  end?: string
  lines: string | string[]
}

/** Insert lines after an anchor, or at EOF without one. */
export interface AppendEdit {
  op: 'append'
  pos?: string
  lines: string | string[]
}

/** Insert lines before an anchor, or at BOF without one. */
export interface PrependEdit {
  op: 'prepend'
  pos?: string
  lines: string | string[]
}

/** Normalized hash-anchored edit operation. */
export type HashlineEdit = ReplaceEdit | AppendEdit | PrependEdit

/** Parsed `LINE#HASH` reference. */
export interface LineRef {
  /** 1-based line number. */
  line: number
  /** Two-character content hash. */
  hash: string
}

/** File text with its original BOM and line-ending envelope detached. */
export interface FileTextEnvelope {
  /** LF-normalized content without a leading BOM. */
  content: string
  /** Whether the original text began with a UTF-8 BOM. */
  hadBom: boolean
  /** Line-ending style detected in the original text. */
  lineEnding: '\n' | '\r\n'
}

/** Result of applying a batch of hash-anchored edits. */
export interface HashlineApplyReport {
  /** LF-normalized content after all operations. */
  content: string
  /** Operations whose result equaled the content before they ran. */
  noopEdits: number
  /** Duplicate operations removed before applying. */
  deduplicatedEdits: number
}

const SIGNIFICANT_TEXT = /[\p{L}\p{N}]/u
const HASH_REF_EXTRACT = /([0-9]+#[ZPMQVRWSNKTXJBYH]{2})/
const HASH_PREFIX_RE = /^\s*(?:>>>|>>)?\s*\d+\s*#\s*[ZPMQVRWSNKTXJBYH]{2}\|/
const DIFF_PLUS_RE = /^[+](?![+])/
const MISMATCH_CONTEXT = 2

const ENCODER = new TextEncoder()
const PRIME32_1 = 0x9e3779b1
const PRIME32_2 = 0x85ebca77
const PRIME32_3 = 0xc2b2ae3d
const PRIME32_4 = 0x27d4eb2f
const PRIME32_5 = 0x165667b1

function rotateLeft32(value: number, bits: number): number {
  return ((value << bits) | (value >>> (32 - bits))) >>> 0
}

function readUint32LittleEndian(input: Uint8Array, offset: number): number {
  return (
    ((input[offset] ?? 0)
      | ((input[offset + 1] ?? 0) << 8)
      | ((input[offset + 2] ?? 0) << 16)
      | ((input[offset + 3] ?? 0) << 24)) >>> 0
  )
}

function round32(accumulator: number, value: number): number {
  const added = (accumulator + Math.imul(value, PRIME32_2)) >>> 0
  return Math.imul(rotateLeft32(added, 13), PRIME32_1) >>> 0
}

/**
 * Compute the 32-bit xxHash of a string's UTF-8 bytes.
 * @param input - text to hash.
 * @param seed - 32-bit seed.
 * @returns unsigned 32-bit hash.
 */
export function hashXxh32(input: string, seed: number): number {
  const bytes = ENCODER.encode(input)
  const length = bytes.length
  let offset = 0
  let hash: number

  if (length >= 16) {
    const limit = length - 16
    let value1 = (seed + PRIME32_1 + PRIME32_2) >>> 0
    let value2 = (seed + PRIME32_2) >>> 0
    let value3 = seed >>> 0
    let value4 = (seed - PRIME32_1) >>> 0
    while (offset <= limit) {
      value1 = round32(value1, readUint32LittleEndian(bytes, offset))
      offset += 4
      value2 = round32(value2, readUint32LittleEndian(bytes, offset))
      offset += 4
      value3 = round32(value3, readUint32LittleEndian(bytes, offset))
      offset += 4
      value4 = round32(value4, readUint32LittleEndian(bytes, offset))
      offset += 4
    }
    hash = (rotateLeft32(value1, 1) + rotateLeft32(value2, 7)) >>> 0
    hash = (hash + rotateLeft32(value3, 12)) >>> 0
    hash = (hash + rotateLeft32(value4, 18)) >>> 0
  } else {
    hash = (seed + PRIME32_5) >>> 0
  }

  hash = (hash + length) >>> 0
  while (offset + 4 <= length) {
    hash = (hash + Math.imul(readUint32LittleEndian(bytes, offset), PRIME32_3)) >>> 0
    hash = Math.imul(rotateLeft32(hash, 17), PRIME32_4) >>> 0
    offset += 4
  }
  while (offset < length) {
    hash = (hash + Math.imul(bytes[offset] ?? 0, PRIME32_5)) >>> 0
    hash = Math.imul(rotateLeft32(hash, 11), PRIME32_1) >>> 0
    offset += 1
  }

  hash = (hash ^ (hash >>> 15)) >>> 0
  hash = Math.imul(hash, PRIME32_2) >>> 0
  hash = (hash ^ (hash >>> 13)) >>> 0
  hash = Math.imul(hash, PRIME32_3) >>> 0
  return (hash ^ (hash >>> 16)) >>> 0
}

function computeNormalizedLineHash(lineNumber: number, normalized: string): string {
  const seed = SIGNIFICANT_TEXT.test(normalized) ? 0 : lineNumber
  return HASHLINE_DICT[hashXxh32(normalized, seed) % 256] as string
}

/**
 * Compute the two-character hash for one line.
 * @param lineNumber - 1-based line number used as the seed for whitespace-only lines.
 * @param content - raw line content, with or without a trailing carriage return.
 * @returns two-character hash from the anchor alphabet.
 */
export function computeLineHash(lineNumber: number, content: string): string {
  return computeNormalizedLineHash(lineNumber, content.replace(/\r/g, '').trimEnd())
}

/**
 * Compute the legacy all-whitespace-stripped line hash accepted for validation compatibility.
 * @param lineNumber - 1-based line number.
 * @param content - raw line content.
 * @returns two-character hash.
 */
export function computeLegacyLineHash(lineNumber: number, content: string): string {
  return computeNormalizedLineHash(lineNumber, content.replace(/\r/g, '').replace(/\s+/g, ''))
}

/**
 * Format one line as `LINE#HASH|content`.
 * @param lineNumber - 1-based line number.
 * @param content - line content.
 * @returns hash-annotated line text.
 */
export function formatHashLine(lineNumber: number, content: string): string {
  return `${lineNumber}#${computeLineHash(lineNumber, content)}|${content}`
}

/**
 * Normalize a model-supplied line reference: trim markers, spaces around `#`,
 * trailing `|content`, and surrounding prose.
 * @param ref - raw line reference.
 * @returns normalized reference or the trimmed original.
 */
export function normalizeLineRef(ref: string): string {
  let trimmed = ref.trim()
  trimmed = trimmed.replace(/^(?:>>>|[+-])\s*/, '')
  trimmed = trimmed.replace(/\s*#\s*/, '#')
  trimmed = trimmed.replace(/\|.*$/, '')
  trimmed = trimmed.trim()
  if (HASHLINE_REF_PATTERN.test(trimmed)) return trimmed
  const extracted = HASH_REF_EXTRACT.exec(trimmed)
  return extracted === null ? ref.trim() : extracted[1] as string
}

/**
 * Parse a `LINE#HASH` reference.
 * @param ref - raw or normalized line reference.
 * @returns line number and hash.
 * @throws HashlineError `HASHLINE_INVALID_REF` for malformed references.
 */
export function parseLineRef(ref: string): LineRef {
  const normalized = normalizeLineRef(ref)
  const match = HASHLINE_REF_PATTERN.exec(normalized)
  if (match !== null) {
    return {
      line: Number.parseInt(match[1] as string, 10),
      hash: match[2] as string,
    }
  }
  const hashIndex = normalized.indexOf('#')
  if (hashIndex > 0) {
    const prefix = normalized.slice(0, hashIndex)
    const suffix = normalized.slice(hashIndex + 1)
    if (!/^\d+$/.test(prefix) && /^[ZPMQVRWSNKTXJBYH]{2}$/.test(suffix)) {
      throw new HashlineError(
        `Invalid line reference: "${ref}". "${prefix}" is not a line number. Use the actual line number from the read output.`,
        'HASHLINE_INVALID_REF',
      )
    }
  }
  throw new HashlineError(
    `Invalid line reference format: "${ref}". Expected format: "{line_number}#{hash_id}".`,
    'HASHLINE_INVALID_REF',
  )
}

function isCompatibleLineHash(line: number, content: string, hash: string): boolean {
  return computeLineHash(line, content) === hash || computeLegacyLineHash(line, content) === hash
}

interface HashMismatch {
  line: number
  expected: string
}

/** Stale-anchor failure: identifies changed lines and shows remapped anchors for recovery. */
export class HashlineMismatchError extends HashlineError {
  /** Expected anchors that did not match, in first-seen order. */
  readonly mismatches: readonly HashMismatch[]
  /** Current file lines the anchors were compared against. */
  readonly fileLines: readonly string[]
  /** Mapping from stale `LINE#HASH` references to their current anchors. */
  readonly remaps: ReadonlyMap<string, string>

  /**
   * @param mismatches - stale references with their expected hashes.
   * @param fileLines - current file lines.
   */
  constructor(mismatches: HashMismatch[], fileLines: string[]) {
    super(HashlineMismatchError.formatMessage(mismatches, fileLines), 'HASHLINE_MISMATCH')
    this.name = 'HashlineMismatchError'
    this.mismatches = mismatches
    this.fileLines = fileLines
    const remaps = new Map<string, string>()
    for (const mismatch of mismatches) {
      const actual = computeLineHash(mismatch.line, fileLines[mismatch.line - 1] ?? '')
      remaps.set(`${mismatch.line}#${mismatch.expected}`, `${mismatch.line}#${actual}`)
    }
    this.remaps = remaps
  }

  /**
   * Render a compact snippet around every mismatched line with current anchors.
   * @param mismatches - stale references.
   * @param fileLines - current file lines.
   * @returns model-facing mismatch context using `>>>` for changed lines.
   */
  static formatMessage(mismatches: HashMismatch[], fileLines: string[]): string {
    const mismatchByLine = new Map<number, HashMismatch>()
    for (const mismatch of mismatches) mismatchByLine.set(mismatch.line, mismatch)
    const displayLines = new Set<number>()
    for (const mismatch of mismatches) {
      const low = Math.max(1, mismatch.line - MISMATCH_CONTEXT)
      const high = Math.min(fileLines.length, mismatch.line + MISMATCH_CONTEXT)
      for (let line = low; line <= high; line += 1) displayLines.add(line)
    }
    const sortedLines = [...displayLines].sort((a, b) => a - b)
    const output = [
      `${mismatches.length > 1 ? `${mismatches.length} lines have changed` : '1 line has changed'} since last read. `
        + 'Use updated {line_number}#{hash_id} references below (>>> marks changed lines).',
      '',
    ]
    let previousLine = -1
    for (const line of sortedLines) {
      if (previousLine !== -1 && line > previousLine + 1) output.push('    ...')
      previousLine = line
      const content = fileLines[line - 1] ?? ''
      const hash = computeLineHash(line, content)
      const prefix = `${line}#${hash}|${content}`
      output.push(mismatchByLine.has(line) ? `>>> ${prefix}` : `    ${prefix}`)
    }
    return output.join('\n')
  }
}

function suggestLineForHash(ref: string, lines: string[]): string | null {
  const hashMatch = /#([ZPMQVRWSNKTXJBYH]{2})$/.exec(ref.trim())
  if (hashMatch === null) return null
  const hash = hashMatch[1] as string
  for (let index = 0; index < lines.length; index += 1) {
    if (isCompatibleLineHash(index + 1, lines[index] as string, hash)) {
      return `Did you mean "${index + 1}#${computeLineHash(index + 1, lines[index] as string)}"?`
    }
  }
  return null
}

function parseLineRefWithHint(ref: string, lines: string[]): LineRef {
  try {
    return parseLineRef(ref)
  } catch (error: unknown) {
    const hint = suggestLineForHash(ref, lines)
    if (hint !== null && error instanceof Error) {
      throw new HashlineError(`${error.message} ${hint}`, 'HASHLINE_INVALID_REF', { cause: error })
    }
    throw error
  }
}

/**
 * Validate one line reference against current file lines, including hash equality.
 * @param lines - current file lines.
 * @param ref - line reference to validate.
 * @throws HashlineError `HASHLINE_INVALID_REF` or `HashlineMismatchError`.
 */
export function validateLineRef(lines: string[], ref: string): void {
  const { line, hash } = parseLineRefWithHint(ref, lines)
  if (line < 1 || line > lines.length) {
    throw new HashlineError(`Line number ${line} out of bounds. File has ${lines.length} lines.`, 'HASHLINE_INVALID_REF')
  }
  const content = lines[line - 1] as string
  if (!isCompatibleLineHash(line, content, hash)) {
    throw new HashlineMismatchError([{ line, expected: hash }], lines)
  }
}

/**
 * Validate every line reference, reporting all stale anchors in one mismatch error.
 * @param lines - current file lines.
 * @param refs - line references to validate.
 * @throws HashlineError `HASHLINE_INVALID_REF` or `HashlineMismatchError`.
 */
export function validateLineRefs(lines: string[], refs: string[]): void {
  const mismatches: HashMismatch[] = []
  for (const ref of refs) {
    const { line, hash } = parseLineRefWithHint(ref, lines)
    if (line < 1 || line > lines.length) {
      throw new HashlineError(`Line number ${line} out of bounds (file has ${lines.length} lines)`, 'HASHLINE_INVALID_REF')
    }
    const content = lines[line - 1] as string
    if (!isCompatibleLineHash(line, content, hash)) mismatches.push({ line, expected: hash })
  }
  if (mismatches.length > 0) throw new HashlineMismatchError(mismatches, lines)
}

function normalizeAnchor(value: string | undefined): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

function requireLines(edit: RawHashlineEdit, index: number): string | string[] {
  if (edit.lines === undefined) {
    throw new HashlineError(`Edit ${index}: lines is required for ${edit.op ?? 'unknown'}`, 'HASHLINE_INVALID_EDIT')
  }
  return edit.lines === null ? [] : edit.lines
}

/**
 * Normalize tool-shaped edits into the closed replace/append/prepend union.
 * @param rawEdits - model-supplied operations.
 * @returns normalized operations.
 * @throws HashlineError `HASHLINE_INVALID_EDIT` for unknown ops, missing anchors, or missing lines.
 */
export function normalizeHashlineEdits(rawEdits: readonly RawHashlineEdit[]): HashlineEdit[] {
  return rawEdits.map((rawEdit, index): HashlineEdit => {
    const edit = rawEdit
    switch (edit.op) {
      case 'replace': {
        const pos = normalizeAnchor(edit.pos)
        const end = normalizeAnchor(edit.end)
        const anchor = pos ?? end
        if (anchor === undefined) {
          throw new HashlineError(`Edit ${index}: replace requires at least one anchor line reference (pos or end)`, 'HASHLINE_INVALID_EDIT')
        }
        const lines = requireLines(edit, index)
        return end === undefined ? { op: 'replace', pos: anchor, lines } : { op: 'replace', pos: anchor, end, lines }
      }
      case 'append': {
        const anchor = normalizeAnchor(edit.pos) ?? normalizeAnchor(edit.end)
        const lines = requireLines(edit, index)
        return anchor === undefined ? { op: 'append', lines } : { op: 'append', pos: anchor, lines }
      }
      case 'prepend': {
        const anchor = normalizeAnchor(edit.pos) ?? normalizeAnchor(edit.end)
        const lines = requireLines(edit, index)
        return anchor === undefined ? { op: 'prepend', lines } : { op: 'prepend', pos: anchor, lines }
      }
      default:
        throw new HashlineError(
          `Edit ${index}: unsupported op "${String(edit.op)}". Use replace, append, or prepend with pos/end/lines.`,
          'HASHLINE_INVALID_EDIT',
        )
    }
  })
}

/**
 * Return the line used to sort one operation bottom-up.
 * @param edit - normalized edit.
 * @returns 1-based anchor line, or negative/infinite for unanchored append/prepend.
 */
export function getEditLineNumber(edit: HashlineEdit): number {
  switch (edit.op) {
    case 'replace': return parseLineRef(edit.end ?? edit.pos).line
    case 'append':
    case 'prepend': return edit.pos === undefined ? Number.NEGATIVE_INFINITY : parseLineRef(edit.pos).line
    default: return assertNever(edit, 'HashlineEdit')
  }
}

/**
 * Collect every line reference an edit carries.
 * @param edits - normalized edits.
 * @returns line references in edit order.
 */
export function collectLineRefs(edits: readonly HashlineEdit[]): string[] {
  return edits.flatMap((edit) => {
    switch (edit.op) {
      case 'replace': return edit.end === undefined ? [edit.pos] : [edit.pos, edit.end]
      case 'append':
      case 'prepend': return edit.pos === undefined ? [] : [edit.pos]
      default: return assertNever(edit, 'HashlineEdit')
    }
  })
}

/**
 * Detect overlapping range replacements.
 * @param edits - normalized edits.
 * @returns a model-facing overlap description, or null when ranges do not overlap.
 */
export function detectOverlappingRanges(edits: readonly HashlineEdit[]): string | null {
  const ranges: { start: number; end: number; index: number }[] = []
  for (const [index, edit] of edits.entries()) {
    if (edit.op !== 'replace' || edit.end === undefined) continue
    ranges.push({ start: parseLineRef(edit.pos).line, end: parseLineRef(edit.end).line, index })
  }
  if (ranges.length < 2) return null
  ranges.sort((a, b) => a.start - b.start || a.end - b.end)
  for (let index = 1; index < ranges.length; index += 1) {
    const previous = ranges[index - 1] as { start: number; end: number; index: number }
    const current = ranges[index] as { start: number; end: number; index: number }
    if (current.start <= previous.end) {
      return `Overlapping range edits detected: edit ${previous.index + 1} (lines ${previous.start}-${previous.end}) `
        + `overlaps with edit ${current.index + 1} (lines ${current.start}-${current.end}). Use pos-only replace for single-line edits.`
    }
  }
  return null
}

function stripLinePrefixes(lines: string[]): string[] {
  let hashPrefixCount = 0
  let diffPlusCount = 0
  let nonEmpty = 0
  for (const line of lines) {
    if (line.length === 0) continue
    nonEmpty += 1
    if (HASH_PREFIX_RE.test(line)) hashPrefixCount += 1
    if (DIFF_PLUS_RE.test(line)) diffPlusCount += 1
  }
  if (nonEmpty === 0) return lines
  const stripHash = hashPrefixCount > 0 && hashPrefixCount >= nonEmpty * 0.5
  const stripPlus = !stripHash && diffPlusCount > 0 && diffPlusCount >= nonEmpty * 0.5
  if (!stripHash && !stripPlus) return lines
  return lines.map(line => stripHash ? line.replace(HASH_PREFIX_RE, '') : stripPlus ? line.replace(DIFF_PLUS_RE, '') : line)
}

/**
 * Split replacement content into lines and strip copied anchor or diff-prefix noise.
 * @param input - string or line array.
 * @returns replacement lines.
 */
export function toNewLines(input: string | string[]): string[] {
  return stripLinePrefixes(Array.isArray(input) ? input : input.split('\n'))
}

function leadingWhitespace(text: string): string {
  const match = /^\s*/.exec(text)
  return match === null ? '' : match[0]
}

function equalsIgnoringWhitespace(a: string, b: string): boolean {
  return a === b || a.replace(/\s+/g, '') === b.replace(/\s+/g, '')
}

function restoreLeadingIndent(templateLine: string, line: string): string {
  if (line.length === 0) return line
  const indent = leadingWhitespace(templateLine)
  if (indent.length === 0 || leadingWhitespace(line).length > 0) return line
  return templateLine.trim() === line.trim() ? line : `${indent}${line}`
}

function stripInsertAnchorEcho(anchorLine: string, newLines: string[]): string[] {
  if (newLines.length > 0 && equalsIgnoringWhitespace(newLines[0] as string, anchorLine)) return newLines.slice(1)
  return newLines
}

function stripInsertBeforeEcho(anchorLine: string, newLines: string[]): string[] {
  if (newLines.length > 1 && equalsIgnoringWhitespace(newLines[newLines.length - 1] as string, anchorLine)) {
    return newLines.slice(0, -1)
  }
  return newLines
}

function stripRangeBoundaryEcho(lines: string[], startLine: number, endLine: number, newLines: string[]): string[] {
  const replacedCount = endLine - startLine + 1
  if (newLines.length <= 1 || newLines.length <= replacedCount) return newLines
  let out = newLines
  if (startLine > 1 && out[0] === lines[startLine - 2]) out = out.slice(1)
  if (endLine < lines.length && out.length > 0 && out[out.length - 1] === lines[endLine]) out = out.slice(0, -1)
  return out
}

function stripAllWhitespace(text: string): string {
  return text.replace(/\s+/g, '')
}

function stripTrailingContinuationTokens(text: string): string {
  return text.replace(/(?:&&|\|\||\?\?|\?|:|=|,|\+|-|\*|\/|\.|\()\s*$/u, '')
}

function stripMergeOperatorChars(text: string): string {
  return text.replace(/[|&?]/g, '')
}

function restoreOldWrappedLines(originalLines: string[], replacementLines: string[]): string[] {
  if (originalLines.length === 0 || replacementLines.length < 2) return replacementLines
  const canonicalToOriginal = new Map<string, { line: string; count: number }>()
  for (const line of originalLines) {
    const canonical = stripAllWhitespace(line)
    const existing = canonicalToOriginal.get(canonical)
    if (existing) existing.count += 1
    else canonicalToOriginal.set(canonical, { line, count: 1 })
  }
  const candidates: { start: number; len: number; replacement: string; canonical: string }[] = []
  for (let start = 0; start < replacementLines.length; start += 1) {
    for (let len = 2; len <= 10 && start + len <= replacementLines.length; len += 1) {
      const span = replacementLines.slice(start, start + len)
      if (span.some(line => line.trim().length === 0)) continue
      const canonicalSpan = stripAllWhitespace(span.join(''))
      const original = canonicalToOriginal.get(canonicalSpan)
      if (original && original.count === 1 && canonicalSpan.length >= 6) {
        candidates.push({ start, len, replacement: original.line, canonical: canonicalSpan })
      }
    }
  }
  if (candidates.length === 0) return replacementLines
  const canonicalCounts = new Map<string, number>()
  for (const candidate of candidates) {
    canonicalCounts.set(candidate.canonical, (canonicalCounts.get(candidate.canonical) ?? 0) + 1)
  }
  const unique = candidates.filter(candidate => canonicalCounts.get(candidate.canonical) === 1)
  if (unique.length === 0) return replacementLines
  unique.sort((a, b) => b.start - a.start)
  const corrected = [...replacementLines]
  for (const candidate of unique) corrected.splice(candidate.start, candidate.len, candidate.replacement)
  return corrected
}

function maybeExpandSingleLineMerge(originalLines: string[], replacementLines: string[]): string[] {
  if (replacementLines.length !== 1 || originalLines.length <= 1) return replacementLines
  const merged = replacementLines[0] as string
  const parts = originalLines.map(line => line.trim()).filter(line => line.length > 0)
  if (parts.length !== originalLines.length) return replacementLines
  const indices: number[] = []
  let offset = 0
  let orderedMatch = true
  for (const part of parts) {
    let index = merged.indexOf(part, offset)
    let matchedLength = part.length
    if (index === -1) {
      const stripped = stripTrailingContinuationTokens(part)
      if (stripped !== part) {
        index = merged.indexOf(stripped, offset)
        if (index !== -1) matchedLength = stripped.length
      }
    }
    if (index === -1) {
      const segment = merged.slice(offset)
      const fuzzyIndex = stripMergeOperatorChars(segment).indexOf(stripMergeOperatorChars(part))
      if (fuzzyIndex !== -1) {
        let strippedPosition = 0
        let originalPosition = 0
        while (strippedPosition < fuzzyIndex && originalPosition < segment.length) {
          if (!/[|&?]/.test(segment[originalPosition] as string)) strippedPosition += 1
          originalPosition += 1
        }
        index = offset + originalPosition
        matchedLength = part.length
      }
    }
    if (index === -1) {
      orderedMatch = false
      break
    }
    indices.push(index)
    offset = index + matchedLength
  }
  const expanded: string[] = []
  if (orderedMatch) {
    for (let position = 0; position < indices.length; position += 1) {
      const start = indices[position] as number
      const end = position + 1 < indices.length ? indices[position + 1] as number : merged.length
      const candidate = merged.slice(start, end).trim()
      if (candidate.length === 0) {
        orderedMatch = false
        break
      }
      expanded.push(candidate)
    }
  }
  if (orderedMatch && expanded.length === originalLines.length) return expanded
  const semicolonSplit = merged
    .split(/;\s+/)
    .map((line, index, all) => index < all.length - 1 && !line.endsWith(';') ? `${line};` : line)
    .map(line => line.trim())
    .filter(line => line.length > 0)
  return semicolonSplit.length === originalLines.length ? semicolonSplit : replacementLines
}

function restoreIndentForPairedReplacement(originalLines: string[], replacementLines: string[]): string[] {
  if (originalLines.length !== replacementLines.length) return replacementLines
  return replacementLines.map((line, index) => {
    if (line.length === 0 || leadingWhitespace(line).length > 0) return line
    const indent = leadingWhitespace(originalLines[index] as string)
    if (indent.length === 0 || (originalLines[index] as string).trim() === line.trim()) return line
    return `${indent}${line}`
  })
}

function autocorrectReplacementLines(originalLines: string[], replacementLines: string[]): string[] {
  let next = replacementLines
  next = maybeExpandSingleLineMerge(originalLines, next)
  next = restoreOldWrappedLines(originalLines, next)
  next = restoreIndentForPairedReplacement(originalLines, next)
  return next
}

function arraysEqual(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((line, index) => line === right[index])
}

function applySetLine(lines: string[], anchor: string, newText: string | string[], skipValidation = false): string[] {
  if (!skipValidation) validateLineRef(lines, anchor)
  const { line } = parseLineRef(anchor)
  const result = [...lines]
  const originalLine = lines[line - 1] ?? ''
  const corrected = autocorrectReplacementLines([originalLine], toNewLines(newText))
  const replacement = corrected.map((entry, index) => index === 0 ? restoreLeadingIndent(originalLine, entry) : entry)
  result.splice(line - 1, 1, ...replacement)
  return result
}

function applyReplaceLines(
  lines: string[],
  startAnchor: string,
  endAnchor: string,
  newText: string | string[],
  skipValidation = false,
): string[] {
  if (!skipValidation) {
    validateLineRef(lines, startAnchor)
    validateLineRef(lines, endAnchor)
  }
  const startLine = parseLineRef(startAnchor).line
  const endLine = parseLineRef(endAnchor).line
  if (startLine > endLine) {
    throw new HashlineError(`Invalid range: start line ${startLine} cannot be greater than end line ${endLine}`, 'HASHLINE_INVALID_EDIT')
  }
  const result = [...lines]
  const originalRange = lines.slice(startLine - 1, endLine)
  const stripped = stripRangeBoundaryEcho(lines, startLine, endLine, toNewLines(newText))
  const corrected = autocorrectReplacementLines(originalRange, stripped)
  const restored = corrected.map((entry, index) => index === 0 ? restoreLeadingIndent(lines[startLine - 1] ?? '', entry) : entry)
  result.splice(startLine - 1, endLine - startLine + 1, ...restored)
  return result
}

function applyInsertAfter(lines: string[], anchor: string, text: string | string[], skipValidation = false): string[] {
  if (!skipValidation) validateLineRef(lines, anchor)
  const { line } = parseLineRef(anchor)
  const result = [...lines]
  const newLines = stripInsertAnchorEcho(lines[line - 1] as string, toNewLines(text))
  if (newLines.length === 0) throw new HashlineError(`append (anchored) requires non-empty text for ${anchor}`, 'HASHLINE_INVALID_EDIT')
  result.splice(line, 0, ...newLines)
  return result
}

function applyInsertBefore(lines: string[], anchor: string, text: string | string[], skipValidation = false): string[] {
  if (!skipValidation) validateLineRef(lines, anchor)
  const { line } = parseLineRef(anchor)
  const result = [...lines]
  const newLines = stripInsertBeforeEcho(lines[line - 1] as string, toNewLines(text))
  if (newLines.length === 0) throw new HashlineError(`prepend (anchored) requires non-empty text for ${anchor}`, 'HASHLINE_INVALID_EDIT')
  result.splice(line - 1, 0, ...newLines)
  return result
}

function applyAppend(lines: string[], text: string | string[]): string[] {
  const normalized = toNewLines(text)
  if (normalized.length === 0) throw new HashlineError('append requires non-empty text', 'HASHLINE_INVALID_EDIT')
  if (lines.length === 1 && lines[0] === '') return [...normalized]
  return [...lines, ...normalized]
}

function applyPrepend(lines: string[], text: string | string[]): string[] {
  const normalized = toNewLines(text)
  if (normalized.length === 0) throw new HashlineError('prepend requires non-empty text', 'HASHLINE_INVALID_EDIT')
  if (lines.length === 1 && lines[0] === '') return [...normalized]
  return [...normalized, ...lines]
}

function dedupeEdits(edits: HashlineEdit[]): { edits: HashlineEdit[]; deduplicatedEdits: number } {
  const seen = new Set<string>()
  const deduped: HashlineEdit[] = []
  let deduplicatedEdits = 0
  for (const edit of edits) {
    const anchor = (value: string | undefined): string => value === undefined ? '' : normalizeLineRef(value)
    const payload = toNewLines(edit.lines).join('\n')
    const key = edit.op === 'replace'
      ? `replace|${anchor(edit.pos)}|${anchor(edit.end)}|${payload}`
      : `${edit.op}|${anchor(edit.pos)}|${payload}`
    if (seen.has(key)) {
      deduplicatedEdits += 1
      continue
    }
    seen.add(key)
    deduped.push(edit)
  }
  return { edits: deduped, deduplicatedEdits }
}

/**
 * Apply normalized edits to LF-normalized file content. All anchors reference
 * the original snapshot; operations run bottom-up in one pass.
 * @param content - LF-normalized content.
 * @param edits - normalized edits.
 * @returns resulting content and no-op/deduplication counts.
 * @throws HashlineError or HashlineMismatchError for invalid or stale anchors and overlapping ranges.
 */
export function applyHashlineEditsWithReport(content: string, edits: HashlineEdit[]): HashlineApplyReport {
  if (edits.length === 0) return { content, noopEdits: 0, deduplicatedEdits: 0 }
  const dedupeResult = dedupeEdits(edits)
  const precedence: Record<HashlineOp, number> = { append: 0, replace: 1, prepend: 2 }
  const sorted = [...dedupeResult.edits].sort((a, b) => {
    const lineDifference = getEditLineNumber(b) - getEditLineNumber(a)
    return lineDifference !== 0 ? lineDifference : precedence[a.op] - precedence[b.op]
  })
  let lines = content.length === 0 ? [] : content.split('\n')
  validateLineRefs(lines, collectLineRefs(sorted))
  const overlap = detectOverlappingRanges(sorted)
  if (overlap !== null) throw new HashlineError(overlap, 'HASHLINE_OVERLAP')
  let noopEdits = 0
  for (const edit of sorted) {
    switch (edit.op) {
      case 'replace': {
        const next = edit.end === undefined
          ? applySetLine(lines, edit.pos, edit.lines, true)
          : applyReplaceLines(lines, edit.pos, edit.end, edit.lines, true)
        if (arraysEqual(next, lines)) {
          noopEdits += 1
        } else {
          lines = next
        }
        break
      }
      case 'append': {
        const next = edit.pos === undefined ? applyAppend(lines, edit.lines) : applyInsertAfter(lines, edit.pos, edit.lines, true)
        if (arraysEqual(next, lines)) noopEdits += 1
        else lines = next
        break
      }
      case 'prepend': {
        const next = edit.pos === undefined ? applyPrepend(lines, edit.lines) : applyInsertBefore(lines, edit.pos, edit.lines, true)
        if (arraysEqual(next, lines)) noopEdits += 1
        else lines = next
        break
      }
      default:
        assertNever(edit, 'HashlineEdit')
    }
  }
  return { content: lines.join('\n'), noopEdits, deduplicatedEdits: dedupeResult.deduplicatedEdits }
}

function detectLineEnding(content: string): '\n' | '\r\n' {
  const crlfIndex = content.indexOf('\r\n')
  const lfIndex = content.indexOf('\n')
  if (lfIndex === -1 || crlfIndex === -1) return '\n'
  return crlfIndex < lfIndex ? '\r\n' : '\n'
}

/**
 * Detach BOM and line-ending style before hashing so anchors are stable across CRLF files.
 * @param content - raw file content.
 * @returns LF-normalized content and the envelope needed to restore it.
 */
export function canonicalizeFileText(content: string): FileTextEnvelope {
  const hadBom = content.startsWith('\uFEFF')
  const withoutBom = hadBom ? content.slice(1) : content
  return {
    content: withoutBom.replace(/\r\n/g, '\n').replace(/\r/g, '\n'),
    hadBom,
    lineEnding: detectLineEnding(withoutBom),
  }
}

/**
 * Restore the original line-ending style and UTF-8 BOM to LF-normalized content.
 * @param content - LF-normalized content.
 * @param envelope - envelope returned by {@link canonicalizeFileText}.
 * @returns text ready to store.
 */
export function restoreFileText(content: string, envelope: FileTextEnvelope): string {
  const withLineEnding = envelope.lineEnding === '\n' ? content : content.replace(/\n/g, '\r\n')
  return envelope.hadBom ? `\uFEFF${withLineEnding}` : withLineEnding
}
