/** Merging from the main Session: one request rebases a branch the repository moved past and runs the check it needs. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { captureReview, discardWorkspace, mergeWorkspace, patchFingerprint, pushLanded, pushWorkspace, RebaseConflictError, rebaseWorkspace, RevertConflictError, revertWorkspace, targetContained, uncommittedPaths, workspaceDiff, workspaceFacts, workspaceHead } from '../src/app/review.ts'
import { workspaceCheck, workspaceChecks } from '../src/app/check.ts'
import { queuedMerges } from '../src/app/merge-queue.ts'
import { feishu, startRuntime, type Host } from './fixtures/host.ts'

vi.mock('../src/app/check.ts', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/app/check.ts')>()
  return { ...actual, workspaceCheck: vi.fn(), workspaceChecks: vi.fn() }
})
vi.mock('../src/app/review.ts', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/app/review.ts')>()
  return { ...actual, mergeWorkspace: vi.fn(), targetContained: vi.fn(), workspaceHead: vi.fn(), captureReview: vi.fn(),
    rebaseWorkspace: vi.fn(), discardWorkspace: vi.fn(), pushLanded: vi.fn(), pushWorkspace: vi.fn(), revertWorkspace: vi.fn(), patchFingerprint: vi.fn(),
    workspaceDiff: vi.fn(), workspaceFacts: vi.fn(), uncommittedPaths: vi.fn() }
})

let h: Host
beforeEach(async () => {
  h = await startRuntime()
  vi.mocked(targetContained).mockReset().mockResolvedValue(true)
  vi.mocked(mergeWorkspace).mockReset().mockResolvedValue({ branch: 'agent/t', target: 'main', root: '/repo' })
  vi.mocked(workspaceHead).mockReset().mockResolvedValue('approved-head')
  vi.mocked(captureReview).mockReset().mockResolvedValue(
    { capturedAt: '2026-11-19T00:03:00.000Z', head: 'new', commits: [], files: [], dirty: [] })
  vi.mocked(rebaseWorkspace).mockReset().mockResolvedValue({ branch: 'agent/t', target: 'main', base: 'base' })
  vi.mocked(discardWorkspace).mockReset().mockResolvedValue(undefined)
  vi.mocked(pushWorkspace).mockReset().mockResolvedValue(undefined)
  vi.mocked(pushLanded).mockReset().mockResolvedValue(undefined)
  vi.mocked(revertWorkspace).mockReset().mockResolvedValue({ target: 'main', head: 'undo-sha' })
  vi.mocked(workspaceChecks).mockReset().mockResolvedValue(passingRuns('2026-11-19T00:02:00.000Z'))
  vi.mocked(patchFingerprint).mockReset().mockResolvedValue('same-changes')
  vi.mocked(workspaceDiff).mockReset().mockResolvedValue({ diff: '', truncated: false, files: [] })
  vi.mocked(workspaceFacts).mockReset().mockResolvedValue(undefined)
  // A merged Ticket's checkout normally holds nothing after the merge, so its removal proceeds in these tests.
  vi.mocked(uncommittedPaths).mockReset().mockResolvedValue([])
})
afterEach(async () => { await h.stop() })
/** A passing run of the configured checks, as the runtime records them. */
const passingRuns = (at: string): { runs: { name: string; command: string; ok: boolean; exitCode: number; at: string; output: string }[];
  aggregate: { command: string; ok: boolean; exitCode: number; at: string; output: string } } => {
  const check = { command: 'pnpm test', ok: true, exitCode: 0, at, output: 'passed' }
  return { runs: [{ name: 'pnpm test', ...check }], aggregate: check }
}
/** A failing run of the configured checks. */
const failingRuns = (at: string, output = '1 test failed'): ReturnType<typeof passingRuns> => {
  const check = { command: 'pnpm test', ok: false, exitCode: 1, at, output }
  return { runs: [{ name: 'pnpm test', ...check }], aggregate: check }
}
/** Notices injected into the main Session, parsed from the message text. */
const notices = () => h.agents.get(h.runtime.masterId)!.inject.mock.calls
  .map(([message]) => JSON.parse(message.content.map(block => block.type === 'text' ? block.text : '').join('')) as Record<string, unknown>)

/** Ends the accepted ticket without running a worker, with the approved review a merge requires, which is where a merge starts. */
const ended = (id: string): void => {
  h.runtime.store.atomic(() => {
    const current = h.runtime.store.tickets.get(id)!
    current.ended = { at: '2026-11-19T00:00:00.000Z', by: 'executor', outcome: 'completed' }
    current.review = { capturedAt: '2026-11-19T00:03:00.000Z', head: 'approved-head', commits: [], files: [], dirty: [] }
    current.reviewed = { at: '2026-11-19T00:04:00.000Z', decision: 'approved', head: 'approved-head', by: 'operator' }
    h.runtime.store.tickets.save(current)
  })
}
const configureCheck = (command: string): void => {
  const settings = h.runtime.store.settings()
  h.runtime.store.saveSettings({ ...settings, executor: { ...settings.executor, check: command } })
}

it('starts a Ticket whose start dependency just merged', async () => {
  const { ticket: blocker } = await h.acceptedTicket(feishu('1', '@bot 先做 A'))
  const { ticket: dependent } = await h.acceptedTicket(feishu('2', '@bot 再做 B'))
  ended(blocker.id)
  h.runtime.store.atomic(() => {
    const current = h.runtime.store.tickets.get(dependent.id)!
    current.startAfter = [blocker.id]
    current.assignments = current.assignments.map(item => ({ ...item, state: 'pending', startedAt: undefined }))
    h.runtime.store.tickets.save(current)
  })
  const enqueue = vi.spyOn(h.runtime.effects, 'enqueue')
  await h.runtime.mergeTicket(blocker.id)
  const assignment = h.runtime.store.tickets.get(dependent.id)!.assignments[0]!
  expect(enqueue).toHaveBeenCalledWith('launch', assignment.id, { ticketId: dependent.id, assignmentId: assignment.id })
})

it('rebases a branch the repository moved past, runs the configured check, and merges', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  configureCheck('pnpm test')
  vi.mocked(targetContained).mockResolvedValue(false)
  const rebase = vi.spyOn(h.runtime, 'rebaseTicket').mockResolvedValue({ branch: 'agent/t', target: 'main' })
  const check = vi.spyOn(h.runtime, 'checkTicket').mockResolvedValue(
    { command: 'pnpm test', ok: true, exitCode: 0, at: '2026-11-19T00:01:00.000Z', output: 'passed' })
  expect(await h.runtime.mergeTicket(ticket.id)).toMatchObject({ branch: 'agent/t', target: 'main', rebased: true })
  expect(rebase).toHaveBeenCalledWith(ticket.id, 'panel')
  expect(check).toHaveBeenCalledWith(ticket.id)
  const order = (mock: { mock: { invocationCallOrder: number[] } }) => mock.mock.invocationCallOrder[0]!
  expect(order(rebase)).toBeLessThan(order(check))
  expect(order(check)).toBeLessThan(order(vi.mocked(mergeWorkspace)))
  expect(h.runtime.store.tickets.get(ticket.id)?.merged).toMatchObject({ branch: 'agent/t', target: 'main' })
  // A squash or merge commit carries the Ticket's title and number, not only the branch name.
  const message = vi.mocked(mergeWorkspace).mock.calls.at(-1)?.[5]
  expect(message).toContain(h.runtime.store.tickets.get(ticket.id)!.title)
  expect(message).toContain(`Ticket ${h.runtime.store.tickets.number(ticket.id)}`)
})

it('records the workspace facts and review of an ended ticket that had none, so an adopted branch can be reviewed and merged', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  h.runtime.store.atomic(() => {
    const current = h.runtime.store.tickets.get(ticket.id)!
    delete current.execution!.base
    delete current.execution!.target
    delete current.review
    delete current.reviewed
    h.runtime.store.tickets.save(current)
  })
  vi.mocked(workspaceFacts).mockResolvedValue({ branch: 'feat/rea-builtin', head: 'head', root: '/repo', target: 'main', base: 'fork' })
  // The adopted review names the branch head, which the merge re-reads before its gates.
  vi.mocked(workspaceHead).mockResolvedValue('new')
  await expect(h.runtime.mergeTicket(ticket.id)).rejects.toThrow(/have no review yet/)
  expect(h.runtime.store.tickets.get(ticket.id)!.execution).toMatchObject({ base: 'fork', target: 'main' })
  expect(h.runtime.store.tickets.get(ticket.id)!.review).toMatchObject({ head: 'new' })
  expect(mergeWorkspace).not.toHaveBeenCalled()
  h.runtime.reviewTicket(ticket.id, 'approved')
  await h.runtime.mergeTicket(ticket.id)
  expect(mergeWorkspace).toHaveBeenCalled()
})

it('reports a failed check and does not merge the rebased branch', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  configureCheck('pnpm test')
  vi.mocked(targetContained).mockResolvedValue(false)
  vi.spyOn(h.runtime, 'rebaseTicket').mockResolvedValue({ branch: 'agent/t', target: 'main' })
  vi.spyOn(h.runtime, 'checkTicket').mockResolvedValue(
    { command: 'pnpm test', ok: false, exitCode: 1, at: '2026-11-19T00:01:00.000Z', output: 'one test failed' })
  await expect(h.runtime.mergeTicket(ticket.id)).rejects.toThrow(/check failed \(exit 1\).*one test failed/s)
  expect(mergeWorkspace).not.toHaveBeenCalled()
  expect(h.runtime.store.tickets.get(ticket.id)?.merged).toBeUndefined()
})

it('hands a conflicting rebase to the worker instead of leaving the person a second step', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  vi.mocked(targetContained).mockResolvedValue(false)
  vi.mocked(rebaseWorkspace).mockRejectedValue(new RebaseConflictError('main', ['a.txt', 'b.txt']))
  await expect(h.runtime.mergeTicket(ticket.id))
    .rejects.toThrow(/conflicts in a\.txt, b\.txt; the worker was told and is resolving it/)
  // The ticket takes the conflict back under its Mandate, so its worker resumes without a message from the person.
  const resumed = h.runtime.store.tickets.get(ticket.id)!
  expect(resumed.ended).toBeUndefined()
  expect(resumed.reviewed).toBeUndefined()
  expect(resumed.review).toBeUndefined()
  expect(resumed.inputs).toContainEqual(expect.objectContaining({ kind: 'text', text: expect.stringContaining('git rebase main') }))
  expect(resumed.inputs).toContainEqual(expect.objectContaining({ kind: 'text', text: expect.stringContaining('a.txt, b.txt') }))
  // The worker reads the conflict, in a new Assignment, rather than the person carrying it over.
  await h.runtime.idle()
  expect(resumed.assignments).toHaveLength(2)
  expect(h.deliveries.mock.calls.map(([call]) => call.text))
    .toContainEqual(expect.stringContaining('Rebasing the ticket branch onto main to merge it conflicts in a.txt, b.txt'))
  expect(mergeWorkspace).not.toHaveBeenCalled()
  expect(pushWorkspace).not.toHaveBeenCalled()
})

it('keeps the plain conflict report while processing is paused, which starts no work', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  const settings = h.runtime.store.settings()
  h.runtime.store.saveSettings({ ...settings, paused: true })
  vi.mocked(targetContained).mockResolvedValue(false)
  vi.mocked(rebaseWorkspace).mockRejectedValue(new RebaseConflictError('main', ['a.txt']))
  await expect(h.runtime.mergeTicket(ticket.id))
    .rejects.toThrow(/^Rebasing onto main conflicts in a\.txt; the Ticket branch keeps its commits$/)
  expect(h.runtime.store.tickets.get(ticket.id)?.ended).toBeDefined()
})

it('keeps the plain conflict report for a stopped ticket, which takes no new work', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  h.runtime.store.atomic(() => {
    const current = h.runtime.store.tickets.get(ticket.id)!
    current.ended = { at: '2026-11-19T00:00:00.000Z', by: 'human', outcome: 'stopped' }
    h.runtime.store.tickets.save(current)
  })
  vi.mocked(targetContained).mockResolvedValue(false)
  vi.mocked(rebaseWorkspace).mockRejectedValue(new RebaseConflictError('main', ['a.txt']))
  await expect(h.runtime.mergeTicket(ticket.id))
    .rejects.toThrow(/^Rebasing onto main conflicts in a\.txt; the Ticket branch keeps its commits$/)
  expect(h.runtime.store.tickets.get(ticket.id)?.ended?.by).toBe('human')
})

it('refuses to queue or stand a merge of a stopped ticket, which only an explicit request merges', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  h.runtime.store.atomic(() => {
    const current = h.runtime.store.tickets.get(ticket.id)!
    current.ended = { at: '2026-11-19T00:00:00.000Z', by: 'human', outcome: 'stopped' }
    h.runtime.store.tickets.save(current)
  })
  expect(() => h.runtime.queueMerges([ticket.id], {})).toThrow(/stopped/)
  expect(() => h.runtime.autoMergeTicket(ticket.id, {})).toThrow(/stopped/)
  await expect(h.runtime.mergeTicket(ticket.id, 'ff', {}, 'auto')).rejects.toThrow(/stopped/)
  expect(mergeWorkspace).not.toHaveBeenCalled()
})

it('pushes the merged branch when the person asked for a push, and reports a push it cannot make', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  expect(await h.runtime.mergeTicket(ticket.id, 'ff', { push: true }))
    .toEqual({ branch: 'agent/t', target: 'main', cleaned: true, pushed: true })
  expect(pushWorkspace).toHaveBeenCalled()
  const { ticket: other } = await h.acceptedTicket(feishu('2', '@bot 再修一个'))
  ended(other.id)
  vi.mocked(pushWorkspace).mockRejectedValueOnce(new Error('fatal: no upstream branch'))
  // The merge stands; the push's refusal is what the report adds.
  expect(await h.runtime.mergeTicket(other.id, 'ff', { push: true }))
    .toMatchObject({ branch: 'agent/t', target: 'main', pushError: 'fatal: no upstream branch' })
  expect(h.runtime.store.tickets.get(other.id)?.merged).toBeDefined()
})

it('clears an approval the merge rebase changed and refuses until the new changes are approved', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  vi.mocked(targetContained).mockResolvedValue(false)
  vi.mocked(patchFingerprint).mockReset().mockResolvedValueOnce('approved-changes').mockResolvedValueOnce('rebased-changes')
  await expect(h.runtime.mergeTicket(ticket.id))
    .rejects.toThrow(/Rebasing the Ticket branch onto main changed the approved changes; review them and approve again before merging/)
  expect(rebaseWorkspace).toHaveBeenCalled()
  expect(h.runtime.store.tickets.get(ticket.id)?.reviewed).toBeUndefined()
  expect(mergeWorkspace).not.toHaveBeenCalled()
})

it('removes the merged worktree and branch without being asked, leaving nothing behind', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  const cleanup = vi.spyOn(h.runtime, 'cleanupTicket').mockResolvedValue()
  expect(await h.runtime.mergeTicket(ticket.id))
    .toEqual({ branch: 'agent/t', target: 'main', cleaned: true })
  expect(cleanup).toHaveBeenCalledWith(ticket.id, 'panel')
})

it('keeps the merged worktree when the person asked to keep it', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  const cleanup = vi.spyOn(h.runtime, 'cleanupTicket').mockResolvedValue()
  expect(await h.runtime.mergeTicket(ticket.id, 'ff', { cleanup: false }))
    .toEqual({ branch: 'agent/t', target: 'main' })
  expect(cleanup).not.toHaveBeenCalled()
})

it('keeps a merged worktree that still holds uncommitted work, naming it', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  vi.mocked(uncommittedPaths).mockResolvedValue(['src/app.ts', 'notes.md'])
  const cleanup = vi.spyOn(h.runtime, 'cleanupTicket').mockResolvedValue()
  const result = await h.runtime.mergeTicket(ticket.id)
  expect(result.kept).toMatch(/still holds uncommitted changes \(src\/app\.ts, notes\.md\)/)
  expect(cleanup).not.toHaveBeenCalled()
  // The merge stands, and the page states why its checkout stayed after the chat has scrolled away.
  const merged = h.runtime.store.tickets.get(ticket.id)!
  expect(merged.merged).toBeDefined()
  expect(merged.merged?.kept).toBe(result.kept)
})

it('reports a cleanup git refused after the merge already moved the branch', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  vi.spyOn(h.runtime, 'cleanupTicket').mockRejectedValue(new Error('git cannot remove it'))
  const result = await h.runtime.mergeTicket(ticket.id)
  expect(result.kept).toBe('removing it failed: git cannot remove it')
  expect(h.runtime.store.tickets.get(ticket.id)?.merged).toBeDefined()
})

it('captures a branch that gained commits after its ending and refuses until the new changes are approved', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  h.runtime.store.atomic(() => {
    const current = h.runtime.store.tickets.get(ticket.id)!
    current.review = { capturedAt: '2026-11-19T00:01:00.000Z', head: 'old', commits: [], files: [], dirty: [] }
    h.runtime.store.tickets.save(current)
  })
  configureCheck('pnpm test')
  vi.mocked(workspaceHead).mockResolvedValue('new')
  await expect(h.runtime.mergeTicket(ticket.id)).rejects.toThrow(/changed after its review \(now new\)/)
  expect(captureReview).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: ticket.id }), expect.anything())
  expect(h.runtime.store.tickets.get(ticket.id)?.review?.head).toBe('new')
  expect(h.runtime.store.tickets.get(ticket.id)?.reviewed).toBeUndefined()
  expect(mergeWorkspace).not.toHaveBeenCalled()
  // The approval of the old tree does not cover the new one, so a person approves again; the check then runs on the new tree.
  const check = vi.spyOn(h.runtime, 'checkTicket').mockResolvedValue(
    { command: 'pnpm test', ok: true, exitCode: 0, at: '2026-11-19T00:04:00.000Z', output: 'passed' })
  h.runtime.reviewTicket(ticket.id, 'approved')
  expect(await h.runtime.mergeTicket(ticket.id)).toMatchObject({ branch: 'agent/t', target: 'main' })
  expect(check).toHaveBeenCalledWith(ticket.id)
})

it('keeps a changes-requested decision and names it when the branch changed after that review', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  h.runtime.store.atomic(() => {
    const current = h.runtime.store.tickets.get(ticket.id)!
    current.review = { capturedAt: '2026-11-19T00:01:00.000Z', head: 'old', commits: [], files: [], dirty: [] }
    current.reviewed = { at: '2026-11-19T00:02:00.000Z', decision: 'changes-requested', head: 'old', by: 'operator',
      note: '把按钮改成可选' }
    h.runtime.store.tickets.save(current)
  })
  vi.mocked(workspaceHead).mockResolvedValue('new')
  await expect(h.runtime.mergeTicket(ticket.id)).rejects.toThrow(
    /The Ticket branch changed after its review \(now new\)\. A review by operator requested changes: "把按钮改成可选"/)
  // The request for changes stays the decision a person must address, so the next attempt still names it.
  expect(h.runtime.store.tickets.get(ticket.id)?.review?.head).toBe('new')
  expect(h.runtime.store.tickets.get(ticket.id)?.reviewed).toMatchObject({ decision: 'changes-requested', head: 'old' })
  expect(mergeWorkspace).not.toHaveBeenCalled()
})

it('waits for a ticket it is blocked by to merge first', async () => {
  const { ticket: blocker } = await h.acceptedTicket(feishu('1', '@bot 先做前置'))
  const { ticket: blocked } = await h.acceptedTicket(feishu('2', '@bot 再做后续'))
  h.runtime.blockTicket(blocked.id, blocker.id, true)
  ended(blocked.id)
  await expect(h.runtime.mergeTicket(blocked.id)).rejects.toThrow(new RegExp(`Blocked by ${blocker.id}`))
  expect(mergeWorkspace).not.toHaveBeenCalled()
  // Once the blocker's branch has landed, the blocked ticket merges.
  h.runtime.store.atomic(() => {
    const current = h.runtime.store.tickets.get(blocker.id)!
    current.merged = { at: '2026-11-19T00:05:00.000Z', branch: 'agent/b', target: 'main' }
    h.runtime.store.tickets.save(current)
  })
  expect(await h.runtime.mergeTicket(blocked.id)).toEqual({ branch: 'agent/t', target: 'main', cleaned: true })
})

it('names a discarded blocker as a dependency to remove rather than merge', async () => {
  const { ticket: blocker } = await h.acceptedTicket(feishu('1', '@bot 先做前置'))
  const { ticket: blocked } = await h.acceptedTicket(feishu('2', '@bot 再做后续'))
  h.runtime.blockTicket(blocked.id, blocker.id, true)
  ended(blocked.id)
  h.runtime.store.atomic(() => {
    const current = h.runtime.store.tickets.get(blocker.id)!
    current.discarded = { at: '2026-11-19T00:05:00.000Z' }
    h.runtime.store.tickets.save(current)
  })
  await expect(h.runtime.mergeTicket(blocked.id)).rejects.toThrow(/discarded Ticket never merges/)
})

it('rebases and discards a blocked ticket, which only the merge waits on', async () => {
  const { ticket: blocker } = await h.acceptedTicket(feishu('1', '@bot 先做前置'))
  const { ticket: blocked } = await h.acceptedTicket(feishu('2', '@bot 再做后续'))
  h.runtime.blockTicket(blocked.id, blocker.id, true)
  ended(blocked.id)
  expect(await h.runtime.rebaseTicket(blocked.id)).toEqual({ branch: 'agent/t', target: 'main' })
  expect(rebaseWorkspace).toHaveBeenCalled()
  expect(await h.runtime.discardTicket(blocked.id)).toBeUndefined()
  expect(discardWorkspace).toHaveBeenCalled()
})

it('refuses a ticket that waits for itself', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 先做前置'))
  expect(() => h.runtime.blockTicket(ticket.id, ticket.id, true)).toThrow(/wait for itself/)
})

it('refuses a dependency that would make two tickets wait for each other', async () => {
  const { ticket: first } = await h.acceptedTicket(feishu('1', '@bot 先做前置'))
  const { ticket: second } = await h.acceptedTicket(feishu('2', '@bot 再做后续'))
  h.runtime.blockTicket(second.id, first.id, true)
  expect(() => h.runtime.blockTicket(first.id, second.id, true)).toThrow(/wait for the other/)
  expect(h.runtime.store.tickets.get(first.id)?.blockedBy).toBeUndefined()
})

it('merges a branch the repository already contains without rebasing or checking', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  const rebase = vi.spyOn(h.runtime, 'rebaseTicket')
  expect(await h.runtime.mergeTicket(ticket.id)).toEqual({ branch: 'agent/t', target: 'main', cleaned: true })
  expect(rebase).not.toHaveBeenCalled()
})

it('records which interface merged, the commit it left, and the remote answer to a push', async () => {
  vi.mocked(mergeWorkspace).mockResolvedValue({ branch: 'agent/t', target: 'main', head: 'merged-sha', root: '/repo' })
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  vi.mocked(pushWorkspace).mockRejectedValueOnce(new Error('fatal: no upstream branch'))
  await expect(h.runtime.mergeTicket(ticket.id, 'ff', { push: true })).resolves.toMatchObject({ pushError: 'fatal: no upstream branch' })
  // The panel is the default interface, and the failed push is part of the record instead of only of the report.
  expect(h.runtime.store.tickets.get(ticket.id)?.merged).toMatchObject({ via: 'panel', head: 'merged-sha', root: '/repo',
    push: { ok: false, error: 'fatal: no upstream branch', via: 'panel' } })
  // The panel keeps the outcome even when the person has left the chat that asked.
  expect(h.runtime.notifications().items).toContainEqual(expect.objectContaining({ kind: 'merged', ticketId: ticket.id,
    text: expect.stringContaining('the push failed: fatal: no upstream branch'),
    merge: { target: 'main', head: 'merged-sha' } }))
})

it('records that the main Session asked for the merge, which may name the ticket by number', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  await h.runtime.mergeTicket('T-0001', 'ff', {}, 'chat')
  expect(h.runtime.store.tickets.get(ticket.id)?.merged?.via).toBe('chat')
})

it('carries out a standing merge request and clears it once the merge lands', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  expect(h.runtime.autoMergeTicket(ticket.id, {})).toMatchObject({ autoMerge: { attempts: 0 } })
  await h.runtime.runAutoMerge()
  const merged = h.runtime.store.tickets.get(ticket.id)!
  expect(merged.merged).toMatchObject({ branch: 'agent/t', target: 'main', via: 'auto' })
  expect(merged.autoMerge).toBeUndefined()
  await vi.waitFor(() => expect(notices().some(item => 'auto_merged' in item)).toBe(true))
})

it('waits for a dependency without using up a standing merge request', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  const { ticket: blocker } = await h.acceptedTicket(feishu('2', '@bot 先做这个'))
  ended(ticket.id)
  ended(blocker.id)
  h.runtime.blockTicket(ticket.id, blocker.id, true)
  h.runtime.autoMergeTicket(ticket.id, {})
  await h.runtime.runAutoMerge()
  const waiting = h.runtime.store.tickets.get(ticket.id)!
  expect(waiting.merged).toBeUndefined()
  // The dependency gate waits for another Ticket, so it does not count toward the attempts that end the request.
  expect(waiting.autoMerge).toMatchObject({ attempts: 0, last: { error: expect.stringMatching(/Blocked by/) } })
  expect(Date.parse(waiting.autoMerge!.next!) - Date.parse(waiting.autoMerge!.last!.at)).toBe(60_000)
  // The person hears the first gate; the next pass waits for the recorded delay rather than running the check again.
  await vi.waitFor(() => expect(notices().some(item => 'auto_merge_blocked' in item)).toBe(true))
  await h.runtime.runAutoMerge()
  expect(h.runtime.store.tickets.get(ticket.id)?.autoMerge?.attempts).toBe(0)
  // Once the dependency lands, the standing request merges on its own.
  await h.runtime.mergeTicket(blocker.id)
  h.runtime.store.atomic(() => {
    const current = h.runtime.store.tickets.get(ticket.id)!
    current.autoMerge = { ...current.autoMerge!, next: '2026-11-19T00:00:00.000Z' }
    h.runtime.store.tickets.save(current)
  })
  await h.runtime.runAutoMerge()
  expect(h.runtime.store.tickets.get(ticket.id)?.merged).toMatchObject({ via: 'auto' })
})

it('gives up on a standing merge request after its attempts run out', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  h.runtime.store.atomic(() => {
    const current = h.runtime.store.tickets.get(ticket.id)!
    current.autoMerge = { at: '2026-11-19T00:00:00.000Z', attempts: 7, last: { at: '2026-11-19T00:00:00.000Z', error: 'The check failed' } }
    h.runtime.store.tickets.save(current)
  })
  // A gate that needs new work counts, so a check that keeps failing eventually ends the request.
  const merge = vi.spyOn(h.runtime, 'mergeTicket').mockRejectedValue(new Error('The configured check failed'))
  await h.runtime.runAutoMerge()
  expect(h.runtime.store.tickets.get(ticket.id)?.autoMerge).toBeUndefined()
  await vi.waitFor(() => expect(notices().some(item => 'auto_merge_gave_up' in item)).toBe(true))
  expect(h.runtime.notifications().items).toContainEqual(expect.objectContaining({ kind: 'automerge', ticketId: ticket.id }))
  merge.mockRestore()
})

it('gives up on a dependency that was discarded instead of waiting forever', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  const { ticket: blocker } = await h.acceptedTicket(feishu('2', '@bot 先做这个'))
  ended(ticket.id)
  h.runtime.blockTicket(ticket.id, blocker.id, true)
  h.runtime.store.atomic(() => {
    const current = h.runtime.store.tickets.get(ticket.id)!
    current.autoMerge = { at: '2026-11-19T00:00:00.000Z', attempts: 7,
      last: { at: '2026-11-19T00:00:00.000Z', error: 'Blocked by T-0002' } }
    h.runtime.store.tickets.save(current)
    // A discarded dependency never merges, so its gate is the one that still counts toward giving up.
    const other = h.runtime.store.tickets.get(blocker.id)!
    other.discarded = { at: '2026-11-19T00:00:00.000Z' }
    h.runtime.store.tickets.save(other)
  })
  await h.runtime.runAutoMerge()
  expect(h.runtime.store.tickets.get(ticket.id)?.autoMerge).toBeUndefined()
  await vi.waitFor(() => expect(notices().some(item => 'auto_merge_gave_up' in item)).toBe(true))
})

it('cancels a standing merge request, and a person stopping the ticket clears it', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  h.runtime.autoMergeTicket(ticket.id, {})
  expect(h.runtime.cancelAutoMerge(ticket.id).autoMerge).toBeUndefined()
  // No later pass picks the request up again.
  expect(h.runtime.engine.dueAutoMerge()).toEqual([])
  h.runtime.autoMergeTicket(ticket.id, {})
  // A stop withdraws the request with the ticket's mandate.
  h.runtime.engine.stopTicket(ticket.id)
  expect(h.runtime.store.tickets.get(ticket.id)?.autoMerge).toBeUndefined()
  expect(h.runtime.engine.dueAutoMerge()).toEqual([])
})

it('undoes a recorded merge on the branch it moved, and records the reverting commit', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  vi.mocked(mergeWorkspace).mockResolvedValue({ branch: 'agent/t', target: 'main', head: 'merged-sha', base: 'before-sha',
    root: '/repo' })
  await h.runtime.mergeTicket('T-0001')
  const merged = h.runtime.store.tickets.get(ticket.id)!.merged!
  expect(merged).toMatchObject({ root: '/repo', base: 'before-sha' })
  // A fast-forward merge moved the target through the Ticket's commits, so the base travels with the revert.
  expect(merged.strategy).toBeUndefined()
  expect(await h.runtime.revertTicket('T-0001')).toEqual({ ticket_id: ticket.id, branch: 'agent/t', target: 'main', commit: 'undo-sha' })
  expect(revertWorkspace).toHaveBeenCalledWith(expect.anything(), '/repo', expect.anything(), merged.head, 'main',
    merged.base)
  expect(h.runtime.store.tickets.get(ticket.id)?.reverted).toMatchObject({ commit: 'undo-sha', target: 'main',
    merge: merged.head, via: 'panel' })
  expect(h.runtime.notifications().items).toContainEqual(expect.objectContaining({ kind: 'reverted', ticketId: ticket.id }))
  // The undone merge leaves the Ticket mergeable again, and the revert keeps which commit it undid.
  expect(h.runtime.store.tickets.get(ticket.id)?.merged).toBeUndefined()
  await h.runtime.mergeTicket(ticket.id)
  expect(h.runtime.store.tickets.get(ticket.id)?.merged).toBeDefined()
  await expect(h.runtime.revertTicket(ticket.id)).resolves.toMatchObject({ commit: 'undo-sha' })
  // With nothing merged, there is nothing to undo.
  await expect(h.runtime.revertTicket(ticket.id)).rejects.toThrow(/Only a merged ticket/)
})

it('pushes the reverting commit when the person asked for both, and keeps a failed push for a retry', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  vi.mocked(mergeWorkspace).mockResolvedValue({ branch: 'agent/t', target: 'main', head: 'merged-sha', root: '/repo' })
  await h.runtime.mergeTicket(ticket.id)
  expect(await h.runtime.revertTicket(ticket.id, 'panel', { push: true }))
    .toEqual({ ticket_id: ticket.id, branch: 'agent/t', target: 'main', commit: 'undo-sha', pushed: true })
  expect(pushWorkspace).toHaveBeenCalledWith(expect.anything(), '/repo', expect.anything(), 'main')
  // The revert keeps the repository and the remote's answer, so a failed push is retried after the worktree is gone.
  expect(h.runtime.store.tickets.get(ticket.id)?.reverted).toMatchObject({ root: '/repo', push: { ok: true, via: 'panel' } })
  await h.runtime.mergeTicket(ticket.id)
  vi.mocked(pushWorkspace).mockRejectedValueOnce(new Error('fatal: no upstream branch'))
  expect(await h.runtime.revertTicket(ticket.id, 'panel', { push: true }))
    .toMatchObject({ pushError: 'fatal: no upstream branch' })
  expect(h.runtime.store.tickets.get(ticket.id)?.reverted)
    .toMatchObject({ push: { ok: false, error: 'fatal: no upstream branch' } })
})

it('pushes a revert from the panel after the worktree is gone', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  vi.mocked(mergeWorkspace).mockResolvedValue({ branch: 'agent/t', target: 'main', head: 'merged-sha', root: '/repo' })
  await h.runtime.mergeTicket(ticket.id)
  await h.runtime.revertTicket(ticket.id)
  expect(h.runtime.store.tickets.get(ticket.id)?.reverted?.push).toBeUndefined()
  expect(await h.runtime.pushTicket('T-0001')).toEqual({ ticket_id: ticket.id, pushed: true })
  expect(pushWorkspace).toHaveBeenLastCalledWith(expect.anything(), '/repo', expect.anything(), 'main')
  expect(h.runtime.store.tickets.get(ticket.id)?.reverted?.push).toMatchObject({ ok: true, via: 'panel' })
})

it('reports a conflicting revert without changing the branch, and refuses a ticket without a merge', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  vi.mocked(mergeWorkspace).mockResolvedValue({ branch: 'agent/t', target: 'main', head: 'merged-sha', root: '/repo' })
  await h.runtime.mergeTicket(ticket.id)
  vi.mocked(revertWorkspace).mockRejectedValueOnce(new RevertConflictError('a.txt', ['a.txt']))
  await expect(h.runtime.revertTicket(ticket.id)).rejects.toThrow(/conflicts in a\.txt/)
  expect(h.runtime.store.tickets.get(ticket.id)?.reverted).toBeUndefined()
  const { ticket: open } = await h.acceptedTicket(feishu('2', '@bot 还没合'))
  await expect(h.runtime.revertTicket(open.id)).rejects.toThrow(/Only a merged ticket/)
})

it('keeps an approval when a rebase moves the same changes onto a newer commit, and drops it when they change', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  const approve = (): void => {
    h.runtime.store.atomic(() => {
      const current = h.runtime.store.tickets.get(ticket.id)!
      current.execution = { ...current.execution!, base: 'old-base' }
      current.review = { capturedAt: '2026-11-19T00:00:00.000Z', head: 'old-head', commits: [], files: [], dirty: [] }
      h.runtime.store.tickets.save(current)
    })
    h.runtime.reviewTicket(ticket.id, 'approved')
    // The branch is still at the approved head when the rebase starts.
    vi.mocked(workspaceHead).mockResolvedValue('old-head')
  }
  approve()
  await h.runtime.rebaseTicket(ticket.id)
  // The capture the rebase made names the new commit, and the approval still covers the same changes.
  expect(h.runtime.store.tickets.get(ticket.id)?.reviewed).toMatchObject({ decision: 'approved', head: 'new' })
  expect(h.runtime.store.tickets.get(ticket.id)?.reviews?.at(-1)).toMatchObject({ decision: 'approved', head: 'old-head' })
  // Changes that differ after the rebase leave the approval behind.
  approve()
  vi.mocked(patchFingerprint).mockResolvedValueOnce('before').mockResolvedValueOnce('after')
  await h.runtime.rebaseTicket(ticket.id)
  expect(h.runtime.store.tickets.get(ticket.id)?.reviewed).toBeUndefined()
})

it('clears an approval when the branch gained commits before a standalone rebase', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  // The approval covers `approved-head`; a commit nobody reviewed landed after it.
  vi.mocked(workspaceHead).mockResolvedValue('unreviewed-head')
  vi.mocked(captureReview).mockResolvedValue(
    { capturedAt: '2026-11-19T00:06:00.000Z', head: 'rebased-head', commits: [], files: [], dirty: [] })
  vi.mocked(patchFingerprint).mockResolvedValue('same-net-patch')
  await h.runtime.rebaseTicket(ticket.id)
  // The rebase captures the new head but must not move the old approval onto the unreviewed commit.
  expect(h.runtime.store.tickets.get(ticket.id)?.reviewed).toBeUndefined()
  expect(h.runtime.store.tickets.get(ticket.id)?.review?.head).toBe('rebased-head')
  vi.mocked(workspaceHead).mockResolvedValue('rebased-head')
  await expect(h.runtime.mergeTicket(ticket.id)).rejects.toThrow(/have no review yet/)
  expect(mergeWorkspace).not.toHaveBeenCalled()
})

it('merges the reviewed commit when the branch head moves after the late re-read', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  // The gate reads the reviewed head twice; by the time git merges, the branch ref names another commit.
  vi.mocked(workspaceHead)
    .mockResolvedValueOnce('approved-head')
    .mockResolvedValueOnce('approved-head')
    .mockResolvedValue('moved-head')
  let headWhenMerged: string | undefined
  vi.mocked(mergeWorkspace).mockImplementation(async () => {
    headWhenMerged = await workspaceHead({} as never, '/ticket', new AbortController().signal)
    return { branch: 'agent/t', target: 'main', root: '/repo' }
  })
  await h.runtime.mergeTicket(ticket.id)
  // The merge is pinned to the commit the gates approved; the moving branch ref is not followed.
  expect(headWhenMerged).toBe('moved-head')
  expect(vi.mocked(mergeWorkspace).mock.calls.at(-1)?.[6]).toBe('approved-head')
  expect(h.runtime.store.tickets.get(ticket.id)?.merged).toBeDefined()
})

it('refuses to merge when the branch head cannot be read after the check', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  vi.mocked(workspaceHead).mockResolvedValueOnce('approved-head').mockResolvedValueOnce(undefined)
  await expect(h.runtime.mergeTicket(ticket.id)).rejects.toThrow(/cannot be read/)
  expect(mergeWorkspace).not.toHaveBeenCalled()
})

it('fingerprints the reviewed head, not whatever HEAD is when the rebase starts', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  h.runtime.store.atomic(() => {
    const current = h.runtime.store.tickets.get(ticket.id)!
    current.execution = { ...current.execution!, base: 'base' }
    h.runtime.store.tickets.save(current)
  })
  vi.mocked(workspaceHead).mockResolvedValue('approved-head')
  vi.mocked(captureReview).mockResolvedValue(
    { capturedAt: '2026-11-19T00:06:00.000Z', head: 'rebased-head', commits: [], files: [], dirty: [] })
  let call = 0
  vi.mocked(patchFingerprint).mockImplementation(async (...args: unknown[]) => {
    call += 1
    // Before the rebase the caller must name the reviewed head; after it, the rebased head is HEAD.
    if (call === 1) return args[4] === 'approved-head' ? 'reviewed-patch' : 'moved-patch'
    return 'reviewed-patch'
  })
  await h.runtime.rebaseTicket(ticket.id)
  // The approval survives only because the before fingerprint was bound to the reviewed head.
  expect(vi.mocked(patchFingerprint).mock.calls[0]?.[4]).toBe('approved-head')
  expect(h.runtime.store.tickets.get(ticket.id)?.reviewed).toMatchObject({ decision: 'approved', head: 'rebased-head' })
})

it('refuses a commit that landed while the configured check ran, on the earlier approval', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  configureCheck('pnpm test')
  // The gate has no passing run for this ending, so mergeOnce runs the check; the branch moves while it runs.
  const check = vi.spyOn(h.runtime, 'checkTicket').mockImplementation(async () => {
    vi.mocked(workspaceHead).mockResolvedValue('unreviewed-head')
    return { command: 'pnpm test', ok: true, exitCode: 0, at: '2026-11-19T00:05:00.000Z', output: 'passed' }
  })
  await expect(h.runtime.mergeTicket(ticket.id)).rejects.toThrow(/changed after its review \(now unreview\)/)
  expect(check).toHaveBeenCalledTimes(1)
  // The re-capture clears the approval that no longer covers the branch, so the merge waits for a fresh review.
  expect(h.runtime.store.tickets.get(ticket.id)?.reviewed).toBeUndefined()
  expect(mergeWorkspace).not.toHaveBeenCalled()
})

it('does not re-run a check that already failed for the same ending on an automatic attempt', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  configureCheck('pnpm test')
  const at = new Date().toISOString()
  h.runtime.store.atomic(() => {
    const current = h.runtime.store.tickets.get(ticket.id)!
    current.ended = { at, by: 'executor', outcome: 'completed' }
    current.checks = { command: 'pnpm test', ok: false, exitCode: 1, at, output: 'one test failed' }
    h.runtime.store.tickets.save(current)
  })
  vi.mocked(workspaceChecks).mockClear()
  // The automatic attempt reports the recorded failure instead of spending the same minutes again.
  await expect(h.runtime.mergeTicket(ticket.id, 'ff', {}, 'auto')).rejects.toThrow(/not run again until the Ticket changes/)
  expect(workspaceChecks).not.toHaveBeenCalled()
  // A person asking gets a fresh run.
  await expect(h.runtime.mergeTicket(ticket.id, 'ff', {}, 'chat')).resolves.toMatchObject({ target: 'main' })
  expect(workspaceChecks).toHaveBeenCalled()
})

it('checks the merged branch on the target after merging, and reports a failure', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  configureCheck('pnpm test')
  // The gate's run passes; the run on the merged target is the one that fails.
  vi.mocked(workspaceChecks)
    .mockResolvedValueOnce(passingRuns('2026-11-19T00:05:00.000Z'))
    .mockResolvedValueOnce(failingRuns('2026-11-19T00:06:00.000Z'))
  const result = await h.runtime.mergeTicket(ticket.id)
  expect(result).toMatchObject({ targetCheck: { ok: false, exitCode: 1 } })
  expect(h.runtime.store.tickets.get(ticket.id)?.targetCheck).toMatchObject({ ok: false, output: '1 test failed' })
  // The merge stands; the failing merged tree is what a person hears about, along with the way to undo it.
  expect(h.runtime.store.tickets.get(ticket.id)?.merged).toBeDefined()
  expect(h.runtime.notifications().items).toContainEqual(expect.objectContaining({ kind: 'check', ticketId: ticket.id,
    text: expect.stringMatching(/failed on main after merging.*can be undone/) }))
})

it('merges queued tickets one after another, one queue entry at a time', async () => {
  const { ticket: first } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  const { ticket: second } = await h.acceptedTicket(feishu('2', '@bot 再修一个'))
  ended(first.id)
  ended(second.id)
  expect(h.runtime.queueMerges(['T-0001', 'T-0002'], {})).toEqual({ queued: [{ ticket_id: 'T-0001', position: 1 },
    { ticket_id: 'T-0002', position: 2 }], queue: [{ ticket_id: 'T-0001', position: 1 }, { ticket_id: 'T-0002', position: 2 }] })
  expect(queuedMerges(h.runtime.store)).toHaveLength(2)
  // One drain works through the whole queue in order.
  await h.runtime.runMergeQueue()
  expect(h.runtime.store.tickets.get(first.id)?.merged).toBeDefined()
  expect(h.runtime.store.tickets.get(second.id)?.merged).toBeDefined()
  expect(queuedMerges(h.runtime.store)).toHaveLength(0)
  // A queued merge is the person's request the host carried out.
  expect(h.runtime.store.tickets.get(first.id)?.merged?.via).toBe('auto')
  await vi.waitFor(() => expect(notices().filter(item => 'merge_queue' in item)
    .map(item => (item.merge_queue as { ticket_id: string }).ticket_id)).toEqual([first.id, second.id]))
})

it('reports a queued merge that cannot land, and still merges the ones after it', async () => {
  const { ticket: blocked } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  const { ticket: blocker } = await h.acceptedTicket(feishu('2', '@bot 先做这个'))
  const { ticket: later } = await h.acceptedTicket(feishu('3', '@bot 之后做'))
  ended(blocked.id)
  ended(later.id)
  h.runtime.blockTicket(blocked.id, blocker.id, true)
  h.runtime.queueMerges([blocked.id, later.id], {})
  await h.runtime.runMergeQueue()
  // The blocked Ticket keeps its place with its reason, and the next one still merges.
  expect(h.runtime.store.tickets.get(blocked.id)?.merged).toBeUndefined()
  expect(h.runtime.store.tickets.get(later.id)?.merged).toBeDefined()
  expect(h.runtime.mergeQueue().items).toMatchObject([{ ticket_id: blocked.id,
    error: { message: expect.stringMatching(/Blocked by/) } }])
  await vi.waitFor(() => expect(notices().some(item => 'merge_queue' in item
    && String((item.merge_queue as { error?: string }).error ?? '').match(/Blocked by/))).toBe(true))
  // A failed entry waits for a retry instead of running again on its own.
  await h.runtime.runMergeQueue()
  expect(h.runtime.store.tickets.get(blocked.id)?.merged).toBeUndefined()
  // Once the dependency it named has merged, the next pass retries it without the person asking.
  ended(blocker.id)
  await h.runtime.mergeTicket(blocker.id)
  await h.runtime.runMergeQueue()
  expect(h.runtime.store.tickets.get(blocked.id)?.merged).toBeDefined()
  expect(queuedMerges(h.runtime.store)).toHaveLength(0)
})

it('takes a ticket out of the merge queue, and skips one that moved on meanwhile', async () => {
  const { ticket: first } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  const { ticket: second } = await h.acceptedTicket(feishu('2', '@bot 再修一个'))
  ended(first.id)
  ended(second.id)
  h.runtime.queueMerges([first.id, second.id], {})
  expect(h.runtime.dequeueMerges(['T-0001'])).toMatchObject({ removed: 1, queue: [{ position: 1 }] })
  await h.runtime.runMergeQueue()
  expect(h.runtime.store.tickets.get(first.id)?.merged).toBeUndefined()
  expect(h.runtime.store.tickets.get(second.id)?.merged).toBeDefined()
  // A Ticket merged by someone else while it waited is skipped rather than merged twice.
  const { ticket: third } = await h.acceptedTicket(feishu('3', '@bot 再修一个'))
  ended(third.id)
  h.runtime.queueMerges([third.id], {})
  h.runtime.store.atomic(() => {
    const current = h.runtime.store.tickets.get(third.id)!
    current.merged = { at: '2026-11-19T00:06:00.000Z', branch: 'agent/t3', target: 'main' }
    h.runtime.store.tickets.save(current)
  })
  await h.runtime.runMergeQueue()
  expect(queuedMerges(h.runtime.store)).toHaveLength(0)
  await vi.waitFor(() => expect(notices().some(item => 'merge_queue' in item
    && 'skipped' in (item.merge_queue as Record<string, unknown>))).toBe(true))
})

it('refuses to queue a ticket that is not an ended one it could merge', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  expect(() => h.runtime.queueMerges([ticket.id], {})).toThrow(/cannot be queued/)
  ended(ticket.id)
  h.runtime.queueMerges([ticket.id], {})
  expect(() => h.runtime.queueMerges(['T-9999'], {})).toThrow(/Unknown ticket/)
})

it('retries a push that failed on the branch the merge moved, and records the answer', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  vi.mocked(pushWorkspace).mockRejectedValueOnce(new Error('fatal: no upstream branch'))
  await h.runtime.mergeTicket(ticket.id, 'ff', { push: true })
  expect(h.runtime.store.tickets.get(ticket.id)?.merged?.push).toMatchObject({ ok: false, via: 'panel',
    error: 'fatal: no upstream branch' })
  expect(await h.runtime.pushTicket('T-0001')).toEqual({ ticket_id: ticket.id, pushed: true })
  expect(pushWorkspace).toHaveBeenLastCalledWith(expect.anything(), '/repo', expect.anything(), 'main')
  expect(h.runtime.store.tickets.get(ticket.id)?.merged?.push).toMatchObject({ ok: true, via: 'panel' })
  expect(h.runtime.notifications().items.filter(item => item.kind === 'push')).toHaveLength(1)
  // A failure of the retry is recorded and reported too, and a Ticket that never merged cannot be pushed.
  vi.mocked(pushWorkspace).mockRejectedValueOnce(new Error('fatal: no upstream branch'))
  await expect(h.runtime.pushTicket(ticket.id)).rejects.toThrow(/no upstream branch/)
  expect(h.runtime.store.tickets.get(ticket.id)?.merged?.push).toMatchObject({ ok: false })
  expect(h.runtime.notifications().items.filter(item => item.kind === 'push')).toHaveLength(2)
  const { ticket: open } = await h.acceptedTicket(feishu('2', '@bot 还没合'))
  await expect(h.runtime.pushTicket(open.id)).rejects.toThrow(/Only a merged or reverted ticket/)
})

it('clears a stale push failure once the merge commit is already in the upstream', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  vi.mocked(mergeWorkspace).mockResolvedValue({ branch: 'agent/t', target: 'main', head: 'merged-sha', root: '/repo' })
  vi.mocked(pushWorkspace).mockRejectedValueOnce(new Error('fatal: no upstream branch'))
  await h.runtime.mergeTicket(ticket.id, 'ff', { push: true })
  expect(h.runtime.store.tickets.get(ticket.id)?.merged?.push).toMatchObject({ ok: false })
  // A later push or a history rewrite can carry the same commit upstream; the remote ref is the evidence.
  vi.mocked(pushLanded).mockResolvedValue(true)
  expect(await h.runtime.reconcilePushes()).toBe(1)
  expect(pushLanded).toHaveBeenCalledWith(expect.anything(), '/repo', h.runtime.store.tickets.get(ticket.id)!.merged!.head,
    'main', expect.any(String), expect.anything())
  expect(h.runtime.store.tickets.get(ticket.id)?.merged?.push).toMatchObject({ ok: true, via: 'auto' })
  expect(h.runtime.store.tickets.get(ticket.id)?.merged?.push?.error).toBeUndefined()
  // Reconciliation is idempotent and a commit still absent from the upstream leaves the recorded failure alone.
  expect(await h.runtime.reconcilePushes()).toBe(0)
  const { ticket: other } = await h.acceptedTicket(feishu('2', '@bot 再修一个'))
  ended(other.id)
  vi.mocked(mergeWorkspace).mockResolvedValue({ branch: 'agent/t', target: 'main', head: 'other-sha', root: '/repo' })
  vi.mocked(pushWorkspace).mockRejectedValueOnce(new Error('fatal: no upstream branch'))
  await h.runtime.mergeTicket(other.id, 'ff', { push: true })
  vi.mocked(pushLanded).mockResolvedValue(false)
  expect(await h.runtime.reconcilePushes()).toBe(0)
  expect(h.runtime.store.tickets.get(other.id)?.merged?.push).toMatchObject({ ok: false })
})

it('pauses the queue when the check on the merged target fails, leaving the rest waiting', async () => {
  const { ticket: first } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  const { ticket: second } = await h.acceptedTicket(feishu('2', '@bot 再修一个'))
  ended(first.id)
  ended(second.id)
  configureCheck('pnpm test')
  // The first Ticket's gate passes; the check on the merged target fails.
  vi.mocked(workspaceChecks)
    .mockResolvedValueOnce(passingRuns('2026-11-19T00:05:00.000Z'))
    .mockResolvedValueOnce(failingRuns('2026-11-19T00:06:00.000Z', 'broke main'))
  h.runtime.queueMerges([first.id, second.id], {})
  await h.runtime.runMergeQueue()
  expect(h.runtime.store.tickets.get(first.id)?.targetCheck).toMatchObject({ ok: false })
  // A red target branch holds the queue; the next Ticket waits rather than merging into it.
  expect(h.runtime.mergeQueue()).toMatchObject({ paused: true, items: [{ ticket_id: second.id, title: expect.any(String), position: 1 }] })
  expect(h.runtime.store.tickets.get(second.id)?.merged).toBeUndefined()
  expect(h.runtime.notifications().items).toContainEqual(expect.objectContaining({ kind: 'check',
    text: expect.stringContaining('merge queue is paused') }))
  // Resuming continues with the Ticket that waited.
  vi.mocked(workspaceChecks).mockResolvedValue(passingRuns('2026-11-19T00:07:00.000Z'))
  h.runtime.pauseMergeQueue(false)
  await h.runtime.runMergeQueue()
  expect(h.runtime.store.tickets.get(second.id)?.merged).toBeDefined()
  expect(h.runtime.mergeQueue()).toMatchObject({ paused: false, items: [] })
})

it('runs every configured check, named or not, and keeps each run', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  configureCheck('lint: pnpm lint\npnpm test')
  await h.runtime.checkTicket(ticket.id)
  expect(workspaceChecks).toHaveBeenLastCalledWith(expect.anything(), expect.any(String),
    [{ name: 'lint', command: 'pnpm lint' }, { name: 'pnpm test', command: 'pnpm test' }], expect.anything(), expect.anything())
  expect(h.runtime.store.tickets.get(ticket.id)?.checkRuns).toHaveLength(1)
  expect(h.runtime.store.tickets.get(ticket.id)?.checks?.ok).toBe(true)
})

it('diffs from the commit a review covered, and from the base when none is named', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  h.runtime.store.atomic(() => {
    const current = h.runtime.store.tickets.get(ticket.id)!
    current.execution = { ...current.execution!, base: 'base-sha' }
    h.runtime.store.tickets.save(current)
  })
  expect(await h.runtime.ticketDiff(ticket.id, 'abc1234')).toMatchObject({ base: 'abc1234' })
  expect(workspaceDiff).toHaveBeenLastCalledWith(expect.anything(), expect.any(String), 'abc1234', expect.anything())
  expect(await h.runtime.ticketDiff(ticket.id)).toMatchObject({ base: 'base-sha' })
  expect(workspaceDiff).toHaveBeenLastCalledWith(expect.anything(), expect.any(String), 'base-sha', expect.anything())
})

it('keeps why the last merge did not land, and clears it when one does', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  const { ticket: blocker } = await h.acceptedTicket(feishu('2', '@bot 先做这个'))
  ended(ticket.id)
  h.runtime.blockTicket(ticket.id, blocker.id, true)
  await expect(h.runtime.mergeTicket(ticket.id)).rejects.toThrow(/Blocked by/)
  expect(h.runtime.store.tickets.get(ticket.id)?.mergeError).toMatchObject({ via: 'panel',
    error: expect.stringMatching(/Blocked by/) })
  h.runtime.blockTicket(ticket.id, blocker.id, false)
  await h.runtime.mergeTicket(ticket.id)
  expect(h.runtime.store.tickets.get(ticket.id)?.mergeError).toBeUndefined()
})

it('re-queueing a failed entry clears its failure and retries it in place', async () => {
  const { ticket: blocked } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  const { ticket: blocker } = await h.acceptedTicket(feishu('2', '@bot 先做这个'))
  ended(blocked.id)
  h.runtime.blockTicket(blocked.id, blocker.id, true)
  h.runtime.queueMerges([blocked.id], {})
  await h.runtime.runMergeQueue()
  expect(h.runtime.mergeQueue().items[0]).toMatchObject({ error: expect.anything() })
  // Asking for it again replaces the entry, which clears the failure and takes the new options.
  h.runtime.blockTicket(blocked.id, blocker.id, false)
  h.runtime.queueMerges([blocked.id], { cleanup: true })
  expect(h.runtime.mergeQueue().items[0]).not.toHaveProperty('error')
  expect(queuedMerges(h.runtime.store)[0]).toMatchObject({ ticketId: blocked.id, cleanup: true })
  await h.runtime.runMergeQueue()
  expect(h.runtime.store.tickets.get(blocked.id)?.merged).toBeDefined()
})

it('refuses to revert a merge that a revert already undid', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  ended(ticket.id)
  // A record from before a revert cleared `merged` still holds both, in that order.
  h.runtime.store.atomic(() => {
    const current = h.runtime.store.tickets.get(ticket.id)!
    current.merged = { at: '2026-11-19T00:00:00.000Z', branch: 'agent/t', target: 'main', head: 'merged-sha', root: '/repo' }
    current.reverted = { at: '2026-11-19T00:01:00.000Z', commit: 'undo-sha', target: 'main', merge: 'merged-sha' }
    h.runtime.store.tickets.save(current)
  })
  await expect(h.runtime.revertTicket(ticket.id)).rejects.toThrow(/already reverted/)
})

it('drops a failed queue entry whose Ticket moved on before a retry', async () => {
  const { ticket: blocked } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  const { ticket: blocker } = await h.acceptedTicket(feishu('2', '@bot 先做这个'))
  ended(blocked.id)
  h.runtime.blockTicket(blocked.id, blocker.id, true)
  h.runtime.queueMerges([blocked.id], {})
  await h.runtime.runMergeQueue()
  expect(h.runtime.mergeQueue().items).toHaveLength(1)
  // A person merges it from somewhere else, so a retry could never land; the entry leaves instead of keeping its reason.
  h.runtime.store.atomic(() => {
    const current = h.runtime.store.tickets.get(blocked.id)!
    current.merged = { at: '2026-11-19T00:00:00.000Z', branch: 'agent/t', target: 'main' }
    h.runtime.store.tickets.save(current)
  })
  await h.runtime.runMergeQueue()
  expect(h.runtime.mergeQueue().items).toHaveLength(0)
})

it('keeps a failed entry whose Ticket was resumed, and merges it once it ends again', async () => {
  const { ticket: blocked } = await h.acceptedTicket(feishu('1', '@bot 修一下回归'))
  const { ticket: blocker } = await h.acceptedTicket(feishu('2', '@bot 先做这个'))
  ended(blocked.id)
  h.runtime.blockTicket(blocked.id, blocker.id, true)
  h.runtime.queueMerges([blocked.id], {})
  await h.runtime.runMergeQueue()
  expect(h.runtime.mergeQueue().items).toHaveLength(1)
  // A conflict handback reopens the Ticket, which can end again, so the entry is not stale.
  h.runtime.store.atomic(() => {
    const current = h.runtime.store.tickets.get(blocked.id)!
    delete current.ended
    h.runtime.store.tickets.save(current)
  })
  await h.runtime.runMergeQueue()
  expect(h.runtime.mergeQueue().items).toHaveLength(1)
  // Once it ends again and the blocker is gone, a retry merges it.
  h.runtime.blockTicket(blocked.id, blocker.id, false)
  h.runtime.store.atomic(() => {
    const current = h.runtime.store.tickets.get(blocked.id)!
    current.ended = { at: new Date().toISOString(), by: 'executor', outcome: 'completed' }
    h.runtime.store.tickets.save(current)
  })
  h.runtime.retryMerges([blocked.id])
  await h.runtime.runMergeQueue()
  expect(h.runtime.store.tickets.get(blocked.id)?.merged).toBeDefined()
  expect(h.runtime.mergeQueue().items).toHaveLength(0)
})
