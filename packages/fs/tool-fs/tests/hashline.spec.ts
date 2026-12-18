import { describe, expect, it } from 'vitest'
import {
  applyHashlineEditsWithReport,
  canonicalizeFileText,
  computeLegacyLineHash,
  computeLineHash,
  detectOverlappingRanges,
  formatHashLine,
  HashlineError,
  HashlineMismatchError,
  normalizeHashlineEdits,
  parseLineRef,
  restoreFileText,
  validateLineRef,
  validateLineRefs,
} from '../src/hashline.ts'
import type { HashlineEdit } from '../src/hashline.ts'

function anchorFor(lines: string[], line: number): string {
  return `${line}#${computeLineHash(line, lines[line - 1] as string)}`
}

describe('line hashes', () => {
  it('is deterministic and uses the anchor alphabet', () => {
    const hash = computeLineHash(1, 'function hello() {')
    expect(hash).toMatch(/^[ZPMQVRWSNKTXJBYH]{2}$/)
    expect(computeLineHash(1, 'function hello() {')).toBe(hash)
  })

  it('keeps significant lines independent of their line number and seeds punctuation-only lines by number', () => {
    expect(computeLineHash(1, 'function hello() {')).toBe(computeLineHash(9, 'function hello() {'))
    expect(computeLineHash(1, '{}')).not.toBe(computeLineHash(2, '{}'))
    expect(computeLineHash(1, '   ')).not.toBe(computeLineHash(3, '   '))
  })

  it('ignores trailing whitespace and CRLF but not leading indentation', () => {
    expect(computeLineHash(1, 'const x = 1  ')).toBe(computeLineHash(1, 'const x = 1'))
    expect(computeLineHash(1, 'const x = 1\r')).toBe(computeLineHash(1, 'const x = 1'))
    expect(computeLineHash(1, '  return 1')).not.toBe(computeLineHash(1, 'return 1'))
    expect(computeLegacyLineHash(1, '  return 1')).toBe(computeLegacyLineHash(1, 'return 1'))
  })

  it('formats LINE#HASH|content', () => {
    expect(formatHashLine(42, 'const x = 42')).toBe(`42#${computeLineHash(42, 'const x = 42')}|const x = 42`)
  })
})

describe('line references', () => {
  it('parses valid and marker-decorated references', () => {
    expect(parseLineRef('42#VK')).toEqual({ line: 42, hash: 'VK' })
    expect(parseLineRef('>>> 42 # VK|content')).toEqual({ line: 42, hash: 'VK' })
    expect(parseLineRef('LINE42#VK')).toEqual({ line: 42, hash: 'VK' })
  })

  it('rejects malformed or text-prefixed references with guidance', () => {
    expect(() => parseLineRef('42:VK')).toThrow(HashlineError)
    expect(() => parseLineRef('LINE#HK')).toThrow(/not a line number/i)
    expect(() => parseLineRef('42:VK')).toThrow(/\{line_number\}#\{hash_id\}/)
  })

  it('validates current and legacy hashes and reports mismatched line context', () => {
    const lines = ['function hello() {', '  return 42', '}']
    expect(() => { validateLineRef(lines, anchorFor(lines, 1)) }).not.toThrow()
    expect(() => { validateLineRef(lines, `1#${computeLegacyLineHash(1, 'function hello() {')}`) }).not.toThrow()
    let error: unknown
    try {
      validateLineRef(lines, '1#ZZ')
    } catch (caught: unknown) {
      error = caught
    }
    expect(error).toBeInstanceOf(HashlineMismatchError)
    expect((error as HashlineMismatchError).remaps.get('1#ZZ')).toBe(`1#${computeLineHash(1, lines[0] as string)}`)
    expect((error as Error).message).toMatch(/>>> 1#[ZPMQVRWSNKTXJBYH]{2}\|function hello\(\) \{/)
  })

  it('batches mismatches and suggests the line owning a matching hash', () => {
    const lines = ['one', 'two', 'three', 'four']
    expect(() => { validateLineRefs(lines, ['2#ZZ', '3#YY']) }).toThrow(/2 lines have changed/)
    const hash = computeLineHash(1, 'one')
    expect(() => { validateLineRefs(lines, [`LINE#${hash}`]) }).toThrow(new RegExp(`1#${hash}`))
    expect(() => { validateLineRefs(lines, ['9#ZZ']) }).toThrow(/out of bounds/i)
  })
})

describe('edit normalization and application', () => {
  it('normalizes replace, append, and prepend operations', () => {
    expect(normalizeHashlineEdits([
      { op: 'replace', pos: '2#VK', lines: 'updated' },
      { op: 'replace', pos: '2#VK', end: '4#MB', lines: ['a', 'b'] },
      { op: 'append', pos: '2#VK', lines: ['after'] },
      { op: 'prepend', pos: '4#MB', end: '7#AA', lines: ['before'] },
    ])).toEqual([
      { op: 'replace', pos: '2#VK', lines: 'updated' },
      { op: 'replace', pos: '2#VK', end: '4#MB', lines: ['a', 'b'] },
      { op: 'append', pos: '2#VK', lines: ['after'] },
      { op: 'prepend', pos: '4#MB', lines: ['before'] },
    ])
  })

  it('rejects missing lines, missing anchors, and unknown operations', () => {
    expect(() => normalizeHashlineEdits([{ op: 'replace', pos: '1#VK' }])).toThrow(/lines is required/)
    expect(() => normalizeHashlineEdits([{ op: 'replace', lines: ['x'] }])).toThrow(/requires at least one anchor/)
    expect(() => normalizeHashlineEdits([{ op: 'set_line' as 'replace', pos: '1#VK', lines: 'x' }])).toThrow(/unsupported op/i)
  })

  it('applies set, range replace, append, prepend, and mixed bottom-up edits', () => {
    const lines = ['line 1', 'line 2', 'line 3', 'line 4']
    expect(applyHashlineEditsWithReport(lines.join('\n'), [
      { op: 'replace', pos: anchorFor(lines, 2), lines: 'new line 2' },
      { op: 'replace', pos: anchorFor(lines, 3), end: anchorFor(lines, 4), lines: 'replaced' },
      { op: 'append', pos: anchorFor(lines, 1), lines: 'inserted' },
      { op: 'prepend', pos: anchorFor(lines, 1), lines: 'before 1' },
    ]).content).toBe('before 1\nline 1\ninserted\nnew line 2\nreplaced')
  })

  it('orders same-anchor operations and deduplicates identical edits', () => {
    const lines = ['line 1', 'line 2', 'line 3']
    const edits: HashlineEdit[] = [
      { op: 'prepend', pos: anchorFor(lines, 2), lines: 'before' },
      { op: 'replace', pos: anchorFor(lines, 2), lines: ['new 2a', 'new 2b'] },
      { op: 'append', pos: anchorFor(lines, 2), lines: 'after' },
      { op: 'append', pos: anchorFor(lines, 2), lines: 'after' },
    ]
    const report = applyHashlineEditsWithReport(lines.join('\n'), edits)
    expect(report.content).toBe('line 1\nbefore\nnew 2a\nnew 2b\nafter\nline 3')
    expect(report.deduplicatedEdits).toBe(1)
    expect(report.noopEdits).toBe(0)
  })

  it('strips copied anchors, diff markers, anchor echoes, and restores indentation', () => {
    const lines = ['if (x) {', '  return 1', '}']
    expect(applyHashlineEditsWithReport(lines.join('\n'), [
      { op: 'replace', pos: anchorFor(lines, 2), lines: ['2#VK|return 2'] },
    ]).content).toBe('if (x) {\n  return 2\n}')
    expect(applyHashlineEditsWithReport('line 1\nline 2', [
      { op: 'append', pos: anchorFor(['line 1', 'line 2'], 1), lines: ['line 1', 'inserted'] },
    ]).content).toBe('line 1\ninserted\nline 2')
    expect(applyHashlineEditsWithReport('before\nold 1\nold 2\nafter', [
      { op: 'replace', pos: anchorFor(['before', 'old 1', 'old 2', 'after'], 2), end: anchorFor(['before', 'old 1', 'old 2', 'after'], 3), lines: ['before', 'new 1', 'new 2', 'after'] },
    ]).content).toBe('before\nnew 1\nnew 2\nafter')
  })

  it('preserves intentional indentation removal and expands merged single-line replacements', () => {
    const lines = ['function foo() {', '    indented', '}']
    expect(applyHashlineEditsWithReport(lines.join('\n'), [
      { op: 'replace', pos: anchorFor(lines, 2), lines: 'indented' },
    ]).content).toBe('function foo() {\nindented\n}')
    const merged = ['const a = 1;', 'const b = 2;']
    expect(applyHashlineEditsWithReport(merged.join('\n'), [
      { op: 'replace', pos: anchorFor(merged, 1), end: anchorFor(merged, 2), lines: 'const a = 10; const b = 20;' },
    ]).content).toBe('const a = 10;\nconst b = 20;')
  })

  it('rejects overlapping ranges and stale anchors', () => {
    const lines = ['line 1', 'line 2', 'line 3', 'line 4', 'line 5']
    const first: HashlineEdit = { op: 'replace', pos: anchorFor(lines, 1), end: anchorFor(lines, 3), lines: 'A' }
    const second: HashlineEdit = { op: 'replace', pos: anchorFor(lines, 2), end: anchorFor(lines, 4), lines: 'B' }
    expect(detectOverlappingRanges([first, second])).toMatch(/overlapping/i)
    expect(() => applyHashlineEditsWithReport(lines.join('\n'), [first, second])).toThrow(/overlapping/i)
    expect(() => applyHashlineEditsWithReport(lines.join('\n'), [
      { op: 'replace', pos: '1#ZZ', lines: 'x' },
    ])).toThrow(HashlineMismatchError)
  })

  it('appends and prepends unanchored content, including to an empty file', () => {
    expect(applyHashlineEditsWithReport('line 1\nline 2', [
      { op: 'append', lines: ['line 3'] },
      { op: 'prepend', lines: ['line 0'] },
    ]).content).toBe('line 0\nline 1\nline 2\nline 3')
    expect(applyHashlineEditsWithReport('', [{ op: 'append', lines: ['only'] }]).content).toBe('only')
    expect(applyHashlineEditsWithReport('', [{ op: 'prepend', lines: ['only'] }]).content).toBe('only')
  })

  it('detaches and restores BOM and CRLF line endings', () => {
    const envelope = canonicalizeFileText('\uFEFFone\r\ntwo\r\n')
    expect(envelope).toEqual({ content: 'one\ntwo\n', hadBom: true, lineEnding: '\r\n' })
    expect(restoreFileText(envelope.content, envelope)).toBe('\uFEFFone\r\ntwo\r\n')
    expect(canonicalizeFileText('one\ntwo')).toEqual({ content: 'one\ntwo', hadBom: false, lineEnding: '\n' })
  })
})
