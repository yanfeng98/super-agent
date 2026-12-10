/** Open the pinned upstream Studio text a workflow, role, rule, genre or engine note corresponds to. */
import { readFile } from 'node:fs/promises'
import { ToolArgsError } from '@deepseek-ai/dsh-tools'
import { outline as documentOutline, section as documentSection } from './markdown-outline.ts'

/** One file of the pinned tree the catalog indexes. */
interface CatalogEntry {
  /** Area the file belongs to, such as `rule` or `genre`. */
  readonly kind: string
  /** Path inside the pinned tree. */
  readonly path: string
}

/** One upstream workflow command and the DSH skill that routes to it. */
interface CatalogWorkflow {
  /** Upstream command name, which is also its skill directory. */
  readonly id: string
  /** Path of the upstream instruction file. */
  readonly path: string
  /** DSH skill that carries the workflow. */
  readonly dshSkill: string
  /** Migration status recorded by the inventory. */
  readonly status: string
}

/** The generated index of the pinned tree. */
interface Catalog {
  /** Upstream repository URL. */
  readonly repository: string
  /** Pinned commit. */
  readonly revision: string
  /** Upstream license identifier. */
  readonly license: string
  /** Area totals, in display order. */
  readonly areas: readonly { readonly kind: string; readonly path: string; readonly count: number }[]
  /** Upstream workflow commands. */
  readonly workflows: readonly CatalogWorkflow[]
  /** Every indexed file. */
  readonly entries: readonly CatalogEntry[]
}

/** Largest body returned in one result; a longer document returns its headings instead. */
const INLINE_BYTES = 14_000


/** Candidate paths one short reference can name, in the order they are tried. */
function candidates(catalog: Catalog, reference: string): string[] {
  if (reference.startsWith('workflow:')) {
    const id = reference.slice('workflow:'.length)
    const path = catalog.workflows.find(workflow => workflow.id === id)?.path
    return path === undefined ? [] : [path]
  }
  if (reference.startsWith('genre:')) {
    const slug = reference.slice('genre:'.length)
    if (slug.includes('/')) return [`.claude/genres/${slug}`]
    return [
      `.claude/genres/chipsets/${slug}.md`,
      `.claude/genres/${slug}.md`,
      `.claude/genres/${slug}.yaml`,
    ]
  }
  if (reference.startsWith('engine:')) {
    const rest = reference.slice('engine:'.length)
    return [`docs/engine-reference/${rest.includes('/') ? rest : `${rest}/VERSION.md`}`]
  }
  return [reference]
}

/**
 * Resolve one reference to a path the catalog indexes.
 * @param catalog - the generated index.
 * @param reference - an indexed path, or a `workflow:`, `genre:` or `engine:` shorthand.
 * @returns The indexed path, or `undefined` when nothing matches.
 */
function resolveReference(catalog: Catalog, reference: string): string | undefined {
  for (const candidate of candidates(catalog, reference)) {
    const found = catalog.entries.find(entry => entry.path === candidate)
    if (found !== undefined) return found.path
  }
  return undefined
}

/**
 * Return the reference index, one upstream file, or one heading section of it.
 * @param assets - Root URL of the installed Game Studio assets.
 * @param input - Optional file id and heading title.
 * @param signal - Cancels local resource access.
 * @returns Upstream reference text scoped to the request.
 */
export async function gameStudioReference(assets: URL, input: { reference?: string; section?: string },
  signal: AbortSignal): Promise<string> {
  if (input.section && !input.reference) throw new ToolArgsError(['Choose a reference before selecting a section.'])

  const catalog = JSON.parse(await readFile(new URL('upstream-tree.catalog.json', assets), { encoding: 'utf8', signal })) as Catalog
  if (!input.reference) return summary(catalog)

  const path = resolveReference(catalog, input.reference)
  if (path === undefined) {
    throw new ToolArgsError([`Unknown Game Studio reference ${JSON.stringify(input.reference)}. Use the reference view to list IDs, `
      + 'pass `workflow:<name>`, `genre:<slug>`, `engine:<name>`, or an indexed path such as `.claude/rules/engine-code.md`.'])
  }

  const title = `Game Studio reference ${path} (upstream ${catalog.revision.slice(0, 12)}, ${catalog.license})`
  const root = new URL('upstream-tree/', assets)
  const body = await readFile(new URL(path, root), { encoding: 'utf8', signal })
  if (!input.section && Buffer.byteLength(body) <= INLINE_BYTES) return `${title}\n\n${body}`

  const lines = body.split(/\r?\n/u)
  const entries = documentOutline(lines)
  const sectionList = [title, 'Select a heading title with the section parameter.',
    ...entries.filter(entry => entry.level > 1).map(entry => `- ${entry.title}`)].join('\n')
  if (!input.section) return sectionList

  const section = documentSection(lines, entries, input.section)
  if (section === undefined) return `Heading unavailable.\n${sectionList}`
  if (Buffer.byteLength(section) > INLINE_BYTES) return `Select a narrower heading.\n${sectionList}`
  return `${title}\n\n${section}`
}

/**
 * Render the reference index: area totals and the workflow-to-skill map.
 * @param catalog - the generated index.
 * @returns a compact listing that names every area, workflow and DSH skill.
 */
function summary(catalog: Catalog): string {
  const bySkill = new Map<string, string[]>()
  for (const workflow of catalog.workflows) {
    const bucket = bySkill.get(workflow.dshSkill) ?? []
    bucket.push(workflow.id)
    bySkill.set(workflow.dshSkill, bucket)
  }
  return [
    `Game Studio upstream reference (${catalog.repository} at ${catalog.revision}, ${catalog.license})`,
    'Pass one indexed path, or `workflow:<name>`, as the reference. Long documents return their headings; add a heading title as the section.',
    'Areas:',
    ...catalog.areas.map(area => `- ${area.kind}: ${area.count} (${area.path || 'tree root'})`),
    `Workflows (${catalog.workflows.length}) by DSH skill:`,
    ...[...bySkill].sort(([a], [b]) => a.localeCompare(b))
      .map(([skill, ids]) => `- ${skill}: ${ids.join(', ')}`),
  ].join('\n')
}
