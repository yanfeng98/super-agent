import { describe, expect, it } from 'vitest'
import { TeamBoundaryError, TeamBoundaryGuard } from '../src/index.ts'
import type { TeamBoundaries } from '../src/types.ts'

const LIMITS = {
  maxMembers: 8,
  maxParallel: 4,
  wallClockMs: 7_200_000,
  maxTurnsPerMember: 500,
  maxMessageBytes: 32_768,
  maxUnreadBytes: 262_144,
} as const satisfies TeamBoundaries

const LIMIT_ENTRIES: readonly (readonly [keyof TeamBoundaries, number])[] = [
  ['maxMembers', LIMITS.maxMembers],
  ['maxParallel', LIMITS.maxParallel],
  ['wallClockMs', LIMITS.wallClockMs],
  ['maxTurnsPerMember', LIMITS.maxTurnsPerMember],
  ['maxMessageBytes', LIMITS.maxMessageBytes],
  ['maxUnreadBytes', LIMITS.maxUnreadBytes],
]

/** Assert a typed failure whose boundary field and message both name the limit. */
function expectBoundary(check: () => void, boundary: keyof TeamBoundaries, limit: number, observed: number): void {
  try {
    check()
    expect.unreachable('expected a boundary failure')
  } catch (error) {
    expect(error).toBeInstanceOf(TeamBoundaryError)
    expect(error).toMatchObject({
      name: 'TeamBoundaryError',
      code: 'TEAM_BOUNDARY_LIMIT_REACHED',
      boundary,
      limit,
      observed,
    })
    expect(error instanceof Error ? error.message : String(error)).toContain(boundary)
  }
}

describe('Team boundary enforcement', () => {
  it('reports a typed failure naming every declared boundary when exceeded', () => {
    const guard = new TeamBoundaryGuard(LIMITS)
    for (const [key, limit] of LIMIT_ENTRIES) {
      expectBoundary(() => { guard.assert(key, limit + 1) }, key, limit, limit + 1)
    }
  })

  it('exposes one check per boundary', () => {
    const guard = new TeamBoundaryGuard(LIMITS)
    const checks: readonly (readonly [keyof TeamBoundaries, () => void])[] = [
      ['maxMembers', () => { guard.assertMembers(9) }],
      ['maxParallel', () => { guard.assertParallel(5) }],
      ['wallClockMs', () => { guard.assertWallClock(7_200_001) }],
      ['maxTurnsPerMember', () => { guard.assertTurns(501) }],
      ['maxMessageBytes', () => { guard.assertMessageBytes(32_769) }],
      ['maxUnreadBytes', () => { guard.assertUnreadBytes(262_145) }],
    ]
    for (const [boundary, check] of checks) {
      expectBoundary(check, boundary, LIMITS[boundary], LIMITS[boundary] + 1)
    }
  })

  it('allows values at or below the limit and ignores boundaries that were not declared', () => {
    const guard = new TeamBoundaryGuard(LIMITS)
    for (const [key, limit] of LIMIT_ENTRIES) {
      expect(() => { guard.assert(key, limit) }).not.toThrow()
      expect(() => { guard.assert(key, limit - 1) }).not.toThrow()
    }
    expect(() => { new TeamBoundaryGuard({}).assert('maxMembers', 10_000) }).not.toThrow()
  })
})
