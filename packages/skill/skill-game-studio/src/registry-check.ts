/** Validate Game Studio registry structure and permanent identifiers. */
import { parseDocument } from 'yaml'
import type { ArtifactReader } from '../assets/game-studio-review/artifact-scan.mjs'
import { openReviewedGameTree, optionalGameText } from './reviewed-game-tree.ts'
import { referenceExists, referencePath, storyCitations } from './registry-references.ts'
import type { RegistryReference } from './registry-references.ts'

const TR_ID = /^TR-[a-z0-9]+(?:-[a-z0-9]+)*-\d+$/u
const MAX_REGISTRY_BYTES = 512 * 1024
const MAX_ENTRIES = 2000
const MAX_REPORT = 25
const SCHEMAS = [
  { path: 'design/registry/entities.yaml', permanent: true, source: 'source', fields: { entities: 'name', items: 'name', formulas: 'name', constants: 'name' } },
  { path: 'docs/architecture/tr-registry.yaml', permanent: true, source: 'gdd', fields: { requirements: 'id' } },
  { path: 'docs/registry/architecture.yaml', permanent: false, source: 'adr', fields: {
    state_ownership: 'state', interfaces: 'contract', performance_budgets: 'system target_fps',
    api_decisions: 'purpose', forbidden_patterns: 'pattern',
  } },
] as const

interface RegistryEntry {
  id: string
  label: string
  references: RegistryReference[]
}
interface ReadRegistry {
  path: string
  available: boolean
  entries: Map<string, RegistryEntry>
  issues: string[]
}

function isMap(value: unknown): value is Map<string, unknown> {
  return value instanceof Map
}

function readable(value: unknown): value is string {
  return typeof value === 'string' && value === value.trim() && Boolean(value) &&
    value.length <= 160 && !/[\p{Cc}\p{Cf}]/u.test(value)
}

function validStatus(status: unknown, permanent: boolean, requirement: boolean) {
  if (status === 'active' || (permanent && status === 'deprecated')) return true
  if (!readable(status)) return false
  if (requirement && status.startsWith('superseded-by: ')) {
    return status.slice('superseded-by: '.length).split(/\s*,\s*/u).every(id => TR_ID.test(id))
  }
  return !permanent && /^superseded_by: ADR-\d{4,}$/u.test(status)
}

function parseRegistry(schema: typeof SCHEMAS[number], content: string | undefined, compareBase: boolean): ReadRegistry {
  const entries = new Map<string, RegistryEntry>()
  const issues: string[] = []
  const { path } = schema
  const result = { path, available: content !== undefined, entries, issues }
  if (content === undefined) return result
  const report = (message: string) => issues.push(path + ' ' + message)
  let document: unknown
  try {
    if (Buffer.byteLength(content) > MAX_REGISTRY_BYTES) throw new Error('registry size')
    const yaml = parseDocument(content, { logLevel: 'silent' })
    if (yaml.errors.length || yaml.warnings.length) throw new Error('invalid YAML')
    document = yaml.toJS({ mapAsMap: true, maxAliasCount: 0 })
  } catch {
    report('must be a readable YAML map within the registry size limit.')
    return result
  }
  if (!isMap(document)) {
    report('must contain named registry sections.')
    return result
  }
  const allowed = new Map<string, string>(Object.entries(schema.fields))
  for (const [section, rows] of document) {
    const field = allowed.get(section)
    if (!field || !Array.isArray(rows)) {
      report('has an unknown section or a section without a list.')
      continue
    }
    if (rows.length > MAX_ENTRIES) {
      report(`${section} exceeds the entry limit.`)
      continue
    }
    for (const [index, row] of rows.entries()) {
      const place = `${section}[${index + 1}]`
      const selected = isMap(row) ? field.split(' ').find(key => row.has(key)) : undefined
      const raw = isMap(row) && selected ? row.get(selected) : undefined
      const id = selected === 'target_fps' && typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : raw
      if (!isMap(row) || !readable(id) || (selected === 'id' && !TR_ID.test(id))) {
        report(place + ' needs a valid identifier (' + field + ').')
        continue
      }
      const label = place + ' ' + JSON.stringify(id)
      const key = JSON.stringify([section, selected, id])
      if (entries.has(key)) {
        if (!compareBase) report(label + ' is a duplicate identifier.')
        continue
      }
      const status = row.get('status')
      if (!compareBase && (schema.permanent || status !== undefined) && !validStatus(status, schema.permanent, selected === 'id')) {
        report(label + ' has an invalid status.')
      }
      const references: RegistryReference[] = []
      if (!compareBase) {
        const source = row.get(schema.source)
        const citedBy = row.get('referenced_by')
        if (citedBy != null && !Array.isArray(citedBy)) report(label + ' referenced_by must be a list of game-relative paths.')
        const candidates = [
          ...(source == null || source === '' ? [] : [[schema.source, source] as const]),
          ...(Array.isArray(citedBy) ? citedBy.map(value => ['referenced_by', value] as const) : []),
        ]
        for (const [field, value] of candidates) {
          const path = referencePath(value)
          if (path) references.push({ field, path })
          else report(label + ' ' + field + ' must use a game-relative path.')
        }
      }
      entries.set(key, { id, label, references })
    }
  }
  return result
}

async function registry(tree: ArtifactReader, schema: typeof SCHEMAS[number], compareBase = false): Promise<ReadRegistry> {
  let content: string | undefined
  try {
    content = await optionalGameText(tree, schema.path, MAX_REGISTRY_BYTES)
  } catch {
    return { path: schema.path, available: false, entries: new Map(),
      issues: [schema.path + ' must be a readable regular file within the registry size limit.'] }
  }
  return parseRegistry(schema, content, compareBase)
}

function compareRegistry(previous: ReadRegistry, candidate: ReadRegistry): string[] {
  return [
    ...previous.issues.map(issue => 'Base ' + issue),
    ...candidate.issues,
    ...[...previous.entries].flatMap(([key, entry]) =>
      candidate.entries.has(key) ? [] : [candidate.path + ' removed ' + entry.label + '. Keep its identifier and update its status.']),
  ]
}

/**
 * Compare the exact previous and new contents from a DSH file mutation.
 * @param path - Registry path relative to the working directory.
 * @param before - Previous file text, or null when created.
 * @param after - Text that the file tool just saved.
 * @returns An advisory for problematic edits to permanent registries.
 */
export function registryWriteAdvisory(path: string, before: string | null, after: string): string | undefined {
  const schema = SCHEMAS.find(item => item.path === path && item.permanent)
  if (!schema || before === after) return undefined
  const issues = compareRegistry(parseRegistry(schema, before ?? undefined, true), parseRegistry(schema, after, false))
  if (issues.length) return 'Registry advisory for the saved edit:\n' + format(issues)
}

function format(issues: string[]) {
  return [...issues.slice(0, MAX_REPORT), ...(issues.length > MAX_REPORT ? [String(issues.length - MAX_REPORT) + ' additional findings.'] : [])].join('\n')
}

/**
 * Load existing requirement identifiers for numbering, including deprecated IDs.
 * @param tree - Scoped workspace reader.
 * @returns Existing IDs. Invalid registry structure prevents allocation.
 */
export async function existingRequirementIds(tree: ArtifactReader): Promise<string[]> {
  const found = await registry(tree, SCHEMAS[1], true)
  if (found.issues.length) throw new Error(format(found.issues))
  return [...found.entries.values()].map(entry => entry.id)
}

async function validateReferences(tree: ArtifactReader, registries: ReadRegistry[]) {
  const { citations, files, findings } = await storyCitations(tree)
  const requirements = registries[1]
  if (requirements === undefined) throw new Error('The technical requirement registry is missing.')
  const ids = new Set([...requirements.entries.values()].map(entry => entry.id))
  if (!requirements.issues.length) {
    for (const { id, path, line } of citations) {
      if (!ids.has(id)) findings.push(`${path}:${line} cites unknown technical requirement ${id}.`)
    }
  }
  const exists = referenceExists(tree)
  for (const registry of registries) {
    for (const entry of registry.entries.values()) {
      for (const { field, path } of entry.references) {
        if (!(await exists(path))) findings.push(registry.path + ' ' + entry.label + ' ' + field + ' is missing ' + JSON.stringify(path) + '.')
      }
    }
  }
  return { citations, files, findings }
}

/**
 * Inspect current registry entries and find their references in the active game directory.
 * @param tree - Scoped workspace reader.
 * @param lookup - Optional exact entry identifier or game-relative path.
 * @returns Counts, references and validation findings for the registry view.
 */
export async function inspectGameRegistries(tree: ArtifactReader, lookup?: string): Promise<string> {
  const registries = await Promise.all(SCHEMAS.map(schema => registry(tree, schema)))
  const { citations, files, findings } = await validateReferences(tree, registries)
  const issues = [...registries.flatMap(item => item.issues), ...findings]
  const matches: string[] = []
  if (lookup) {
    const target = referencePath(lookup)
    for (const registry of registries) {
      for (const entry of registry.entries.values()) {
        const relevant = entry.id === lookup ? entry.references : entry.references.filter(reference => reference.path === target)
        if (entry.id !== lookup && !relevant.length) continue
        matches.push(registry.path + ' ' + entry.label)
        matches.push(...relevant.map(({ field, path }) => `  ${field} ${path}`))
      }
    }
    for (const { id, path, line } of citations) {
      if (id === lookup || path === target) matches.push(`  cited ${id} ${path}:${line}`)
    }
  }
  return [
    'Game Studio registries',
    ...registries.map(item => `${item.path}${item.available ? ` entries=${item.entries.size}` : ' absent'}`),
    `Story and epic Markdown files checked: ${files}`,
    ...(lookup ? [matches.length ? format(matches) : 'No registry entries or citations match the lookup.'] : []),
    issues.length ? format(issues) : 'No registry structure, status or reference findings.',
  ].join('\n')
}

/**
 * Check candidate registry references and preserve permanent identifiers from the Ticket base.
 * @param options - Game directory and reviewed Git identities.
 * @returns Summary for a passing check. Invalid candidates throw with their findings.
 */
export async function checkCommittedGameRegistries(options: { cwd: string; base: string; head?: string }): Promise<string> {
  const { before, after } = await openReviewedGameTree(options)
  const candidates = await Promise.all(SCHEMAS.map(schema => registry(after, schema)))
  const comparisons = await Promise.all(SCHEMAS.map(async (schema, index) => {
    const candidate = candidates[index]
    if (candidate === undefined) throw new Error('A registry schema produced no candidate result.')
    if (!schema.permanent) return candidate.issues
    const previous = await registry(before, schema, true)
    return compareRegistry(previous, candidate)
  }))
  const { findings } = await validateReferences(after, candidates)
  const issues = [...comparisons.flat(), ...findings]
  if (issues.length) throw new Error(format(issues))
  return 'GAME_STUDIO_REGISTRY_OK head=' + after.head + ' base=' + before.head
}
