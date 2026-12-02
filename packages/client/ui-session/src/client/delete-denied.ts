/**
 * Reactive set of listed Sessions the current Peer may not delete. ui-session
 * owns the `session` resource kind; list-wide actions (bulk selection, batch
 * deletion) must answer for Sessions no row renders, so this follows every
 * listed identity's `session/delete` source instead of asking one row.
 * @module @deepseek-ai/dsh-client-ui-session/src/client/delete-denied
 */
import type { ClientRemoteAccess } from '@deepseek-ai/dsh-api-remote-access/client'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { HostObservable } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'

/** The denied-identity source plus the teardown its owner runs with the plugin fiber. */
export interface DeleteDeniedSource extends HostObservable<ReadonlySet<SessionId>> {
  /** Stop following the Session list and every per-Session access source. */
  dispose: () => void
}

/**
 * Follow the listed Sessions' deletion access answers.
 *
 * The snapshot keeps its reference until the denied membership changes, and
 * keeping an allowed Session added or removed notifies nobody. Start and stop
 * the subscription through {@link DeleteDeniedSource.dispose}.
 * @param list - Session list observable supplying the identities worth following.
 * @param access - Client access service owning the `session` kind.
 * @returns the denied set source, already following the current list.
 */
export function createDeleteDeniedSource(
  list: HostObservable<SessionListState>,
  access: Pick<ClientRemoteAccess, 'source'>,
): DeleteDeniedSource {
  const sources = new Map<SessionId, HostObservable<boolean>>()
  const releases = new Map<SessionId, () => void>()
  const listeners = new Set<() => void>()
  let denied: ReadonlySet<SessionId> = new Set()
  const publish = (): void => {
    const next = new Set<SessionId>()
    for (const [id, source] of sources) {
      if (!source.getSnapshot()) next.add(id)
    }
    if (sameMembers(denied, next)) return
    denied = next
    for (const listener of [...listeners]) listener()
  }
  const sync = (): void => {
    const listed = new Set(list.getSnapshot().ids)
    for (const [id, release] of [...releases]) {
      if (listed.has(id)) continue
      release()
      releases.delete(id)
      sources.delete(id)
    }
    for (const id of listed) {
      if (releases.has(id)) continue
      const source = access.source('session', id, 'session/delete')
      sources.set(id, source)
      releases.set(id, source.subscribe(publish))
    }
    publish()
  }
  const releaseList = list.subscribe(sync)
  sync()
  return {
    getSnapshot: () => denied,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    dispose: () => {
      releaseList()
      for (const release of releases.values()) release()
      releases.clear()
      sources.clear()
      listeners.clear()
    },
  }
}

/** Whether two id sets contain the same members. */
function sameMembers(left: ReadonlySet<SessionId>, right: ReadonlySet<SessionId>): boolean {
  if (left.size !== right.size) return false
  for (const id of left) {
    if (!right.has(id)) return false
  }
  return true
}
