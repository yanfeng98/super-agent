/** Runtime evidence collected from the real Web process for default-product isolation. */

import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { Context, Plugin } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/cordis-plugin-loader'
import type { WebBootGraph } from '@deepseek-ai/dsh-client-modules/client'
import type {} from '@deepseek-ai/dsh-client-modules'
import type {} from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-plugin-manager'
import type {} from '@deepseek-ai/dsh-typert-registry'

/** Observed Loader entries, registered plugins, loaded modules, Remote endpoints, and delivered Client entries. */
export interface RuntimeRoster {
  entries: Array<{ id: string; name: string; state: number | undefined }>
  plugins: Array<{ name: string; owner: string | undefined; state: number; modules: string[] }>
  modules: string[]
  hostRemoteEndpoints: string[]
  client: WebBootGraph
  /** The WorkBuddy connector's runtime mount; present only on a command that asks for it. */
  workbuddy?: WorkbuddyMount
}

/** The native WorkBuddy row as the Web composition and the plugin manager report it. */
export interface WorkbuddyMount {
  /** The Loader entry carrying the plugin row. */
  entry?: { id: string; name: string; state: number | undefined }
  /** Provider routes registered by the plugin, restricted to the connector's own two. */
  providers: string[]
  /** The plugin's entry in the browser roster, with the URL that serves it. */
  client?: { id: string; url: string }
  /** The row as `pluginManager/listPlugins` reports it, with the display metadata the plugin manager page reads. */
  row?: {
    entryId: string
    moduleName: string
    enabled: boolean
    fiberPhase: string | null
    patchId?: string
    readOnlyReason?: string
    title?: string
    description?: string
    icon?: string
  }
}

/** The connector's Loader row, browser entry, and provider routes; one module id in all three planes. */
export const WORKBUDDY_ROW_ID = 'dsh-connect-workbuddy'

/** Provider routes the connector registers. */
export const WORKBUDDY_PROVIDERS = ['workbuddy', 'workbuddy-global'] as const

/**
 * Read the WorkBuddy connector's live state through the same services the Web page uses.
 * @param ctx - context in the shipped Web profile.
 * @returns the Loader entry, both provider routes, the browser roster entry, and the plugin management row.
 */
export async function workbuddyMount(ctx: Context): Promise<WorkbuddyMount> {
  const llm = ctx.get('llm')
  const pluginManager = ctx.get('pluginManager')
  if (llm === undefined) throw new Error('the WorkBuddy mount check requires the llm service')
  if (pluginManager === undefined) throw new Error('the WorkBuddy mount check requires the plugin manager service')
  // The row's Loader entry carries the include tree's id prefix; the module name is the package identity.
  const entry = [...ctx.loader.entries()].find(candidate => candidate.options.name === WORKBUDDY_ROW_ID)
  const client = ctx.clientModules.graph().entries.find(candidate => candidate.id === WORKBUDDY_ROW_ID)
  const row = (await pluginManager.listPlugins()).find(candidate => candidate.moduleName === WORKBUDDY_ROW_ID)
  return {
    ...entry === undefined ? {} : { entry: { id: entry.id, name: entry.options.name, state: entry.fiber?.state } },
    providers: llm.listProviders().map(provider => provider.id)
      .filter(id => (WORKBUDDY_PROVIDERS as readonly string[]).includes(id)).sort(),
    ...client === undefined ? {} : { client: { id: client.id, url: client.url } },
    ...row === undefined ? {} : {
      row: {
        entryId: row.entryId,
        moduleName: row.moduleName,
        enabled: row.enabled,
        fiberPhase: row.fiberPhase,
        ...row.patchId === undefined ? {} : { patchId: row.patchId },
        ...row.readOnlyReason === undefined ? {} : { readOnlyReason: row.readOnlyReason },
        ...row.meta?.title === undefined ? {} : {
          title: typeof row.meta.title === 'string' ? row.meta.title : row.meta.title.en,
        },
        ...row.meta?.description === undefined ? {} : {
          description: typeof row.meta.description === 'string' ? row.meta.description : row.meta.description.en,
        },
        ...row.meta?.icon === undefined ? {} : { icon: row.meta.icon },
      },
    },
  }
}

/**
 * Find a loaded file's npm package without importing additional application code.
 * @param url - file module URL from the running process.
 * @returns owning npm package name, if the module belongs to a package.
 */
export function modulePackage(url: string): string | undefined {
  if (!url.startsWith('file:')) return undefined
  let directory = dirname(fileURLToPath(url))
  for (;;) {
    const manifest = join(directory, 'package.json')
    if (existsSync(manifest)) {
      const parsed = JSON.parse(readFileSync(manifest, 'utf8')) as { name?: string }
      return parsed.name
    }
    const parent = dirname(directory)
    if (parent === directory) return undefined
    directory = parent
  }
}

/**
 * Collect the settled Web process's Loader entries, registries, loaded modules, and Client graph.
 * @param ctx - observer context inside the shipped Web profile.
 * @returns independently inspectable runtime records; unavailable module introspection fails the smoke.
 */
export function runtimeRoster(ctx: Context): RuntimeRoster {
  const internal = ctx.loader.internal
  if (!internal) throw new Error('Web isolation smoke requires Node module-cache introspection')
  const modules = new Set<string>([...internal.loadCache.keys()])
  const callbacks = new Map<object, string[]>()
  for (const [url, records] of internal.loadCache) {
    for (const job of Object.values(records)) {
      if (!job?.module) continue
      const namespace: unknown = job.module.getNamespace()
      if (typeof namespace !== 'object' || namespace === null) continue
      for (const value of Object.values(namespace)) {
        if (typeof value !== 'function' && (typeof value !== 'object' || value === null)) continue
        const callback = ctx.registry.resolve(value as Plugin)
        if (callback === undefined) continue
        const urls = callbacks.get(callback) ?? []
        if (!urls.includes(url)) urls.push(url)
        callbacks.set(callback, urls)
      }
    }
  }
  for (const path of Object.keys(createRequire(import.meta.url).cache)) modules.add(pathToFileURL(path).href)
  return {
    entries: [...ctx.loader.entries()].map(entry => ({ id: entry.id, name: entry.options.name, state: entry.fiber?.state })),
    plugins: [...ctx.registry.values()].flatMap(runtime => [...runtime.fibers].map(fiber => ({
      name: runtime.name ?? runtime.callback.name,
      owner: fiber.entry?.options.name,
      state: fiber.state,
      modules: callbacks.get(runtime.callback) ?? [],
    }))),
    modules: [...modules].sort(),
    hostRemoteEndpoints: ctx.typert.local.list().map(({ namespace, method }) => `${namespace}/${method}`).sort(),
    client: ctx.clientModules.graph(),
  }
}
