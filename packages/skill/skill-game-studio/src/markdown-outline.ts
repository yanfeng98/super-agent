/** Headings of a Markdown document, so an oversized read can offer sections instead of the whole body. */

/** One heading line of a Markdown document. */
export interface OutlineEntry {
  /** Zero-based line index of the heading. */
  readonly index: number
  /** Heading depth, 1 through 6. */
  readonly level: number
  /** Heading text without the marker or closing hashes. */
  readonly title: string
}

/**
 * List a document's headings, ignoring fenced code blocks.
 * @param lines - the document split into lines.
 * @returns every heading line in document order.
 */
export function outline(lines: readonly string[]): OutlineEntry[] {
  let fence: string | undefined
  return lines.flatMap((line, index) => {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line)
    if (marker?.[1]) {
      if (!fence) fence = marker[1]
      else if (marker[1].startsWith(fence) && !marker[2]?.trim()) fence = undefined
      return []
    }
    if (fence) return []
    const header = /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/u.exec(line)
    return header?.[1] && header[2] ? [{ index, level: header[1].length, title: header[2] }] : []
  })
}

/**
 * Slice one heading's body, up to the next heading of the same or higher level.
 * @param lines - the document split into lines.
 * @param entries - the document's outline.
 * @param title - heading title to select, compared case-insensitively.
 * @returns the section text, or `undefined` when no heading matches.
 */
export function section(lines: readonly string[], entries: readonly OutlineEntry[], title: string): string | undefined {
  const requested = title.trim().toLowerCase()
  const heading = entries.find(entry => entry.title.toLowerCase() === requested)
  if (heading === undefined) return undefined
  const next = entries.find(entry => entry.index > heading.index && entry.level <= heading.level)
  return lines.slice(heading.index, next?.index ?? lines.length).join('\n')
}
