/** Host refusal mapping shared by the single and batch permanent-delete dialogs. */
import type { SessionDeleteError } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionActivity } from '@deepseek-ai/dsh-api-workspace-controller/client'
// Type-only: the family keys each provider merges; a key this program did not compile takes the generic line.
import type {} from '@deepseek-ai/dsh-agent/types'
import type {} from '@deepseek-ai/dsh-jobs/view'
import type {} from '@deepseek-ai/dsh-schedule/client'
import type {} from '@deepseek-ai/dsh-subagent/client'
import type { SessionDeleteConfirmProps } from '../contract/slots.ts'

/** One Host refusal, mapped to the copy and detail the delete dialogs render. */
export type DeleteRefusal =
  | { readonly kind: 'active'; readonly activity: readonly SessionActivity[] }
  | { readonly kind: 'inUse' }
  | { readonly kind: 'notFound' }
  | { readonly kind: 'subagent' }
  | { readonly kind: 'other'; readonly message: string }

/**
 * Map a rejection onto the dialogs' refusal arm. Client plugin bundles do not
 * share error-class identity, so the name decides; an unknown code keeps the
 * Host message for diagnosis.
 * @param reason - the rejected deletion call's reason.
 * @returns the refusal to render.
 */
export function deleteRefusal(reason: unknown): DeleteRefusal {
  if (!(reason instanceof Error) || reason.name !== 'SessionDeleteError') {
    return { kind: 'other', message: reason instanceof Error ? reason.message : String(reason) }
  }
  const failure = reason as SessionDeleteError
  switch (failure.rpcError.code) {
    case 'session/active':
      return { kind: 'active', activity: failure.rpcError.details.activity }
    case 'session/in-use': return { kind: 'inUse' }
    case 'session/not-found': return { kind: 'notFound' }
    case 'session/subagent': return { kind: 'subagent' }
    default: return { kind: 'other', message: failure.rpcError.message }
  }
}

/**
 * Localized copy for one refusal.
 * @param refusal - the mapped Host refusal.
 * @param t - workspace locale seat.
 * @returns the sentence rendered above the activity list, or the Host message.
 */
export function refusalCopy(refusal: DeleteRefusal, t: SessionDeleteConfirmProps['t']): string {
  switch (refusal.kind) {
    case 'active': return t('delete.confirm.active')
    case 'inUse': return t('delete.confirm.inUse')
    case 'notFound': return t('delete.confirm.notFound')
    case 'subagent': return t('delete.confirm.subagent')
    case 'other': return refusal.message
  }
}
