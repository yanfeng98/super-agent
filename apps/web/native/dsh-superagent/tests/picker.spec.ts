import { expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { directoryPickerOf, pickDirectory, type DirectoryPicker } from '../src/client/picker.ts'

/** A client context whose only service is the directory-picking namespace, read the way the panel reads it. */
const contextOf = (namespace: unknown): Context => ({ get: (name: string) => name === 'remote.directoryPicker' ? namespace : undefined }) as unknown as Context
const pickerOf = (pick: (signal?: AbortSignal) => Promise<unknown>) => ({ pick }) as unknown as DirectoryPicker

it('reads the picker namespace by its nested service name, which needs no injection', () => {
  const namespace = { pick: async () => ({ ok: true, value: '/srv/repo' }) }
  expect(directoryPickerOf(contextOf(namespace))).toBe(namespace)
  expect(directoryPickerOf({ get: () => undefined } as unknown as Context)).toBeUndefined()
})

it('settles a chosen directory and a dismissed chooser', async () => {
  expect(await pickDirectory(pickerOf(async () => ({ ok: true, value: '/srv/repo' })))).toEqual({ kind: 'picked', path: '/srv/repo' })
  expect(await pickDirectory(pickerOf(async () => ({ ok: true, value: null })))).toEqual({ kind: 'cancelled' })
})

it('reports a browse deployment so the panel opens its own browser, and rejects any other failure', async () => {
  const unavailable = { code: 'directory-picker/unavailable', message: 'needs the native capability' }
  expect(await pickDirectory(pickerOf(async () => ({ ok: false, error: unavailable })))).toEqual({ kind: 'browse' })
  const failure = new Error('picker exploded')
  await expect(pickDirectory(pickerOf(async () => ({ ok: false, error: { code: 'gateway/internal', message: String(failure) } }))))
    .rejects.toBeTruthy()
})
