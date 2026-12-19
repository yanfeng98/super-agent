/**
 * The session projections the WorkBuddy surfaces read, registered on THIS
 * fork's real projection registry.
 *
 * Two surfaces depend on the host's projections:
 *
 * - the browser's composer credit readout reads the `modelSelection` wire
 *   value (through the slot's `useProjection` hook) to decide which region, if
 *   any, the session belongs to;
 * - the optional CodeBuddy CLI route reads the live `workingDirectory` state
 *   (through `sessionProjections.snapshot`) so a turn runs where the session
 *   actually is, not where it was opened.
 *
 * Hence the keys, the read face and the wire fields are host contracts. This
 * file registers the host's OWN definitions — `modelSelection` from
 * `@deepseek-ai/dsh-agent`, `workingDirectory` from
 * `@deepseek-ai/dsh-working-directory` — and drives the plugin's readers
 * against them, so a host rename or a wire-field change fails here instead of
 * silently emptying the readout or pinning the CLI to a stale directory.
 */
import { Context } from '@deepseek-ai/cordis'
import { buildSessionHeader, checkSessionLog, type SessionId } from '@deepseek-ai/dsh-session'
import { ArraySessionData } from '@deepseek-ai/dsh-session-data'
import { MemorySessionDataService } from '@deepseek-ai/dsh-agent-loop-testkit'
import { Session } from '@deepseek-ai/dsh-session-store'
import { brandString } from '@deepseek-ai/dsh-brand'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import WorkingDirectory from '@deepseek-ai/dsh-working-directory'
import { modelSelectionProjectionDefinition } from '@deepseek-ai/dsh-agent'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as WorkBuddy from '../src/index.ts'
import { readProjectedState, type BridgeProjectionReader } from '../src/cli-bridge/services.ts'

let context: Context | undefined

beforeEach(async () => {
  const ctx = new Context()
  context = ctx
  await ctx.plugin(MemorySessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  // The host unit's own dependencies are irrelevant to its projection
  // registration; the stubs keep this test off the filesystem and the prompt
  // assembler.
  ctx.provide('fs' as never, { resolve: async (path: string) => path, stat: async () => ({ type: 'directory' }) } as never)
  ctx.provide('systemPrompt' as never, { context: () => {}, getContextOrder: () => 0 } as never)
  // The real host unit: it registers the live-directory key, initialized from
  // the Session header and moved by `workspace-root/change`.
  await ctx.plugin(WorkingDirectory, { defaultDirectory: '/work/default' })
  // The real host unit the browser's composer readout consumes.
  await ctx.sessionProjections.register(modelSelectionProjectionDefinition)
})

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
})

let sessionOrdinal = 0

/** A Session whose immutable header records the creation directory. */
function createSession(cwd: string): Session {
  const id = brandString<SessionId>(`workbuddy-projection-${++sessionOrdinal}`)
  return Session.fromData(
    new ArraySessionData(checkSessionLog(id, buildSessionHeader(id, { cwd }), undefined, undefined, 'snapshot'), context!.sessionData),
    { mode: 'create' },
  )
}

describe('workingDirectory projection', () => {
  it('is registered by the host unit and read through the CLI bridge reader', () => {
    const session = createSession('/work/original')
    // `BridgeProjectionReader` is the plugin's structural view of the host
    // service; the adapter passes the whole snapshot through, so the plugin's
    // own key lookup is what the assertions below exercise.
    const registry = context!.get('sessionProjections')!
    const reader: BridgeProjectionReader = {
      snapshot: candidate => registry.snapshot(candidate as Session),
    }

    // The Session's creation directory seeds the projection. The key comes
    // from the plugin itself, so a changed spelling fails here instead of
    // silently reading nothing at runtime.
    expect(readProjectedState(reader, session, WorkBuddy.WORKING_DIRECTORY_PROJECTION_KEY)).toBe('/work/original')

    // A Host move (the `working_directory` tool's commit) changes the
    // projection while the immutable header keeps the original project; the
    // plugin must follow the projection, which is also what the Host prints
    // into the model's system prompt.
    session.append('workspace-root/change', { cwd: '/work/live' })
    expect(readProjectedState(reader, session, WorkBuddy.WORKING_DIRECTORY_PROJECTION_KEY)).toBe('/work/live')

    // The service's own getter agrees with the plugin's read face: both see
    // the same committed state.
    expect(context!.get('workingDirectory')!.get(session)).toBe('/work/live')
  })
})

describe('modelSelection projection', () => {
  it('is registered and carries the plugin provider identities the browser reads', () => {
    const session = createSession('/work/original')
    const registry = context!.get('sessionProjections')!
    const viewOf = (): { lastUsed: { provider: string } | null, next: { provider: string } | null, activeEntry: null, latestSwitch: null } =>
      registry.snapshot(session).values['modelSelection'] as { lastUsed: { provider: string } | null, next: { provider: string } | null, activeEntry: null, latestSwitch: null }

    // Registered, and the wire fields the composer gate reads are present with
    // no selection yet.
    expect(viewOf()).toEqual({ lastUsed: null, next: null, activeEntry: null, latestSwitch: null })

    for (const region of ['cn', 'global'] as const) {
      const provider = WorkBuddy.WORKBUDDY_PROVIDERS[region]
      session.append('model/selection', { provider, model: 'kimi-k3' })
      // `next` is the selection the next model step uses; the composer gate
      // maps this provider value to the region whose credit readout it shows.
      expect(viewOf().next?.provider).toBe(provider)
      expect(viewOf().lastUsed).toBeNull()
    }
  })
})
