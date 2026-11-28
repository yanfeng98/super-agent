/**
 * Parses the handoff manifest at `docs/specs/<feature>/superagent.yml` into a ticket creation plan.
 * The parse is pure: it reads the YAML text it is given and never creates a Ticket, touches git or writes a worktree.
 */
import { parse as parseYaml } from 'yaml'
import { HANDOFF_SOURCES, type HandoffSource } from '../core/model.ts'
import { WorktreeNameSchema } from './worktree-name.ts'

/** The fields every ticket entry carries, and no others. */
const TICKET_FIELDS = ['key', 'title', 'worktree_name', 'depends_on', 'acceptance'] as const
type TicketField = (typeof TICKET_FIELDS)[number]

/** Root fields: the feature slug, the spec path beside the manifest, the source, then the ticket entries. */
const ROOT_FIELDS = ['feature', 'spec', 'source', 'tickets'] as const

/** A lowercase kebab-case identifier, the manifest's form for the feature slug and a ticket key. */
const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u

/** Why a handoff manifest was rejected; `path` locates the value as `$.tickets[1].key`. */
export interface HandoffProblem {
  /** Machine-readable kind of problem, stable for tests and for the import that reports it. */
  readonly code: HandoffProblemCode
  /** The value's path in the manifest document. */
  readonly path: string
  /** One sentence naming what is wrong and the value it saw. */
  readonly message: string
}

/** The kinds of problem a handoff manifest can have. */
export type HandoffProblemCode =
  | 'invalid-yaml'
  | 'not-mapping'
  | 'missing-field'
  | 'unknown-field'
  | 'wrong-type'
  | 'empty-field'
  | 'invalid-feature'
  | 'invalid-source'
  | 'invalid-key'
  | 'duplicate-key'
  | 'invalid-worktree-name'
  | 'duplicate-worktree-name'
  | 'unknown-dependency'
  | 'self-dependency'
  | 'dependency-cycle'

/**
 * Thrown when a handoff manifest does not follow the contract.
 * `problems` holds every reason collected before parsing stopped: field defects first, then relation defects.
 */
export class HandoffManifestError extends Error {
  constructor(readonly problems: readonly HandoffProblem[]) {
    super(`The handoff manifest is invalid:\n${problems.map(problem => `- ${problem.message}`).join('\n')}`)
    this.name = 'HandoffManifestError'
  }
}

/** One ticket of a handoff manifest, in manifest order and with its dependency keys resolved to manifest keys. */
export interface HandoffTicket {
  /** Lowercase kebab-case identifier other tickets use in `depends_on`; unique in the manifest. */
  readonly key: string
  /** The ticket's title from the confirmed spec, unchanged. */
  readonly title: string
  /** The short worktree name the ticket's execution checkout uses; unique in the manifest. */
  readonly worktreeName: string
  /** Keys of the tickets that must finish first, in the entry's order; empty when the ticket can start immediately. */
  readonly dependsOn: readonly string[]
  /** The ticket's acceptance criteria, in the entry's order, for the ticket request. */
  readonly acceptance: readonly string[]
}

/** The ticket creation plan a valid handoff manifest yields, for the import to create Tickets in order. */
export interface HandoffPlan {
  /** The feature's kebab-case slug; it names the `docs/specs/<feature>/` directory. */
  readonly feature: string
  /** The repository-relative path of the confirmed spec, or its URL, kept as written; the import resolves it. */
  readonly spec: string
  /** What the manifest restates: a feature spec's issue entries, or a retrospective's environment changes. */
  readonly source: HandoffSource
  /** Every ticket, in manifest order. */
  readonly tickets: readonly HandoffTicket[]
}

/** Builds one problem. */
function problem(code: HandoffProblemCode, path: string, message: string): HandoffProblem {
  return { code, path, message }
}

/** Whether a parsed YAML value is a mapping. */
function isMapping(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Parses YAML text, turning a syntax error into one structured problem. */
function readYaml(source: string): unknown {
  try {
    return parseYaml(source)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new HandoffManifestError([problem('invalid-yaml', '$', `The handoff manifest is not valid YAML: ${detail}`)])
  }
}

/** Reports each field of `record` that the contract does not list. */
function reportUnknownFields(record: Record<string, unknown>, known: readonly string[], path: string, owner: string,
  problems: HandoffProblem[]): void {
  for (const field of Object.keys(record)) {
    if (known.includes(field)) continue
    problems.push(problem('unknown-field', `${path}.${field}`,
      `${path}.${field} is not a ${owner} field; expected ${known.join(', ')}`))
  }
}

/** Reads a required non-empty string field. */
function requiredString(record: Record<string, unknown>, field: string, path: string, problems: HandoffProblem[]): string | undefined {
  const value = record[field]
  const at = `${path}.${field}`
  if (value === undefined) {
    problems.push(problem('missing-field', at, `${at} is required`))
  } else if (typeof value !== 'string') {
    problems.push(problem('wrong-type', at, `${at} must be a string`))
  } else if (value.trim() === '') {
    problems.push(problem('empty-field', at, `${at} must not be empty`))
  } else {
    return value
  }
  return undefined
}

/**
 * Reads the optional `source`; a manifest that names none restates a feature spec.
 * @param record - The manifest mapping.
 * @param path - The manifest path for the problem report, `$`.
 * @param problems - Collects an invalid value.
 * @returns The source, or undefined when an invalid value was reported.
 */
function readSource(record: Record<string, unknown>, path: string, problems: HandoffProblem[]): HandoffSource | undefined {
  const value = record.source
  const at = `${path}.source`
  if (value === undefined) return 'spec'
  if (typeof value !== 'string') {
    problems.push(problem('wrong-type', at, `${at} must be "spec" or "retro"`))
    return undefined
  }
  const source = HANDOFF_SOURCES.find(item => item === value)
  if (!source) problems.push(problem('invalid-source', at, `${at} "${value}" must be "spec" or "retro"`))
  return source
}

/** Reads a list of non-empty strings, such as `depends_on` or `acceptance`. */
function stringList(record: Record<string, unknown>, field: TicketField, path: string, problems: HandoffProblem[]): string[] | undefined {
  const value = record[field]
  const at = `${path}.${field}`
  if (value === undefined) {
    problems.push(problem('missing-field', at, `${at} is required`))
    return undefined
  }
  if (!Array.isArray(value)) {
    problems.push(problem('wrong-type', at, `${at} must be a list of strings`))
    return undefined
  }
  const items: string[] = []
  for (const [index, item] of value.entries()) {
    if (typeof item !== 'string') problems.push(problem('wrong-type', `${at}[${index}]`, `${at}[${index}] must be a string`))
    else if (item.trim() === '') problems.push(problem('empty-field', `${at}[${index}]`, `${at}[${index}] must not be empty`))
    else items.push(item)
  }
  return items.length === value.length ? items : undefined
}

/** Reads one ticket entry; returns undefined when a field problem already makes the entry unusable. */
function readTicket(value: unknown, index: number, problems: HandoffProblem[]): HandoffTicket | undefined {
  const path = `$.tickets[${index}]`
  if (!isMapping(value)) {
    problems.push(problem('not-mapping', path, `${path} must be a mapping`))
    return undefined
  }
  reportUnknownFields(value, TICKET_FIELDS, path, 'ticket', problems)
  const key = requiredString(value, 'key', path, problems)
  if (key !== undefined && !KEBAB.test(key)) {
    problems.push(problem('invalid-key', `${path}.key`, `${path}.key "${key}" must be lowercase kebab-case`))
  }
  const title = requiredString(value, 'title', path, problems)
  const worktreeName = requiredString(value, 'worktree_name', path, problems)
  if (worktreeName !== undefined) {
    const checked = WorktreeNameSchema.safeParse(worktreeName)
    if (!checked.success) {
      problems.push(problem('invalid-worktree-name', `${path}.worktree_name`,
        `${path}.worktree_name: ${checked.error.issues[0]?.message ?? 'invalid worktree name'}`))
    }
  }
  const dependsOn = stringList(value, 'depends_on', path, problems)
  const acceptance = stringList(value, 'acceptance', path, problems)
  if (key === undefined || title === undefined || worktreeName === undefined || dependsOn === undefined || acceptance === undefined) return undefined
  return { key, title, worktreeName, dependsOn, acceptance }
}

/** Reports duplicate ticket keys and duplicate worktree names, keeping the first occurrence. */
function reportDuplicates(tickets: readonly HandoffTicket[], problems: HandoffProblem[]): void {
  const keys = new Map<string, number>()
  const names = new Map<string, number>()
  for (const [index, ticket] of tickets.entries()) {
    const firstKey = keys.get(ticket.key)
    if (firstKey === undefined) keys.set(ticket.key, index)
    else problems.push(problem('duplicate-key', `$.tickets[${index}].key`,
      `$.tickets[${index}].key "${ticket.key}" duplicates $.tickets[${firstKey}].key`))
    const firstName = names.get(ticket.worktreeName)
    if (firstName === undefined) names.set(ticket.worktreeName, index)
    else problems.push(problem('duplicate-worktree-name', `$.tickets[${index}].worktree_name`,
      `$.tickets[${index}].worktree_name "${ticket.worktreeName}" duplicates $.tickets[${firstName}].worktree_name`))
  }
}

/** Reports dependency keys that are not ticket keys, and entries that name their own ticket. */
function reportDependencies(tickets: readonly HandoffTicket[], keys: ReadonlySet<string>, problems: HandoffProblem[]): void {
  for (const [index, ticket] of tickets.entries()) {
    for (const [position, dependency] of ticket.dependsOn.entries()) {
      const path = `$.tickets[${index}].depends_on[${position}]`
      if (dependency === ticket.key) {
        problems.push(problem('self-dependency', path, `${path} names its own ticket "${ticket.key}"`))
      } else if (!keys.has(dependency)) {
        problems.push(problem('unknown-dependency', path, `${path} refers to "${dependency}", which is not a ticket key in this manifest`))
      }
    }
  }
}

/** Rotates a cycle so it starts at its smallest key, making the report independent of where the search entered it. */
function canonicalCycle(cycle: readonly string[]): string[] {
  let start = 0
  for (let index = 1; index < cycle.length; index++) {
    if (cycle[index]! < cycle[start]!) start = index
  }
  return [...cycle.slice(start), ...cycle.slice(0, start)]
}

/** Finds the dependency cycles the same traversal reaches, once each, as the keys along them. */
function findCycles(tickets: readonly HandoffTicket[], keys: ReadonlySet<string>): string[][] {
  const byKey = new Map(tickets.map(ticket => [ticket.key, ticket]))
  const state = new Map<string, 'open' | 'closed'>()
  const path: string[] = []
  const cycles: string[][] = []
  const seen = new Set<string>()
  const visit = (key: string): void => {
    state.set(key, 'open')
    path.push(key)
    for (const dependency of byKey.get(key)!.dependsOn) {
      if (dependency === key || !keys.has(dependency)) continue
      const reached = state.get(dependency)
      if (reached === 'open') {
        const cycle = canonicalCycle(path.slice(path.indexOf(dependency)))
        const signature = cycle.join('\u0000')
        if (!seen.has(signature)) {
          seen.add(signature)
          cycles.push(cycle)
        }
      } else if (reached === undefined) {
        visit(dependency)
      }
    }
    path.pop()
    state.set(key, 'closed')
  }
  for (const ticket of tickets) if (state.get(ticket.key) === undefined) visit(ticket.key)
  return cycles
}

/** Reports each cycle as one problem naming the keys along it. */
function reportCycles(tickets: readonly HandoffTicket[], keys: ReadonlySet<string>, problems: HandoffProblem[]): void {
  const indexOf = new Map(tickets.map((ticket, index) => [ticket.key, index]))
  for (const cycle of findCycles(tickets, keys)) {
    const first = indexOf.get(cycle[0]!)!
    problems.push(problem('dependency-cycle', `$.tickets[${first}].depends_on`,
      `$.tickets[${first}].depends_on creates a dependency cycle: ${[...cycle, cycle[0]!].join(' -> ')}`))
  }
}

/**
 * Parses a handoff manifest into the ticket creation plan its owner hands to Superagent.
 * Manifest order is preserved, `depends_on` keys are resolved against the manifest's tickets, and acceptance criteria
 * pass through unchanged. The optional `source` defaults to `spec`; `retro` marks a retrospective's environment entries.
 * Unknown or missing fields, malformed values, duplicate keys or worktree names, unknown or self dependencies and
 * dependency cycles are rejected together through {@link HandoffManifestError}.
 * @param manifest - the YAML text of `docs/specs/<feature>/superagent.yml`.
 * @returns the feature, spec path, source and tickets in manifest order, with resolved dependency keys.
 * @throws HandoffManifestError when the manifest does not follow the handoff contract.
 */
export function parseHandoffManifest(manifest: string): HandoffPlan {
  const document = readYaml(manifest)
  if (!isMapping(document)) {
    throw new HandoffManifestError([problem('not-mapping', '$', 'The handoff manifest must be a YAML mapping')])
  }

  const problems: HandoffProblem[] = []
  reportUnknownFields(document, ROOT_FIELDS, '$', 'manifest', problems)
  const feature = requiredString(document, 'feature', '$', problems)
  if (feature !== undefined && !KEBAB.test(feature)) {
    problems.push(problem('invalid-feature', '$.feature', `$.feature "${feature}" must be a lowercase kebab-case slug`))
  }
  const spec = requiredString(document, 'spec', '$', problems)
  const source = readSource(document, '$', problems)

  const entries = document.tickets
  const tickets: HandoffTicket[] = []
  if (entries === undefined) {
    problems.push(problem('missing-field', '$.tickets', '$.tickets is required'))
  } else if (!Array.isArray(entries)) {
    problems.push(problem('wrong-type', '$.tickets', '$.tickets must be a list of tickets'))
  } else {
    for (const [index, entry] of entries.entries()) {
      const ticket = readTicket(entry, index, problems)
      if (ticket !== undefined) tickets.push(ticket)
    }
  }
  if (problems.length > 0) throw new HandoffManifestError(problems)

  const keys = new Set(tickets.map(ticket => ticket.key))
  const relations: HandoffProblem[] = []
  reportDuplicates(tickets, relations)
  reportDependencies(tickets, keys, relations)
  // A duplicate key makes the dependency graph ambiguous, so cycles are only meaningful once every key is unique.
  if (!relations.some(item => item.code === 'duplicate-key')) reportCycles(tickets, keys, relations)
  if (relations.length > 0) throw new HandoffManifestError(relations)

  return { feature: feature!, spec: spec!, source: source!, tickets }
}
