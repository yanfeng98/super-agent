/** One authorization to dispatch a handoff feature by frontier: one entry at a time, and the stops that hand it back. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { handoffTicketId } from '../src/app/handoff-import.ts'
import { latestAssignment } from '../src/core/index.ts'
import type { HandoffDispatchView } from '../src/app/dispatch.ts'
import { startRuntime, type Host } from './fixtures/host.ts'

const FEATURE = 'checkout-redesign'
const at = '2026-11-28T00:00:00.000Z'
const spec = 'https://tracker.example/checkout-redesign/spec'
const sample = fileURLToPath(new URL('./fixtures/handoff/checkout.yml', import.meta.url))

/** A manifest of `tickets`, each with the acceptance criteria the import copies. */
const manifest = (tickets: readonly { key: string; depends?: readonly string[] }[]): string => [
  `feature: ${FEATURE}`,
  `spec: ${spec}`,
  'tickets:',
  ...tickets.flatMap(ticket => [
    `  - key: ${ticket.key}`,
    `    title: Do ${ticket.key}`,
    `    worktree_name: checkout-${ticket.key}`,
    `    depends_on: [${ticket.depends?.join(', ') ?? ''}]`,
    `    acceptance: [${ticket.key} works.]`,
  ]),
].join('\n')

type ImportResult = { feature: string; created: number; reused: number; dispatch?: HandoffDispatchView }
type DispatchResult = { dispatches?: HandoffDispatchView[]; dispatch?: HandoffDispatchView }

describe('handoff dispatch', () => {
  let h: Host
  const roots: string[] = []
  beforeEach(async () => { h = await startRuntime() })
  afterEach(async () => {
    await h.stop()
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  })

  const importManifest = async (tickets: readonly { key: string; depends?: readonly string[] }[]): Promise<ImportResult> =>
    await h.runTool(h.runtime.masterId, 'orchestrator_handoff_import', { manifest: manifest(tickets) }) as ImportResult

  const dispatchStatus = async (feature = FEATURE): Promise<HandoffDispatchView> => {
    const result = await h.runTool(h.runtime.masterId, 'orchestrator_handoff_dispatch',
      { feature, operation: 'status' }) as DispatchResult
    return result.dispatches![0]!
  }

  const idOf = (key: string): string => handoffTicketId(FEATURE, key)
  const ticketOf = (key: string) => h.runtime.store.tickets.get(idOf(key))!
  const started = (key: string): boolean => !!ticketOf(key).assignments[0]?.startedAt
  const report = (key: string, value: Parameters<Host['runtime']['engine']['report']>[1]): void => {
    h.runtime.engine.report(idOf(key), value)
  }
  /** Records that the Ticket's branch landed, as a person's merge request would. */
  const merge = (key: string): void => {
    h.runtime.store.atomic(() => {
      const ticket = ticketOf(key)
      ticket.merged = { at, branch: `agent/${key}`, target: 'main' }
      h.runtime.store.tickets.save(ticket)
    })
  }

  it('authorizes a manifest file under docs/specs and starts its frontier from the file', async () => {
    const root = mkdtempSync(join(tmpdir(), 'handoff-dispatch-'))
    roots.push(root)
    const directory = join(root, 'docs', 'specs', FEATURE)
    mkdirSync(directory, { recursive: true })
    const path = join(directory, 'superagent.yml')
    writeFileSync(path, readFileSync(sample))
    writeFileSync(join(directory, 'spec.md'), '# Spec\n')
    // A prepare command stands in for a checkout, so the fixture starts the Ticket without a real git worktree.
    const settings = h.runtime.store.settings()
    h.runtime.store.saveSettings({ ...settings, executor: { ...settings.executor, repository: root, prepare: 'true' } })
    const result = await h.runtime.importHandoff({ path })
    await h.runtime.idle()
    expect(result.created).toBe(2)
    expect(result.dispatch).toMatchObject({ feature: FEATURE, state: 'running', parallel: 1 })
    expect(result.dispatch!.tickets.map(ticket => ticket.key)).toEqual(['schema', 'api'])
    expect(started('schema')).toBe(true)
    expect(started('api')).toBe(false)
  })

  it('starts one entry of the feature and advances a chain only as each dependency lands', async () => {
    const result = await importManifest([{ key: 'schema' }, { key: 'api', depends: ['schema'] },
      { key: 'ui', depends: ['api'] }])
    expect(result.created).toBe(3)
    expect(result.dispatch).toMatchObject({ feature: FEATURE, state: 'running', parallel: 1 })
    expect(result.dispatch!.authorizations).toEqual([expect.objectContaining({ by: 'operator', via: 'import' })])
    expect(result.dispatch!.tickets.map(ticket => ticket.key)).toEqual(['schema', 'api', 'ui'])
    await h.runtime.idle()

    // The authorization starts only the frontier entry; its dependants wait.
    expect(started('schema')).toBe(true)
    expect(started('api')).toBe(false)
    expect(started('ui')).toBe(false)
    expect((await dispatchStatus()).current).toMatchObject({ ticket_id: idOf('schema') })

    // Ending the current entry does not start the next one until its dependency has merged.
    report('schema', { state: 'ready', summary: 'Schema done' })
    h.runtime.advanceDispatches()
    await h.runtime.idle()
    expect(started('api')).toBe(false)

    merge('schema')
    h.runtime.advanceDispatches()
    await h.runtime.idle()
    expect(started('api')).toBe(true)
    expect(started('ui')).toBe(false)

    report('api', { state: 'ready', summary: 'API done' })
    h.runtime.advanceDispatches()
    await h.runtime.idle()
    expect(started('ui')).toBe(false)
    merge('api')
    h.runtime.advanceDispatches()
    await h.runtime.idle()
    expect(started('ui')).toBe(true)

    report('ui', { state: 'ready', summary: 'UI done' })
    h.runtime.advanceDispatches()
    const done = await dispatchStatus()
    expect(done.state).toBe('completed')
    expect(done.tickets.every(ticket => ticket.started)).toBe(true)
  })

  it('holds an independent entry while another runs, and starts it when that one ends', async () => {
    await importManifest([{ key: 'schema' }, { key: 'logs' }, { key: 'api', depends: ['logs'] }])
    await h.runtime.idle()
    expect(started('schema')).toBe(true)
    expect(started('logs')).toBe(false)
    report('schema', { state: 'ready', summary: 'Schema done' })
    h.runtime.advanceDispatches()
    await h.runtime.idle()
    // `logs` has no dependency, so it is the next frontier; `api` still waits for `logs` to merge.
    expect(started('logs')).toBe(true)
    expect(started('api')).toBe(false)
    report('logs', { state: 'ready', summary: 'Logs done' })
    h.runtime.advanceDispatches()
    await h.runtime.idle()
    expect(started('api')).toBe(false)
    merge('logs')
    h.runtime.advanceDispatches()
    await h.runtime.idle()
    expect(started('api')).toBe(true)
  })

  it('stops on a structured question, starts nothing more, and can be authorized again after the answer', async () => {
    await importManifest([{ key: 'schema' }, { key: 'api', depends: ['schema'] }])
    await h.runtime.idle()
    report('schema', { state: 'progress', summary: 'Need a decision', question: 'Which database should this use?' })
    h.runtime.advanceDispatches()
    const stopped = await dispatchStatus()
    expect(stopped.state).toBe('stopped')
    expect(stopped.stop).toMatchObject({ reason: 'attention', by: 'host', ticket_id: idOf('schema'),
      detail: 'Which database should this use?' })
    // The person's answer lets the worker finish, but the dispatch does not start the next entry by itself.
    report('schema', { state: 'ready', summary: 'Schema done' })
    merge('schema')
    h.runtime.advanceDispatches()
    await h.runtime.idle()
    expect(started('api')).toBe(false)
    // An explicit authorization continues the same feature.
    const authorized = await h.runTool(h.runtime.masterId, 'orchestrator_handoff_dispatch',
      { feature: FEATURE, operation: 'authorize' }) as DispatchResult
    expect(authorized.dispatch).toMatchObject({ state: 'running' })
    expect(authorized.dispatch?.stop).toBeUndefined()
    await h.runtime.idle()
    expect(started('api')).toBe(true)
  })

  it('stops when the same Ticket fails twice in a row', async () => {
    await importManifest([{ key: 'schema' }, { key: 'api', depends: ['schema'] }])
    await h.runtime.idle()
    report('schema', { state: 'failed', summary: 'Migration failed' })
    h.runtime.advanceDispatches()
    expect((await dispatchStatus()).state).toBe('running')
    h.runtime.engine.retryTicket(idOf('schema'))
    report('schema', { state: 'failed', summary: 'Migration failed again' })
    h.runtime.advanceDispatches()
    const stopped = await dispatchStatus()
    expect(stopped.state).toBe('stopped')
    expect(stopped.stop).toMatchObject({ reason: 'failed', by: 'host', ticket_id: idOf('schema'),
      detail: '2 failed reports in a row' })
    merge('schema')
    h.runtime.advanceDispatches()
    await h.runtime.idle()
    expect(started('api')).toBe(false)
  })

  it('revokes a selected entry before its launch and starts it only after a new authorization', async () => {
    await importManifest([{ key: 'schema' }, { key: 'api', depends: ['schema'] }])
    await h.runtime.idle()
    // Put the selected entry back in the queued state, as when a revocation beats a launch that is still waiting.
    h.runtime.store.atomic(() => {
      const ticket = ticketOf('schema')
      ticket.assignments[0] = { ...ticket.assignments[0]!, state: 'pending', startedAt: undefined }
      h.runtime.store.tickets.save(ticket)
    })
    await h.runTool(h.runtime.masterId, 'orchestrator_handoff_dispatch', { feature: FEATURE, operation: 'revoke' })
    const assignment = latestAssignment(ticketOf('schema'))!
    h.runtime.executor.start(ticketOf('schema'), assignment)
    await h.runtime.idle()
    expect(started('schema')).toBe(false)
    const status = await dispatchStatus()
    expect(status.state).toBe('revoked')
    expect(status.current).toMatchObject({ ticket_id: idOf('schema') })
    await h.runTool(h.runtime.masterId, 'orchestrator_handoff_dispatch', { feature: FEATURE, operation: 'authorize' })
    await h.runtime.idle()
    expect(started('schema')).toBe(true)
  })

  it('revokes without interrupting the running entry, and starts nothing after it ends', async () => {
    await importManifest([{ key: 'schema' }, { key: 'api', depends: ['schema'] }])
    await h.runtime.idle()
    const sessionBefore = ticketOf('schema').assignments[0]!
    const revoked = await h.runTool(h.runtime.masterId, 'orchestrator_handoff_dispatch',
      { feature: FEATURE, operation: 'revoke' }) as DispatchResult
    expect(revoked.dispatch).toMatchObject({ state: 'revoked', stop: { reason: 'revoked', by: 'person' } })
    // The running Assignment is untouched.
    expect(ticketOf('schema').assignments[0]).toEqual(sessionBefore)
    report('schema', { state: 'ready', summary: 'Schema done' })
    merge('schema')
    h.runtime.advanceDispatches()
    await h.runtime.idle()
    expect(started('api')).toBe(false)
    // The management API reads the same authorization scope and stop reason.
    const listed = await h.api('GET', 'handoff/dispatch')
    expect(listed.status).toBe(200)
    expect((listed.body as unknown as HandoffDispatchView[])[0]).toMatchObject({ feature: FEATURE, state: 'revoked',
      stop: { reason: 'revoked', by: 'person' } })
    // A later explicit authorization is a new grant, and the next frontier entry starts.
    await h.runTool(h.runtime.masterId, 'orchestrator_handoff_dispatch', { feature: FEATURE, operation: 'authorize' })
    await h.runtime.idle()
    expect(started('api')).toBe(true)
    const after = await dispatchStatus()
    expect(after.authorizations.map(item => item.via)).toEqual(['import', 'tool'])
  })
})
