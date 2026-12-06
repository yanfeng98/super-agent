/**
 * A completed design Ticket's handoff: the manifest facts the host states to the person, the exact phrases that ask for the
 * design-artifact merge and the manifest import, and the design Tickets that wait for those steps.
 */
import { designHandoffAction, type DesignHandoff, type DesignHandoffAction, type DesignManifestRecord, type Ticket } from '../core/index.ts'

export { designHandoffAction, type DesignHandoffAction }

/** The outcome the host reports for a design-handoff reply: the one-line answer, and whether it refused the request. */
export interface DesignHandoffOutcome {
  ticket_id: string
  action: DesignHandoffAction
  /** The one line the person reads. */
  text: string
  /** The files a `合并` carried. */
  files?: string[]
  /** True when the step did not run and `text` says what to do instead. */
  error?: true
}

/** The dependency order of a manifest's entries, stable by manifest position among entries whose dependencies are placed. */
function dependencyOrder(tickets: DesignManifestRecord['tickets']): DesignManifestRecord['tickets'] {
  const placed = new Set<string>()
  const order: DesignManifestRecord['tickets'] = []
  while (order.length < tickets.length) {
    const next = tickets.find(entry => !placed.has(entry.key)
      && entry.dependsOn.every(dependency => placed.has(dependency)))
    // The parser rejected cycles and unknown dependencies when the manifest was written, so a remaining entry has a place.
    if (!next) break
    placed.add(next.key)
    order.push(next)
  }
  return order
}

/**
 * The one-line conclusion a person is given when the design completes: how many slices the manifest lists and which one
 * can start first, followed by the two exact replies that carry the handoff forward. The person's question chooses the
 * language, so a Chinese design request gets a Chinese conclusion.
 * @param question - The design request, used only to choose the message language.
 * @param slices - The manifest's slice count.
 * @param frontier - The first slice whose dependencies are all empty.
 * @returns One line.
 */
export function designHandoffConclusion(question: string, slices: number, frontier: string): string {
  if (/[\u3400-\u9fff]/u.test(question)) {
    return `设计完成：共 ${slices} 个切片，最先能做的是 \`${frontier}\`；回复「合并」把设计产物并入 main，再回复「按清单做」开始。`
  }
  const noun = slices === 1 ? 'slice' : 'slices'
  return `Design complete: ${slices} ${noun}, start with \`${frontier}\`; reply "合并" to merge the design artifacts into `
    + 'main, then "按清单做" to import.'
}

/**
 * The handoff facts of the manifest the host wrote: its slices in dependency order, its frontier and the conclusion.
 * @param manifest - The manifest record the host kept on the Ticket.
 * @param question - The design request, which chooses the conclusion language.
 * @param at - When the host derived the facts.
 * @returns The facts.
 * @throws Error when no slice can start, which a validated manifest cannot produce.
 */
export function designHandoffFacts(manifest: DesignManifestRecord, question: string, at: string): DesignHandoff {
  const order = dependencyOrder(manifest.tickets)
  const frontier = order.find(entry => entry.dependsOn.length === 0)
  if (!frontier) throw new Error('The handoff manifest has no slice that can start; every entry waits for another')
  return { feature: manifest.feature, manifest: manifest.path, slices: order.map(entry => entry.key),
    frontier: frontier.key, conclusion: designHandoffConclusion(question, order.length, frontier.key), concludedAt: at }
}

/**
 * The design Tickets of one Thread whose handoff waits for an action, newest first. A Feishu message names its Thread,
 * which must be the Thread that asked for the design; a local request carries none, so every design Ticket waiting there
 * is a candidate.
 * @param tickets - Every recorded Ticket.
 * @param action - The step the person asked for.
 * @param scope - The Feishu Thread the message came from, when it came from one.
 * @param originThread - The Thread that asked for a design Ticket; a Ticket without one never matches a Feishu Thread.
 * @returns The Tickets that wait for the action, newest conclusion first.
 */
export function waitingDesignHandoffs(tickets: readonly Ticket[], action: DesignHandoffAction,
  scope: { threadKey?: string } = {}, originThread: (ticket: Ticket) => string | undefined): Ticket[] {
  return tickets.filter(ticket => {
    const handoff = ticket.design?.handoff
    if (!handoff || ticket.design?.abandoned || ticket.ended?.outcome !== 'completed') return false
    // A merge waits until it lands; an import also answers before the merge with the reply that lands the artifacts first.
    if (action === 'merge' ? handoff.merged || ticket.merged : handoff.imported) return false
    if (scope.threadKey === undefined) return true
    // The exact reply belongs to the Thread that asked for the design: the same words in another Thread of the chat
    // answer that Thread's own work, so they must stay ordinary conversation instead of landing this design.
    return originThread(ticket) === scope.threadKey
  }).sort((left, right) => right.design!.handoff!.concludedAt.localeCompare(left.design!.handoff!.concludedAt))
}
