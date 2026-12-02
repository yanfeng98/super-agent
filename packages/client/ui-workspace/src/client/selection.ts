/**
 * Sidebar management-selection rules shared by the browser's select-all scope
 * and each row's checkbox: which Sessions can join a selection, and why one
 * cannot. The scope feeds select-all; a row renders the same answer.
 * @module @deepseek-ai/dsh-client-ui-workspace/src/client/selection
 */
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { SessionNode } from './tree.ts'

/** The row facts a selection decision needs. */
export type SelectionCandidate = Pick<
  SessionNode,
  'id' | 'blank' | 'running' | 'runningSubagentCount' | 'pendingInteraction'
>

/** Why a Session cannot join the management selection. */
export type SelectionBlock = 'denied' | 'pending' | 'running' | 'subagents'

/** Management selection threaded from the browser into each list and row. */
export interface SessionSelection {
  /** Selected Session ids; each row reads its own membership. */
  readonly selected: ReadonlySet<SessionId>
  /** Sessions whose access snapshot denies `session/delete`. */
  readonly denied: ReadonlySet<SessionId>
  /** Toggle one Session's membership. */
  readonly toggle: (sessionId: SessionId) => void
}

/**
 * Resolve why one Session refuses selection, in precedence order: the Access
 * snapshot decides before the live work a selection could not delete. The
 * provisional New Session row is never a candidate, which is why it reports
 * no reason at all rather than a blocking one.
 * @param candidate - row facts from the current Session list scope.
 * @param denied - whether the Session's access snapshot excludes deletion.
 * @returns the blocking reason, or undefined when the row can be selected.
 */
export function selectionBlock(candidate: SelectionCandidate, denied: boolean): SelectionBlock | undefined {
  if (candidate.blank) return undefined
  if (denied) return 'denied'
  if (candidate.pendingInteraction !== undefined) return 'pending'
  if (candidate.running) return 'running'
  if (candidate.runningSubagentCount > 0) return 'subagents'
  return undefined
}

/**
 * Select every selectable Session of the current scope.
 * @param candidates - every Session the current search and archived filter list, watermark and folding aside.
 * @param denied - access denial set shared by the rows.
 * @returns the ids the select-all control adds, in scope order.
 */
export function selectableScopeIds(
  candidates: readonly SelectionCandidate[],
  denied: ReadonlySet<SessionId>,
): SessionId[] {
  return candidates.flatMap(candidate =>
    !candidate.blank && selectionBlock(candidate, denied.has(candidate.id)) === undefined
      ? [candidate.id]
      : [])
}
