/** The review gate: an ended Ticket's changes merge only after a person's approved review, through the panel's API. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mergeWorkspace, workspaceHead } from '../src/app/review.ts'
import { feishu, startRuntime, type Host } from './fixtures/host.ts'

vi.mock('../src/app/review.ts', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/app/review.ts')>()
  return { ...actual, mergeWorkspace: vi.fn(), workspaceHead: vi.fn() }
})

const HEAD = 'a'.repeat(40)
let h: Host
beforeEach(async () => {
  h = await startRuntime()
  vi.mocked(mergeWorkspace).mockReset().mockResolvedValue({ branch: 'agent/t', target: 'main', root: '/repo' })
  vi.mocked(workspaceHead).mockReset().mockResolvedValue(HEAD)
})
afterEach(async () => { await h.stop() })

/** Ends the Ticket with the captured review a merge reads, optionally with a decision already recorded. */
const ended = (id: string, review: { decision?: 'approved' | 'changes-requested'; note?: string; head?: string } = {}): void => {
  h.runtime.store.atomic(() => {
    const current = h.runtime.store.tickets.get(id)!
    current.ended = { at: '2026-11-19T00:00:00.000Z', by: 'executor', outcome: 'completed' }
    current.review = { capturedAt: '2026-11-19T00:00:30.000Z', head: HEAD,
      commits: [{ sha: HEAD.slice(0, 7), subject: '修复回归' }], files: [{ status: 'M', path: 'src/a.ts' }], dirty: [] }
    if (review.decision) {
      current.reviewed = { at: '2026-11-19T00:01:00.000Z', decision: review.decision, head: review.head ?? HEAD,
        by: 'operator', ...review.note ? { note: review.note } : {} }
    } else delete current.reviewed
    h.runtime.store.tickets.save(current)
  })
}
/** The ticket page's review and history, as the panel reads them. */
type Page = { reviewed?: { decision: string; head?: string; by?: string; note?: string };
  history: { code: string; decision?: string; by?: string; note?: string }[]; notes?: { id: string; by?: string }[];
  mergeError?: { error: string } }

it('walks a real Ticket from unreviewed to a refused merge, then to an approved merge', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  // Unreviewed: the merge tool refuses beside an unfinished Ticket, with the reason a person can act on.
  const refused = await h.api('POST', `tickets/${ticket.id}/merge`)
  expect(refused.status).toBe(400)
  expect(refused.body.error).toBe('The changes have no review yet; review them and approve them before merging')
  expect(mergeWorkspace).not.toHaveBeenCalled()
  expect(h.runtime.store.tickets.get(ticket.id)?.mergeError?.error).toMatch(/no review yet/)
  // Reviewing records the decision, the commit it covered, and who approved it, and the page can read all three.
  const reviewed = await h.api('POST', `tickets/${ticket.id}/review`, { decision: 'approved', note: '看过，没问题' })
  expect(reviewed).toMatchObject({ status: 200, body: { reviewed: true, decision: 'approved' } })
  const page = (await h.api('GET', `tickets/${ticket.id}`)).body as Page
  expect(page.reviewed).toMatchObject({ decision: 'approved', head: HEAD, by: 'operator', note: '看过，没问题' })
  expect(page.history).toContainEqual(expect.objectContaining({ code: 'reviewed', decision: 'approved', by: 'operator',
    note: '看过，没问题' }))
  // The same Ticket merges once its review is approved.
  const merged = await h.api('POST', `tickets/${ticket.id}/merge`)
  expect(merged).toMatchObject({ status: 200, body: { merged: true, branch: 'agent/t', target: 'main' } })
  expect(mergeWorkspace).toHaveBeenCalledTimes(1)
})

it('refuses a changes-requested review and names the reviewer and what they asked for', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id, { decision: 'changes-requested', note: '把按钮改成可选' })
  const refused = await h.api('POST', `tickets/${ticket.id}/merge`)
  expect(refused.status).toBe(400)
  expect(refused.body.error).toBe('A review by operator requested changes: "把按钮改成可选"; '
    + 'address them and approve the review before merging')
  expect(mergeWorkspace).not.toHaveBeenCalled()
})

it('refuses an approval that covers an earlier commit than the current review', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id, { decision: 'approved', head: 'b'.repeat(40) })
  const refused = await h.api('POST', `tickets/${ticket.id}/merge`)
  expect(refused.status).toBe(400)
  expect(refused.body.error).toBe(`The approved review covers the earlier commit ${'b'.repeat(8)}; `
    + `review the current changes at ${HEAD.slice(0, 8)} and approve them before merging`)
  expect(mergeWorkspace).not.toHaveBeenCalled()
})

it('names an open review note and its author, and merges once it is resolved', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id, { decision: 'approved' })
  const noted = await h.api('POST', `tickets/${ticket.id}/notes`, { file: 'src/a.ts', line: 3, text: '改成可选' })
  expect(noted.status).toBe(200)
  expect((noted.body as { notes: { by?: string }[] }).notes[0]?.by).toBe('operator')
  const refused = await h.api('POST', `tickets/${ticket.id}/merge`)
  expect(refused.status).toBe(400)
  expect(refused.body.error).toBe('1 review note still open (src/a.ts:3 by operator: "改成可选"); resolve it before merging')
  await h.api('POST', `tickets/${ticket.id}/notes/resolve`, { resolved: true })
  expect(await h.api('POST', `tickets/${ticket.id}/merge`)).toMatchObject({ status: 200, body: { merged: true } })
})

it('retries a queued merge on its own once the review is approved', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  h.runtime.queueMerges([ticket.id], {})
  await h.runtime.runMergeQueue()
  expect(mergeWorkspace).not.toHaveBeenCalled()
  expect(h.runtime.mergeQueue().items[0]?.error).toMatchObject({ code: 'review',
    message: 'The changes have no review yet; review them and approve them before merging' })
  // The queue keeps the entry and retries it after the person opens the gate, without another request.
  h.runtime.reviewTicket(ticket.id, 'approved')
  await h.runtime.runMergeQueue()
  expect(h.runtime.store.tickets.get(ticket.id)?.merged).toBeDefined()
  expect(h.runtime.mergeQueue().items).toEqual([])
})
