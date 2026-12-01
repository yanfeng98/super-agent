import { expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { directoryPickerOf } from '../src/client/picker.ts'

/** A client context whose only service is the directory-picking namespace, read the way the panel reads it. */
const contextOf = (namespace: unknown): Context => ({ get: (name: string) => name === 'remote.directoryPicker' ? namespace : undefined }) as unknown as Context

it('reads the picker namespace by its nested service name, which needs no injection', async () => {
  const calls: (AbortSignal | undefined)[] = []
  const pickDirectory = directoryPickerOf(contextOf({ pick: async (signal?: AbortSignal) => {
    calls.push(signal)
    return { ok: true, value: '/srv/repo' }
  } }))
  expect(await pickDirectory?.()).toBe('/srv/repo')
  expect(calls).toEqual([undefined])
})

it('reports a dismissed picker as null and a failed one as its error', async () => {
  expect(await directoryPickerOf(contextOf({ pick: async () => ({ ok: true, value: null }) }))?.()).toBeNull()
  await expect(directoryPickerOf(contextOf({ pick: async () => ({ ok: false, error: { message: 'picker offline' } }) }))?.())
    .rejects.toThrow('picker offline')
})

it('leaves the field to a typed path when the deployment mounts no picker', () => {
  expect(directoryPickerOf(contextOf(undefined))).toBeUndefined()
  expect(directoryPickerOf({ get: () => undefined } as unknown as Context)).toBeUndefined()
})
