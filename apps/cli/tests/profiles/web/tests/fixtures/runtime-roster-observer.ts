/** Test-only IPC observer mounted beside the unchanged default Web composition. */

import type { Context } from '@deepseek-ai/cordis'
import { runtimeRoster, WORKBUDDY_ROW_ID, workbuddyMount } from '../runtime-roster.ts'

/** Services whose live state the observer reads. */
export const inject = ['loader', 'clientModules', 'typert']

const WORKBUDDY_COMMANDS = new Set(['workbuddy', 'workbuddy-off', 'workbuddy-on'])

const OBSERVED_COMMANDS = new Set(['roster', 'mount-experimental', 'mount-experimental-entry'])

/**
 * Observe the shipped process and optionally mount the real negative-control plugin dynamically.
 * @param ctx - context in the real Loader tree.
 * @param config - absolute module URL used only by the explicit negative-control command.
 */
export function apply(ctx: Context, config: { negativeControl: string }): void {
  if (process.send === undefined) throw new Error('Runtime roster observer requires an IPC channel')
  const receive = (message: unknown): void => {
    const command = typeof message === 'string' ? message : undefined
    if (command === 'stop') {
      process.emit('SIGTERM')
      return
    }
    if (command === undefined || (!OBSERVED_COMMANDS.has(command) && !WORKBUDDY_COMMANDS.has(command))) return
    void (async () => {
      if (command === 'mount-experimental') {
        const namespace: unknown = await import(config.negativeControl)
        await ctx.plugin(ctx.loader.unwrapExports(namespace))
      }
      if (command === 'mount-experimental-entry') await ctx.loader.create({ name: config.negativeControl })
      if (command === 'workbuddy-off' || command === 'workbuddy-on') {
        const manager = ctx.get('pluginManager')
        if (manager === undefined) throw new Error('the WorkBuddy switch requires the plugin manager service')
        const row = (await manager.listPlugins()).find(candidate => candidate.moduleName === WORKBUDDY_ROW_ID)
        if (row === undefined) throw new Error(`the WorkBuddy row ${WORKBUDDY_ROW_ID} is not in the plugin manager's list`)
        await manager.setPluginEnabled(row.entryId, command === 'workbuddy-on')
      }
      await ctx.loader.await()
      const roster = runtimeRoster(ctx)
      process.send!({
        command,
        roster: WORKBUDDY_COMMANDS.has(command) ? { ...roster, workbuddy: await workbuddyMount(ctx) } : roster,
      })
    })().catch((error: unknown) => {
      process.send!({ command, error: error instanceof Error ? error.stack : String(error) })
    })
  }
  ctx.effect(() => {
    process.on('message', receive)
    return () => { process.off('message', receive) }
  })
}
