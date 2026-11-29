/**
 * Plans a handoff manifest import against the Tickets already recorded: which entries need a new Ticket, which are already
 * in place, the dependency order to create them in, and every conflict that refuses the whole manifest.
 * The plan is pure except for the optional file check the caller supplies; no import happens here.
 */
import { existsSync } from 'node:fs'
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { handoffSourceOf, key, type HandoffSource, type Ticket, type TicketHandoff } from '../core/index.ts'
import type { HandoffDispatchView } from './dispatch.ts'
import type { HandoffPlan, HandoffTicket } from './handoff.ts'

/** Why a handoff manifest cannot be imported; `path` locates the entry or value. */
export interface HandoffImportConflict {
  /** Machine-readable kind of conflict, stable for callers that report it. */
  readonly code: HandoffImportConflictCode
  /** The manifest path the conflict belongs to, such as `$.tickets[1].title`. */
  readonly path: string
  /** One sentence naming the entry and what to change. */
  readonly message: string
}

/** The kinds of conflict that refuse a handoff manifest import. */
export type HandoffImportConflictCode =
  | 'empty-manifest'
  | 'manifest-location'
  | 'feature-mismatch'
  | 'spec-location'
  | 'spec-missing'
  | 'source-changed'
  | 'entry-changed'
  | 'entry-dropped'
  | 'ticket-id-taken'

/**
 * Thrown when a handoff manifest cannot be imported as a whole.
 * `conflicts` holds every reason collected before the import stopped, so no entry is created and every conflict is visible.
 */
export class HandoffImportError extends Error {
  constructor(readonly conflicts: readonly HandoffImportConflict[]) {
    super(`The handoff manifest cannot be imported:\n${conflicts.map(conflict => `- ${conflict.message}`).join('\n')}`)
    this.name = 'HandoffImportError'
  }
}

/** One manifest entry as the import places it: the Ticket it maps to and whether that Ticket already existed. */
export interface HandoffImportItem {
  /** The entry, in dependency order. */
  readonly entry: HandoffTicket
  /** The Ticket id the entry maps to; already used by `existing` when that is true. */
  readonly ticketId: string
  /** Whether a Ticket with the same feature and key was imported before. */
  readonly existing: boolean
}

/** The result of planning one handoff manifest import. */
export interface HandoffImportPlan {
  /** Every entry, dependencies before dependents, stable by manifest position otherwise. */
  readonly order: readonly HandoffImportItem[]
  /** Entries that need a new Ticket, in the same dependency order. */
  readonly create: readonly HandoffImportItem[]
  /** Entries already imported with the same content, in the same dependency order. */
  readonly reuse: readonly HandoffImportItem[]
  /** Why the whole manifest is refused; the import creates nothing while any is present. */
  readonly conflicts: readonly HandoffImportConflict[]
  /** Manifest positions that dependency order corrected, one sentence each, for the import to report. */
  readonly orderNotes: readonly string[]
}

/** Where a manifest import reads from: the file's path and the repository that resolves a relative spec. */
export interface HandoffImportLocation {
  /** The manifest file's path, as given, when the import reads it from a file. */
  readonly path?: string
  /** The ticket repository's working-tree root a relative `spec` resolves against; absent when no repository is known. */
  readonly repository?: string
  /** Whether an absolute spec path exists, for a test; defaults to the file system. */
  readonly exists?: (path: string) => boolean
}

/** What an import reports: every manifest entry mapped to its Ticket, and whether the import created or reused it. */
export interface HandoffImportView {
  /** The manifest's feature slug. */
  readonly feature: string
  /** The spec path or URL the imported Tickets cite. */
  readonly spec: string
  /** What the manifest restates: a feature spec's issue entries, or a retrospective's environment changes. */
  readonly source: HandoffSource
  /** The manifest file's path, when the import read one. */
  readonly path?: string
  /** Every entry in dependency order, mapped one-to-one to the Ticket that holds it. */
  readonly tickets: readonly { key: string; ticket_id: string; number?: number; title: string; worktree_name: string;
    depends_on: readonly string[]; existing: boolean }[]
  /** How many Tickets this import created. */
  readonly created: number
  /** How many Tickets this import reused. */
  readonly reused: number
  /** Manifest positions that dependency order corrected. */
  readonly order_notes: readonly string[]
  /** The dispatch authorization this import granted or extended, absent when it created nothing and none covered the feature. */
  readonly dispatch?: HandoffDispatchView
}

/** The id a manifest entry maps to, so the same feature and key always name the same Ticket. */
export const handoffTicketId = (feature: string, entryKey: string): string => key('handoff-ticket', feature, entryKey)

/** Whether two lists hold the same strings in the same order. */
const sameList = (left: readonly string[], right: readonly string[]): boolean =>
  left.length === right.length && left.every((item, index) => item === right[index])

/** Whether `spec` names a remote document rather than a repository path. */
const remoteSpec = (spec: string): boolean => /^[a-z][a-z0-9+.-]*:\/\//i.test(spec)

/** Names a manifest source in a conflict message. */
const sourceLabel = (source: HandoffSource): string => source === 'retro' ? 'a retrospective' : 'a feature spec'

/** Builds one conflict. */
const conflict = (code: HandoffImportConflictCode, path: string, message: string): HandoffImportConflict => ({ code, path, message })

/** The fields two versions of one entry disagree on, with the manifest's path for each. */
function changedFields(entry: HandoffTicket, imported: TicketHandoff, index: number): HandoffImportConflict[] {
  const at = `$.tickets[${index}]`
  const changed: HandoffImportConflict[] = []
  if (entry.title !== imported.title) {
    changed.push(conflict('entry-changed', `${at}.title`,
      `${at}.title for "${entry.key}" was imported as "${imported.title}"; this manifest says "${entry.title}". Keep the imported title, or import the changed work under a new feature.`))
  }
  if (entry.worktreeName !== imported.worktreeName) {
    changed.push(conflict('entry-changed', `${at}.worktree_name`,
      `${at}.worktree_name for "${entry.key}" was imported as "${imported.worktreeName}"; this manifest says "${entry.worktreeName}". Keep the imported value, or import the changed work under a new feature.`))
  }
  if (!sameList(entry.dependsOn, imported.dependsOn)) {
    changed.push(conflict('entry-changed', `${at}.depends_on`,
      `${at}.depends_on for "${entry.key}" was imported as [${imported.dependsOn.join(', ')}]; this manifest says [${entry.dependsOn.join(', ')}]. Keep the imported value, or import the changed work under a new feature.`))
  }
  if (!sameList(entry.acceptance, imported.acceptance)) {
    changed.push(conflict('entry-changed', `${at}.acceptance`,
      `${at}.acceptance for "${entry.key}" differs from what was imported. Keep the imported value, or import the changed work under a new feature.`))
  }
  return changed
}

/**
 * Plans how a parsed handoff manifest becomes Tickets in the store.
 * A manifest is all-or-nothing: any conflict or dropped entry refuses the whole import, and the plan names every entry at
 * fault. Entries already imported with identical content are reused, so a repeated import creates nothing. A feature keeps
 * the source and spec it was imported with, so a retro manifest cannot re-mark a feature's entries. Creation follows
 * dependency order (stable by manifest position), which dependency order may correct; each correction is reported.
 * @param plan - The parsed manifest.
 * @param tickets - Every Ticket already recorded.
 * @param location - The manifest file path and the ticket repository's root, which a relative spec is resolved and
 *   checked against; a relative spec with no repository is refused.
 * @returns The dependency-ordered items, what to create or reuse, conflicts, and order corrections.
 */
export function planHandoffImport(plan: HandoffPlan, tickets: readonly Ticket[], location: HandoffImportLocation = {}): HandoffImportPlan {
  const conflicts: HandoffImportConflict[] = []
  if (plan.tickets.length === 0) {
    conflicts.push(conflict('empty-manifest', '$.tickets', 'The handoff manifest lists no tickets, so there is nothing to import.'))
  }
  if (location.path !== undefined) {
    // The manifest is the versioned handoff artifact Q13 requires beside its spec, so a file import must name that file
    // inside the ticket repository. Accepting a draft directory or a file outside it would create Tickets from a plan
    // nothing versioned or reviewed.
    const repository = location.repository
    const absolute = repository === undefined ? undefined : resolve(repository, location.path)
    const inside = repository === undefined || absolute === undefined ? undefined
      : relative(repository, absolute).split(sep).join('/')
    const versioned = inside !== undefined && inside !== '' && !inside.startsWith('..') && !isAbsolute(inside)
    const directory = versioned ? basename(dirname(inside)) : undefined
    if (!versioned) {
      conflicts.push(conflict('manifest-location', '$.feature', repository === undefined
        ? 'A manifest read from a file must sit in the ticket repository at docs/specs/<feature>/superagent.yml; configure Execution → Repository first.'
        : `The manifest "${location.path}" is not inside the ticket repository ${repository}; keep it at docs/specs/<feature>/superagent.yml.`))
    } else if (directory !== plan.feature) {
      conflicts.push(conflict('feature-mismatch', '$.feature',
        `$.feature is "${plan.feature}", but the manifest sits in "${directory}/"; keep the manifest at docs/specs/<feature>/superagent.yml.`))
    } else if (inside !== `docs/specs/${plan.feature}/superagent.yml`) {
      conflicts.push(conflict('manifest-location', '$.feature',
        `The manifest sits at "${inside}"; keep the versioned handoff at docs/specs/${plan.feature}/superagent.yml.`))
    }
  }
  // The spec is the versioned artifact the manifest restates. A manifest given as text has no location of its own, but
  // its spec must still be a file under the feature's docs/specs directory (or a URL). A relative spec names no URL and
  // no repository is known, so it cannot be located or checked; refusing it is what keeps the documented location rule
  // from being skipped rather than merely unenforced.
  if (!remoteSpec(plan.spec)) {
    const repository = location.repository
    if (repository === undefined) {
      conflicts.push(conflict('spec-location', '$.spec',
        `$.spec "${plan.spec}" is a repository path, but no ticket repository is configured to resolve and check it. `
        + 'Set Execution → Repository to a checkout of the ticket repository, or name a URL spec.'))
    } else {
      const spec = isAbsolute(plan.spec) ? plan.spec : resolve(repository, plan.spec)
      const specInside = relative(repository, spec).split(sep).join('/')
      const inFeature = specInside !== '' && !specInside.startsWith('..') && !isAbsolute(specInside)
        && specInside.startsWith(`docs/specs/${plan.feature}/`)
      if (isAbsolute(plan.spec) || !inFeature) {
        conflicts.push(conflict('spec-location', '$.spec',
          `$.spec "${plan.spec}" must be the repository-relative path of a file under docs/specs/${plan.feature}/, or a URL.`))
      } else {
        const exists = location.exists ?? existsSync
        if (!exists(spec)) {
          conflicts.push(conflict('spec-missing', '$.spec',
            `$.spec "${plan.spec}" does not exist in the ticket repository ${repository}. Fix the path or import a manifest whose spec exists.`))
        }
      }
    }
  }

  const imported = new Map<string, Ticket>()
  for (const ticket of tickets) {
    if (ticket.handoff?.feature !== plan.feature) continue
    const previous = imported.get(ticket.handoff.key)
    if (previous) {
      conflicts.push(conflict('entry-changed', '$.tickets',
        `"${ticket.handoff.key}" maps to more than one imported Ticket (${previous.id}, ${ticket.id}); keep one Ticket per manifest key.`))
      continue
    }
    imported.set(ticket.handoff.key, ticket)
  }
  const manifestKeys = new Set(plan.tickets.map(entry => entry.key))
  const importedEntries = [...imported.values()]
  if (importedEntries.length && importedEntries.some(ticket => ticket.handoff!.spec !== plan.spec)) {
    conflicts.push(conflict('entry-changed', '$.spec',
      `Feature "${plan.feature}" was imported with spec "${importedEntries[0]!.handoff!.spec}"; this manifest names "${plan.spec}". Keep one spec per feature, or import the changed work under a new feature.`))
  }
  // The source is a feature-level marker: re-marking an imported feature would change what its Tickets count as.
  const importedWrongly = importedEntries.find(entry => handoffSourceOf(entry.handoff!) !== plan.source)
  if (importedWrongly) {
    conflicts.push(conflict('source-changed', '$.source',
      `Feature "${plan.feature}" was imported from ${sourceLabel(handoffSourceOf(importedWrongly.handoff!))}; this manifest marks it as ${sourceLabel(plan.source)}. Keep one source per feature, or import the work under a new feature.`))
  }
  for (const [entryKey, ticket] of imported) {
    if (manifestKeys.has(entryKey)) continue
    conflicts.push(conflict('entry-dropped', '$.tickets',
      `"${entryKey}" was imported for feature "${plan.feature}" (${ticket.id}) but this manifest does not list it. Keep it in the manifest; an import never removes a Ticket.`))
  }

  const indexOf = new Map(plan.tickets.map((entry, index) => [entry.key, index]))
  for (const [index, entry] of plan.tickets.entries()) {
    const ticketId = handoffTicketId(plan.feature, entry.key)
    const existing = imported.get(entry.key)
    if (existing) {
      if (existing.id !== ticketId) {
        conflicts.push(conflict('entry-changed', `$.tickets[${index}].key`,
          `"${entry.key}" was imported with Ticket id ${existing.id}, which is not the id this feature and key derive; keep the recorded feature and key.`))
      }
      conflicts.push(...changedFields(entry, existing.handoff!, index))
      continue
    }
    const collision = tickets.find(ticket => ticket.id === ticketId)
    if (collision) {
      conflicts.push(conflict('ticket-id-taken', `$.tickets[${index}].key`,
        `"${entry.key}" would use Ticket id ${ticketId}, which ${collision.id} already holds for another request; rename the feature or key.`))
    }
  }

  const placed = new Set<string>()
  const order: HandoffImportItem[] = []
  const orderNotes: string[] = []
  // Stable topological order: among the entries whose dependencies are already placed, take the earliest in the manifest.
  while (order.length < plan.tickets.length) {
    const next = plan.tickets.map((entry, index) => ({ entry, index }))
      .find(({ entry }) => !placed.has(entry.key) && entry.dependsOn.every(dependency => placed.has(dependency)))
    // The parser rejects cycles and unknown dependencies, so a remaining entry always has a place.
    if (!next) break
    const { entry, index } = next
    const later = entry.dependsOn.filter(dependency => (indexOf.get(dependency) ?? -1) > index)
    if (later.length) {
      orderNotes.push(`$.tickets[${index}] "${entry.key}" is listed before ${later.map(dependency =>
        `"${dependency}" (position ${indexOf.get(dependency)! + 1})`).join(', ')}, which it depends on; it was created after ${later.length === 1 ? 'it' : 'them'}.`)
    }
    placed.add(entry.key)
    const existing = imported.get(entry.key)
    order.push({ entry, ticketId: existing?.id ?? handoffTicketId(plan.feature, entry.key), existing: existing !== undefined })
  }

  const create = order.filter(item => !item.existing)
  const reuse = order.filter(item => item.existing)
  return { order, create, reuse, conflicts, orderNotes }
}

/**
 * The request text an imported Ticket carries: the manifest entry, its spec, its acceptance criteria and the Tickets that
 * must land first. It restates the manifest and adds no requirement of its own.
 * @param feature - The manifest's feature slug.
 * @param spec - The spec path or URL the manifest names.
 * @param entry - The entry being imported.
 * @param blockers - The Tickets its dependencies map to, in dependency order.
 * @returns Markdown the Ticket page shows and its worker receives as the assignment.
 */
export function handoffRequest(feature: string, spec: string, entry: HandoffTicket,
  blockers: readonly { key: string; ticketId: string }[]): string {
  const lines = [`Handoff feature "${feature}", ticket "${entry.key}".`, '', `Spec: ${spec}`, '']
  lines.push('Acceptance:')
  for (const item of entry.acceptance) lines.push(`- ${item}`)
  if (blockers.length) {
    lines.push('', 'Depends on these Tickets, which must merge before this one starts and before it merges:')
    for (const blocker of blockers) lines.push(`- "${blocker.key}" (${blocker.ticketId})`)
  }
  return lines.join('\n')
}
