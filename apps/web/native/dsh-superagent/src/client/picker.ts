/** Reads the host directory picker the panel offers, if this deployment composes one. */
import type { Context } from '@deepseek-ai/cordis'
import type { ClientRemote } from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-api-workspace-controller/client'

/** The picker's action: an existing absolute directory, or null when the person dismissed it. */
export type PickDirectory = () => Promise<string | null>
/**
 * Resolve the directory-picking namespace through `ctx.get`, which reads a service without requiring the plugin to inject
 * it: a panel that mounts no picker keeps working with a typed path instead. Cordis resolves the nested `remote.` service by
 * name, where reading `remote.directoryPicker` on the parent service would demand the injection this panel deliberately omits.
 * @param ctx - the panel's client context.
 * @returns the picker action, or undefined when no namespace is mounted.
 */
export function directoryPickerOf(ctx: Context): PickDirectory | undefined {
  const picker = ctx.get('remote.directoryPicker') as ClientRemote['directoryPicker'] | undefined
  if (picker === undefined) return undefined
  return async (): Promise<string | null> => {
    const result = await picker.pick()
    if (!result.ok) throw new Error(`Directory picker failed: ${result.error.message}`)
    return result.value
  }
}
