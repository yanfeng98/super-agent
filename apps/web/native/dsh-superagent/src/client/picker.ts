/** Reads the host directory picker and runs the half of it this deployment composes. */
import type { Context } from '@deepseek-ai/cordis'
import type { ClientRemote } from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-api-workspace-controller/client'

/** The host directory-picking namespace: the OS chooser, or the primitives an in-app browser drives. */
export type DirectoryPicker = ClientRemote['directoryPicker']
/** What one pick settled: a chosen directory, a dismissal, or a deployment that composes the in-app browser instead. */
export type DirectoryChoice = { kind: 'picked'; path: string } | { kind: 'cancelled' } | { kind: 'browse' }

/**
 * Resolve the directory-picking namespace through `ctx.get`, which reads a service without requiring the plugin to inject
 * it: a panel that mounts no picker keeps working with a typed path instead. Cordis resolves the nested `remote.` service by
 * name, where reading `remote.directoryPicker` on the parent service would demand the injection this panel deliberately omits.
 * @param ctx - the panel's client context.
 * @returns the namespace, or undefined when the deployment mounts no picker.
 */
export function directoryPickerOf(ctx: Context): DirectoryPicker | undefined {
  return ctx.get('remote.directoryPicker') as DirectoryPicker | undefined
}

/**
 * Asks the composed picker for a directory. The native backend answers with the chosen path or a dismissal; the browse
 * backend refuses `pick` with `directory-picker/unavailable`, which the caller answers with its own in-app browser.
 * @param picker - the host directory-picking namespace.
 * @param signal - cancellation of the OS chooser.
 * @returns the choice; other failures reject.
 */
export async function pickDirectory(picker: DirectoryPicker, signal?: AbortSignal): Promise<DirectoryChoice> {
  const result = await picker.pick(signal)
  if (result.ok) return result.value === null ? { kind: 'cancelled' } : { kind: 'picked', path: result.value }
  if (result.error.code === 'directory-picker/unavailable') return { kind: 'browse' }
  throw result.error
}
