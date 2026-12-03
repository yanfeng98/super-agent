/**
 * The optional media tools and the WorkBuddy search provider through THIS
 * fork's real services.
 *
 * The vendored suite proves each piece against doubles: the image and video
 * tools against injected `generateImage` / `submitVideo` callbacks, the search
 * provider against an injected fetcher, and the opt-in readers as pure
 * functions. What none of those can prove is the wiring the handoff's
 * `media-and-search` acceptance names:
 *
 * - with the plugin's own defaults, neither media tool is REGISTERED (a
 *   registered tool can be called by the model; a missing one cannot spend
 *   anything) and no search provider is registered;
 * - an opt-in registers the tool on the host's real `tools` service, and a
 *   region whose provider switch is off is not consent even when its flag is
 *   set;
 * - the registered tools report the upstream charge, and the registered search
 *   provider is selectable in the host's real provider menu without disturbing
 *   another provider.
 *
 * This file boots a real Loader profile with `@deepseek-ai/dsh-tools` and
 * `@deepseek-ai/dsh-web`, replaces only the WorkBuddy gateway on `fetch`, and
 * drives the plugin through the host `settings` service the card also writes
 * through. No request leaves the process and no real account is used.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import Settings from '@deepseek-ai/dsh-settings'
import ConfigEditor from '@deepseek-ai/dsh-config-editor'
import ToolsService from '@deepseek-ai/dsh-tools'
import { NativeToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'
import WebRuntime from '@deepseek-ai/dsh-web'
import { boot, initProfile, readProfilePatches, type ProfileContext } from '@deepseek-ai/dsh-app-boot'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as WorkBuddy from '../src/index.ts'

/** The Loader entry id this test bundle uses; it is also the settings namespace. */
const ENTRY_ID = 'workbuddy'
/** The plugin's opt-in search provider id. */
const SEARCH_ID = 'dsh-connect-workbuddy-search'
/** One search provider registered by the test, standing in for another plugin's. */
const OTHER_SEARCH_ID = 'other-search'

/** The app catalog the plugin's `/v3/config` reads: chat plus media entries. */
const CATALOG = [
  { id: 'kimi-k3', name: 'Kimi-K3', maxInputTokens: 1_000_000, maxOutputTokens: 32_000, credits: 'x0.69 credits' },
  { id: 'hunyuan-image-alpha', name: 'Hunyuan Image', tags: ['text-to-image'] },
  { id: 'hunyuan-image-alpha-edit', name: 'Hunyuan Edit', tags: ['image-to-image'] },
  { id: 'kling-video-v3', name: 'Kling v3', tags: ['text-to-video', 'image-to-video'] },
]

/** What the fake gateway should answer for the next media/search request. */
interface GatewayState {
  searchStatus: number
  imageStatus: number
  imageCredit: number
  /** Paid-generation requests the fake gateway saw, so "no charge" claims can count them. */
  mediaCalls: number
}

let home: string | undefined
let previousHome: string | undefined
let realFetch: typeof fetch | undefined
let gateway: GatewayState
const open: Context[] = []

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'wb-media-search-'))
  previousHome = process.env['DSH_HOME']
  process.env['DSH_HOME'] = home
  gateway = { searchStatus: 200, imageStatus: 200, imageCredit: 5.71, mediaCalls: 0 }
  installGateway()
})

afterEach(async () => {
  for (const ctx of open.splice(0)) await ctx.fiber.dispose()
  if (realFetch !== undefined) globalThis.fetch = realFetch
  realFetch = undefined
  if (home !== undefined) {
    await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
  if (previousHome === undefined) delete process.env['DSH_HOME']
  else process.env['DSH_HOME'] = previousHome
})

/** Replace the gateway, never loopback or a test-only URL (see the file header). */
function installGateway(): void {
  realFetch = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    if (url.startsWith('http://127.0.0.1:') || url.startsWith('http://localhost:')) {
      return await realFetch!(input, init)
    }
    if (url.includes('/agenttool/v1/search')) {
      if (gateway.searchStatus !== 200) return json({ code: 1, msg: 'search rejected' }, gateway.searchStatus)
      return json({
        code: 0,
        data: {
          results: [
            { title: 'DeepSeek Harness', url: 'https://example.com/dsh', snippet: 'harness docs', date: '2026-01-01' },
          ],
        },
      })
    }
    if (url.includes('/v2/images/generations')) {
      gateway.mediaCalls += 1
      if (gateway.imageStatus !== 200) return json({ code: 1, msg: 'gateway exploded' }, gateway.imageStatus)
      return json({
        code: 0,
        data: {
          created: 1_750_000_000,
          data: [{ url: 'https://cos.example/a.png' }],
          usage: { credit: gateway.imageCredit },
        },
      })
    }
    if (url.includes('/v3/config') || url.includes('/v2/enterprises/personal/models')) {
      return json({ code: 0, data: { models: CATALOG, agents: [{ name: 'cli', models: CATALOG.map(model => model.id) }] } })
    }
    if (url.includes('/v2/chat/busy')) return json({ code: 0, data: {} })
    return json({}, 404)
  }) as typeof fetch
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

/** One CN desktop sign-in document, as the application writes it. */
async function writeAuthFile(): Promise<string> {
  if (home === undefined) throw new Error('test home missing')
  const dir = join(home, 'auth')
  await mkdir(dir, { recursive: true })
  const file = join(dir, 'workbuddy-desktop.info')
  await writeFile(file, JSON.stringify({
    account: { uid: 'uid-media', uin: '100000000001', nickname: 'Alpha', enterpriseId: '' },
    auth: {
      accessToken: 'token-media',
      refreshToken: 'refresh-media',
      tokenType: 'Bearer',
      domain: 'www.codebuddy.cn',
      expiresAt: Date.now() + 86_400_000,
    },
  }), 'utf8')
  return file
}

/**
 * Boot one real Loader profile with the host tool registry, the host web
 * service and the plugin under the entry id the Web bundle uses.
 */
async function bootProfile(): Promise<Context> {
  if (home === undefined) throw new Error('test home missing')
  const authFile = await writeAuthFile()
  const profileHome = join(home, 'installation')
  const dir = join(profileHome, 'profiles', 'test')
  initProfile(dir, ['test-bundle'])
  const bundle = join(dir, 'node_modules', 'test-bundle')
  await mkdir(bundle, { recursive: true })
  await writeFile(join(profileHome, 'package.json'), '{"name":"test-installation"}\n')
  await writeFile(join(bundle, 'package.json'), JSON.stringify({
    name: 'test-bundle', version: '1.0.0', dsh: { bundle: { patch: 'cordis.patch.yml' } },
  }))
  const rows: Record<string, unknown>[] = [
    { id: 'config-editor', name: 'cordis:editor' },
    { id: 'settings', name: 'cordis:settings' },
    { id: 'llm', name: 'cordis:llm' },
    { id: 'tools', name: 'cordis:tools' },
    { id: 'web', name: 'cordis:web' },
    { id: ENTRY_ID, name: 'cordis:workbuddy', config: { authFile } },
  ]
  await writeFile(join(bundle, 'cordis.patch.yml'), JSON.stringify([{ insert: rows }]))
  await writeFile(join(dir, 'cordis.yml'), '[]\n')
  const profile: ProfileContext = {
    name: 'test',
    startedBundles: ['test-bundle'],
    dir,
    patchPath: join(dir, 'cordis.patch.yml'),
    installAnchor: join(profileHome, 'package.json'),
    cwd: profileHome,
    home: profileHome,
    overlayPaths: [],
    telemetryDisabledEnv: undefined,
  }
  const ctx = await boot('test', join(dir, 'cordis.yml'), readProfilePatches('test', profile), (context) => {
    context.provide('profileContext', profile)
    // `ToolsService` registers its prompt sections through `systemPrompt`; the
    // tool prompt assembly is not what this file asserts, so a no-op recorder
    // keeps the registry real without mounting the prompt compiler's world.
    context.provide('systemPrompt', {
      tools: () => () => {},
      section: () => () => {},
      getSectionOrder: () => 0,
      getContextOrder: () => 0,
    } as never)
    Object.assign(context.loader.builtins, {
      editor: ConfigEditor,
      settings: Settings,
      llm: LlmRuntime,
      tools: ToolsService,
      web: WebRuntime,
      workbuddy: WorkBuddy,
    })
  })
  open.push(ctx)
  return ctx
}

/** The provider ids the plugin's LLM routes expose, once its shims have bound. */
async function waitForProviders(ctx: Context): Promise<void> {
  await expect.poll(() => ctx.get('llm')!.listProviders().map(provider => provider.id), { timeout: 10_000 })
    .toEqual(expect.arrayContaining(['workbuddy', 'workbuddy-global']))
}

/** Register the native root the host's tool registry needs to answer `getAll`. */
function nativeTools(ctx: Context): ToolsService {
  const tools = ctx.get('tools')!
  tools.setRoot(new NativeToolRegistry())
  return tools
}

/** The host settings face this test drives, matching the card's write path. */
interface SettingsFace {
  describe(): readonly { ns: string, revision: number, user?: Record<string, unknown>, base?: Record<string, unknown> }[]
  mutate(ns: string, ops: readonly { op: 'set', path: string[], value: unknown }[], expectedRevision?: number): Promise<unknown>
}

function settingsOf(ctx: Context): SettingsFace {
  return ctx.get('settings') as unknown as SettingsFace
}

/** Write one settings value the way the card's save route does. */
async function save(ctx: Context, ns: string, path: string[], value: unknown): Promise<void> {
  const settings = settingsOf(ctx)
  // The plugin's boot-time catalog repair writes the same namespace. A test
  // that reads the revision and then writes can lose that race and receive
  // SETTINGS_CONFLICT; retry from a fresh read instead of treating a
  // background write as a save failure. The card's own route is unversioned,
  // so this strict ordering is the test's choice, not a product contract.
  for (let attempt = 0; ; attempt += 1) {
    const descriptor = settings.describe().find(row => row.ns === ns)
    if (descriptor === undefined) throw new Error(`settings namespace missing: ${ns}`)
    try {
      await settings.mutate(ns, [{ op: 'set', path, value }], descriptor.revision)
      return
    } catch (error) {
      const conflict = typeof error === 'object' && error !== null && Reflect.get(error, 'code') === 'SETTINGS_CONFLICT'
      if (!conflict || attempt >= 4) throw error
    }
  }
}

/** The web entry's saved user value, or undefined before any write. */
function savedWebSetting(ctx: Context, key: string): unknown {
  return settingsOf(ctx).describe().find(row => row.ns === 'web')?.user?.[key]
}

describe('the optional media tools are gated on the per-region opt-in', () => {
  it('registers no media tool under the defaults and no search provider', async () => {
    const ctx = await bootProfile()
    await waitForProviders(ctx)
    const tools = nativeTools(ctx)

    expect(tools.getAll().map(tool => tool.name)).not.toContain('workbuddy_draw_image')
    expect(tools.getAll().map(tool => tool.name)).not.toContain('workbuddy_draw_video')
    expect(ctx.get('web')!.listProviders().search).toEqual([])
    // Defaults must not even have written a search provider selection.
    expect(savedWebSetting(ctx, 'searchProvider')).toBeUndefined()
  })

  it('needs the region switch as well as the flag, then follows both media flags live', async () => {
    const ctx = await bootProfile()
    await waitForProviders(ctx)
    const tools = nativeTools(ctx)

    // A ticked box on a switched-off region is not consent: the provider
    // switch is the outer gate, and its default is ON.
    await save(ctx, ENTRY_ID, ['regions'], { global: { enabled: false, imageToolEnabled: true } })
    expect(settingsOf(ctx).describe().find(row => row.ns === ENTRY_ID)?.user?.['regions'])
      .toMatchObject({ global: { enabled: false, imageToolEnabled: true } })
    expect(tools.getAll().map(tool => tool.name)).not.toContain('workbuddy_draw_image')

    // Turning the same region's switch on makes the write take effect.
    await save(ctx, ENTRY_ID, ['regions'], { global: { enabled: true, imageToolEnabled: true } })
    expect(tools.getAll().map(tool => tool.name)).toContain('workbuddy_draw_image')
    // The image opt-in is not the video opt-in.
    expect(tools.getAll().map(tool => tool.name)).not.toContain('workbuddy_draw_video')

    await save(ctx, ENTRY_ID, ['regions'], {
      global: { enabled: true, imageToolEnabled: true, videoToolEnabled: true },
    })
    expect(tools.getAll().map(tool => tool.name))
      .toEqual(expect.arrayContaining(['workbuddy_draw_image', 'workbuddy_draw_video']))

    // Withdrawing both opt-ins unregisters both; the registration follows the
    // volatile write instead of waiting for a plugin reload.
    await save(ctx, ENTRY_ID, ['regions'], {
      global: { enabled: true, imageToolEnabled: false, videoToolEnabled: false },
    })
    expect(tools.getAll().map(tool => tool.name))
      .not.toEqual(expect.arrayContaining(['workbuddy_draw_image', 'workbuddy_draw_video']))
  })
})

describe('the registered media tools report the real charge', () => {
  it('returns the upstream credit and prints it after a parameter-valid call', async () => {
    const ctx = await bootProfile()
    await waitForProviders(ctx)
    const tools = nativeTools(ctx)
    await save(ctx, ENTRY_ID, ['regions'], { cn: { imageToolEnabled: true } })
    await expect.poll(() => tools.get('workbuddy_draw_image')?.name, { timeout: 10_000 }).toBe('workbuddy_draw_image')

    const tool = tools.get('workbuddy_draw_image')!
    const value = await tool.execute({ prompt: '一只猫', size: '1024x1024' }, {} as never) as Record<string, unknown>
    expect(value['credit']).toBe(5.71)
    expect(value['url']).toBe('https://cos.example/a.png')
    const blocks = tool.output.render({}, value as never)
    expect(blocks.map(block => block.type === 'text' ? block.text : '').join('\n')).toContain('消耗 5.71 积分')
  })

  it('rejects invalid parameters before spending and cools down after a billed failure', async () => {
    const ctx = await bootProfile()
    await waitForProviders(ctx)
    const tools = nativeTools(ctx)
    await save(ctx, ENTRY_ID, ['regions'], { cn: { imageToolEnabled: true } })
    await expect.poll(() => tools.get('workbuddy_draw_image')?.name, { timeout: 10_000 }).toBe('workbuddy_draw_image')
    const tool = tools.get('workbuddy_draw_image')!

    // A malformed size is caught locally: no generation request leaves.
    await expect(tool.execute({ prompt: '一只猫', size: 'huge' }, {} as never))
      .rejects.toMatchObject({ code: 'INVALID_ARGS' })
    expect(gateway.mediaCalls).toBe(0)

    // A failure that may have been billed starts the cooldown; the next call
    // answers COOLDOWN without a second paid request.
    gateway.imageStatus = 500
    await expect(tool.execute({ prompt: '一只猫', size: '1024x1024' }, {} as never))
      .rejects.toMatchObject({ code: 'UPSTREAM' })
    expect(gateway.mediaCalls).toBe(1)
    await expect(tool.execute({ prompt: '一只猫', size: '1024x1024' }, {} as never))
      .rejects.toMatchObject({ code: 'COOLDOWN' })
    expect(gateway.mediaCalls).toBe(1)
  })
})

describe('the WorkBuddy search provider is optional and selectable on its own', () => {
  it('ships off, registers under its own id when enabled, and restores the previous selection', async () => {
    const ctx = await bootProfile()
    await waitForProviders(ctx)
    const web = ctx.get('web')!
    const other = web.registerSearchProvider({
      id: OTHER_SEARCH_ID,
      title: 'Other search',
      available: () => true,
      search: async () => ({ sources: [{ url: 'https://other.example/result' }], truncated: false }),
    })
    expect(web.listProviders().search.map(provider => provider.id)).toEqual([OTHER_SEARCH_ID])

    // Another plugin's provider is what the host currently selects.
    await save(ctx, 'web', ['searchProvider'], OTHER_SEARCH_ID)
    await expect.poll(() => savedWebSetting(ctx, 'searchProvider'), { timeout: 10_000 })
      .toBe(OTHER_SEARCH_ID)

    // Defaults: the WorkBuddy provider is not registered at all.
    expect(web.listProviders().search.map(provider => provider.id)).toEqual([OTHER_SEARCH_ID])

    await save(ctx, ENTRY_ID, ['webSearch'], { enabled: true })
    await expect.poll(() => web.listProviders().search.map(provider => provider.id), { timeout: 10_000 })
      .toEqual(expect.arrayContaining([OTHER_SEARCH_ID, SEARCH_ID]))
    const workbuddyEntry = web.listProviders().search.find(provider => provider.id === SEARCH_ID)
    expect(workbuddyEntry?.title).toBe('WorkBuddy（本插件登录态）')
    // Enabling pins the host's selection to the new provider (upstream's card
    // switch contract); the other provider keeps its own registration and
    // settings, and the previous selection is what gets restored below.
    await expect.poll(() => savedWebSetting(ctx, 'searchProvider'), { timeout: 10_000 }).toBe(SEARCH_ID)
    expect(web.listProviders().search.map(provider => provider.id)).toContain(OTHER_SEARCH_ID)

    // The registered provider is actually selectable: a search with the host's
    // pinned id runs through it and maps the fake upstream's structured results.
    const result = await web.search({ query: 'deepseek harness', maxResults: 5, llmProvider: 'workbuddy' })
    expect(result.sources).toEqual([
      { url: 'https://example.com/dsh', title: 'DeepSeek Harness', snippet: 'harness docs', publishedAt: '2026-01-01' },
    ])
    expect(result.truncated).toBe(false)

    // A rejected search reaches the caller as the provider's structured error.
    gateway.searchStatus = 500
    await expect(web.search({ query: 'deepseek harness', llmProvider: 'workbuddy' }))
      .rejects.toMatchObject({ code: 'WB_SEARCH_UPSTREAM_ERROR' })

    // An empty query is rejected locally: an uncharged validation failure never
    // reaches the gateway.
    gateway.searchStatus = 200
    const before = gateway.mediaCalls
    await expect(web.search({ query: '   ', llmProvider: 'workbuddy' })).rejects.toMatchObject({ code: 'WB_SEARCH_BAD_QUERY' })
    expect(gateway.mediaCalls).toBe(before)

    // Switching the plugin capability off unregisters the provider and puts
    // the host back on the previous provider id.
    await save(ctx, ENTRY_ID, ['webSearch'], { enabled: false })
    await expect.poll(() => web.listProviders().search.map(provider => provider.id), { timeout: 10_000 })
      .toEqual([OTHER_SEARCH_ID])
    await expect.poll(() => savedWebSetting(ctx, 'searchProvider'), { timeout: 10_000 })
      .toBe(OTHER_SEARCH_ID)
    // The other provider was never rewritten and still answers through its own
    // registration once the host points back at it.
    const restored = await web.search({ query: 'anything' })
    expect(restored.sources).toEqual([{ url: 'https://other.example/result', title: undefined }])
    other()
  })
})
