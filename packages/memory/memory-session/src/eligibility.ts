/**
 * Session eligibility for automatic memory projection behavior.
 *
 * @module @deepseek-ai/dsh-memory-session/eligibility
 */

import type { Session } from '@deepseek-ai/dsh-session'

/**
 * Whether a session is eligible for memory projections and automatic memory
 * behavior. Subagent, side, and rewind child sessions are excluded.
 * @param session - session whose immutable header supplies top-level lineage.
 * @returns true for a top-level user session.
 */
export function isTopLevelMemorySession(session: Pick<Session, 'header'>): boolean {
  const { origin, delegationDepth } = session.header
  if (origin === 'subagent' || origin === 'side' || origin === 'rewind') return false
  return delegationDepth === undefined || delegationDepth === 0
}
