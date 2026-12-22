/** Runtime enforcement of the limits declared by a named team definition. */

import type { UserMessage } from '@deepseek-ai/dsh-session'
import { TeamError } from './error.ts'
import type { TeamBoundaries } from './types.ts'

/** Every machine-routable team-boundary failure. */
export const TEAM_BOUNDARY_ERROR_CODES = ['TEAM_BOUNDARY_LIMIT_REACHED'] as const

/** One machine-routable team-boundary failure. */
export type TeamBoundaryErrorCode = typeof TEAM_BOUNDARY_ERROR_CODES[number]

/** Names of the resource limits a named team definition may declare. */
export type TeamBoundaryName = keyof TeamBoundaries

/**
 * Typed failure for an observed value that exceeds one declared team boundary.
 * The `boundary` field names the limit for callers that route on structured data;
 * the message names it for the model reading a tool result.
 */
export class TeamBoundaryError extends TeamError {
  override readonly code: TeamBoundaryErrorCode
  /** Boundary whose declared limit was breached. */
  readonly boundary: TeamBoundaryName
  /** Declared limit, supplied by a validated named definition. */
  readonly limit: number
  /** Prospective value that breached the limit. */
  readonly observed: number

  /**
   * @param boundary - boundary whose declared limit was breached.
   * @param limit - declared limit.
   * @param observed - prospective value that breached the limit.
   */
  constructor(boundary: TeamBoundaryName, limit: number, observed: number) {
    super(`Team boundary "${boundary}" exceeded: observed ${observed}, limit ${limit}`, 'TEAM_BOUNDARY_LIMIT_REACHED')
    this.name = 'TeamBoundaryError'
    this.code = 'TEAM_BOUNDARY_LIMIT_REACHED'
    this.boundary = boundary
    this.limit = limit
    this.observed = observed
  }
}

/**
 * UTF-8 byte length of one serialized pending message, including protocol metadata.
 * @param message - durable inbox message.
 * @returns serialized byte length.
 */
export function serializedMessageBytes(message: UserMessage): number {
  return new TextEncoder().encode(JSON.stringify(message)).byteLength
}

/**
 * Enforces one team's validated boundaries at runtime.
 * A caller passes the prospective value after an attempted operation: a member count
 * that includes a new member, a task count that includes a claimed task, elapsed
 * wall-clock time, a member's next turn, or a message's serialized size. Checks run
 * before mutation so a breach reports the boundary instead of leaving a partial change.
 */
export class TeamBoundaryGuard {
  /** @param boundaries - validated limits from a named team definition. */
  constructor(private readonly boundaries: TeamBoundaries) {}

  /**
   * Assert that an observed value stays within one declared boundary.
   * @param boundary - declared limit to check.
   * @param observed - prospective value produced by the attempted operation.
   * @throws TeamBoundaryError naming the boundary when observed exceeds its limit.
   */
  assert(boundary: TeamBoundaryName, observed: number): void {
    const limit = this.boundaries[boundary]
    if (limit !== undefined && observed > limit) throw new TeamBoundaryError(boundary, limit, observed)
  }

  /**
   * Assert the prospective live member count.
   * @param count - member count after the attempted addition.
   */
  assertMembers(count: number): void {
    this.assert('maxMembers', count)
  }

  /**
   * Assert the prospective number of tasks worked at once.
   * @param count - in-progress task count after the attempted claim or assignment.
   */
  assertParallel(count: number): void {
    this.assert('maxParallel', count)
  }

  /**
   * Assert the team's elapsed wall-clock time.
   * @param elapsedMs - milliseconds since the team started.
   */
  assertWallClock(elapsedMs: number): void {
    this.assert('wallClockMs', elapsedMs)
  }

  /**
   * Assert one member's prospective turn count.
   * @param turns - turn count after the attempted turn.
   */
  assertTurns(turns: number): void {
    this.assert('maxTurnsPerMember', turns)
  }

  /**
   * Assert one serialized message's size.
   * @param bytes - message size in bytes including protocol metadata.
   */
  assertMessageBytes(bytes: number): void {
    this.assert('maxMessageBytes', bytes)
  }

  /**
   * Assert one member's prospective retained unread size.
   * @param bytes - unread byte count after the attempted message.
   */
  assertUnreadBytes(bytes: number): void {
    this.assert('maxUnreadBytes', bytes)
  }
}
