/** Load one bundled Studio authoring template on demand. */
import { readFile } from 'node:fs/promises'
import { ToolArgsError } from '@deepseek-ai/dsh-tools'

interface Catalog {
  revision: string
  templates: { id: string; group: string; file: string }[]
}

const INLINE_BYTES = 14_000

function headings(lines: string[]) {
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
 * Return the catalog, a selected template, or one exact Markdown section.
 * @param assets - Root URL of the installed Game Studio assets.
 * @param input - Optional template ID and heading title.
 * @param signal - Cancels local resource access.
 * @returns Authoring material scoped to the requested template.
 */
export async function gameStudioTemplate(assets: URL, input: { template?: string; section?: string },
  signal: AbortSignal): Promise<string> {
  if (input.section && !input.template) throw new ToolArgsError(['Choose a template before selecting a section.'])

  const root = new URL('game-studio/templates/', assets)
  const catalog = JSON.parse(await readFile(new URL('catalog.json', root), { encoding: 'utf8', signal })) as Catalog
  if (!input.template) {
    const groups = new Map<string, string[]>()
    for (const record of catalog.templates) {
      const bucket = groups.get(record.group) ?? []
      bucket.push(record.id)
      groups.set(record.group, bucket)
    }
    return [
      `Game Studio authoring templates (${catalog.templates.length})`,
      ...[...groups].sort(([a], [b]) => a.localeCompare(b)).map(([group, ids]) => `- ${group}: ${ids.join(', ')}`),
    ].join('\n')
  }
  const selected = catalog.templates.find(template => template.id === input.template)
  if (!selected) throw new ToolArgsError(['Unknown Game Studio template. Use the templates view to list IDs.'])
  if (!/^(?:guidance\/)?[a-z0-9-]+\.(?:md|yaml)$/u.test(selected.file)) throw new Error('Invalid file in the Studio template catalog.')

  const title = `Game Studio template ${selected.id} (upstream ${catalog.revision.slice(0, 12)})`
  const body = await readFile(new URL(selected.file, root), { encoding: 'utf8', signal })
  if (!input.section && Buffer.byteLength(body) <= INLINE_BYTES) return `${title}\n\n${body}`

  const lines = body.split(/\r?\n/u)
  const outline = headings(lines)
  const sectionList = [title, 'Select a heading title with the section parameter.',
    ...outline.filter(entry => entry.level > 1).map(entry => `- ${entry.title}`)].join('\n')
  if (!input.section) return sectionList

  const requested = input.section.trim().toLowerCase()
  const heading = outline.find(entry => entry.title.toLowerCase() === requested)
  if (!heading) return `Heading unavailable.\n${sectionList}`
  const next = outline.find(entry => entry.index > heading.index && entry.level <= heading.level)
  const section = lines.slice(heading.index, next?.index ?? lines.length).join('\n')
  if (Buffer.byteLength(section) > INLINE_BYTES) return `Select a narrower heading.\n${sectionList}`
  return `${title}\n\n${section}`
}
