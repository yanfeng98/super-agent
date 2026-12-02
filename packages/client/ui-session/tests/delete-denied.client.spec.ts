// @vitest-environment jsdom
/** The listed-Session delete denial aggregate follows the list and each access source. */
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ClientRemoteAccess } from '@deepseek-ai/dsh-api-remote-access/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { describe, expect, it, vi } from 'vitest'
import { createDeleteDeniedSource } from '../src/client/delete-denied.ts'

const sid = (id: string): SessionId => id as SessionId

function bench(ids: readonly string[]) {
  const list = createSnapshotStore<SessionListState>({
    ids: ids.map(sid),
    byId: {},
    phase: 'ready',
    projectionsBySession: {},
  })
  const access = new Map<string, ReturnType<typeof createSnapshotStore<boolean>>>()
  const source = vi.fn((_kind: string, id: string, _action: string) => {
    let store = access.get(id)
    if (store === undefined) {
      store = createSnapshotStore(true)
      access.set(id, store)
    }
    return store
  })
  return { list, access, source, remote: { source } as unknown as Pick<ClientRemoteAccess, 'source'> }
}

describe('createDeleteDeniedSource', () => {
  it('reports listed identities whose access source denies deletion and follows later changes', () => {
    const { list, access, remote } = bench(['allowed', 'denied'])
    access.set('denied', createSnapshotStore(false))
    const source = createDeleteDeniedSource(list, remote)
    const listener = vi.fn()
    const release = source.subscribe(listener)
    expect([...source.getSnapshot()]).toEqual(['denied'])
    access.get('allowed')?.set(false)
    expect([...source.getSnapshot()].sort()).toEqual(['allowed', 'denied'])
    expect(listener).toHaveBeenCalledTimes(1)
    release()
    access.get('allowed')?.set(true)
    expect([...source.getSnapshot()]).toEqual(['denied'])
    expect(listener).toHaveBeenCalledTimes(1)
    source.dispose()
  })

  it('keeps the snapshot reference when an allowed Session joins or leaves the list', () => {
    const { list, remote } = bench(['one'])
    const source = createDeleteDeniedSource(list, remote)
    const listener = vi.fn()
    const release = source.subscribe(listener)
    const before = source.getSnapshot()
    list.update((draft) => { draft.ids = [sid('one'), sid('two')] })
    expect(source.getSnapshot()).toBe(before)
    expect(listener).not.toHaveBeenCalled()
    list.update((draft) => { draft.ids = [sid('one')] })
    expect(source.getSnapshot()).toBe(before)
    release()
    source.dispose()
  })

  it('keeps the snapshot when an allowed Session joins beside an unchanged denial', () => {
    const { list, access, remote } = bench(['one'])
    access.set('one', createSnapshotStore(false))
    const source = createDeleteDeniedSource(list, remote)
    const before = source.getSnapshot()
    const listener = vi.fn()
    source.subscribe(listener)
    list.update((draft) => { draft.ids = [sid('one'), sid('two')] })
    expect(source.getSnapshot()).toBe(before)
    expect([...source.getSnapshot()]).toEqual(['one'])
    expect(listener).not.toHaveBeenCalled()
    source.dispose()
  })

  it('publishes a replaced denial that keeps the same member count', () => {
    const { list, access, remote } = bench(['first'])
    access.set('first', createSnapshotStore(false))
    const source = createDeleteDeniedSource(list, remote)
    const listener = vi.fn()
    const release = source.subscribe(listener)
    expect([...source.getSnapshot()]).toEqual(['first'])
    access.set('second', createSnapshotStore(false))
    list.update((draft) => { draft.ids = [sid('second')] })
    expect([...source.getSnapshot()]).toEqual(['second'])
    expect(listener).toHaveBeenCalledTimes(1)
    release()
    source.dispose()
  })

  it('drops the answer for a Session that leaves the list', () => {
    const { list, access, remote } = bench(['denied', 'allowed'])
    access.set('denied', createSnapshotStore(false))
    const source = createDeleteDeniedSource(list, remote)
    const listener = vi.fn()
    const release = source.subscribe(listener)
    expect([...source.getSnapshot()]).toEqual(['denied'])
    list.update((draft) => { draft.ids = [sid('allowed')] })
    expect(source.getSnapshot().size).toBe(0)
    expect(listener).toHaveBeenCalledTimes(1)
    // The removed identity's source is released: a later change reaches nobody.
    access.get('denied')?.set(true)
    expect(listener).toHaveBeenCalledTimes(1)
    release()
    source.dispose()
  })

  it('stops following the list and its access sources once disposed', () => {
    const { list, access, remote } = bench(['one'])
    const source = createDeleteDeniedSource(list, remote)
    const listener = vi.fn()
    const release = source.subscribe(listener)
    source.dispose()
    expect(source.getSnapshot().size).toBe(0)
    access.get('one')?.set(false)
    list.update((draft) => { draft.ids = [sid('one'), sid('two')] })
    expect(listener).not.toHaveBeenCalled()
    release()
  })
})
