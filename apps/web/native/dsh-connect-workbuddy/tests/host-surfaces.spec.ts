/**
 * The plugin's host surfaces through THIS fork's real services.
 *
 * The vendored suite proves the pieces against 0.1.7-shaped doubles. This file
 * proves the composition the handoff's host-surfaces acceptance names, using
 * the packages the shipped Web application actually runs:
 *
 * - `@deepseek-ai/dsh-settings` and `@deepseek-ai/dsh-config-editor` inside a
 *   real Loader profile, so the WorkBuddy namespace is the one the Settings
 *   service serves and a save really lands in the profile patch;
 * - `@deepseek-ai/dsh-host-webserver`, so the usage and account-credits read
 *   routes answer over HTTP with the fork's admission layer in place;
 * - the Loader entry id the Web bundle uses (`include:dsh-connect-workbuddy`),
 *   so namespace resolution is exercised against the spelling that broke the
 *   card's switch when it was read from a constant instead.
 *
 * Every request stays local. The loopback shims are real listeners; only the
 * WorkBuddy gateway is replaced, on `fetch`, for the upstream hosts. No test
 * reaches WorkBuddy and none needs a real account: the sign-in document is a
 * temporary file under the test's own home.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Context } from '@deepseek-ai/cordis'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import Settings from '@deepseek-ai/dsh-settings'
import ConfigEditor from '@deepseek-ai/dsh-config-editor'
import { boot, initProfile, readProfilePatches, type ProfileContext } from '@deepseek-ai/dsh-app-boot'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as WorkBuddy from '../src/index.ts'
import {
  WORKBUDDY_ACCOUNT_CREDITS_PATH,
  WORKBUDDY_USAGE_PATH,
} from '../src/status-paths.ts'

/** The Loader entry id the Web bundle inserts. */
const ENTRY_ID = 'include:dsh-connect-workbuddy'

/** The CN catalog document the plugin's `/v3/config` reads. */
const CATALOG = [
  { id: 'kimi-k3', name: 'Kimi-K3', maxInputTokens: 1_000_000, maxOutputTokens: 32_000, credits: 'x0.69 credits' },
  { id: 'glm-5.3', name: 'GLM-5.3', maxInputTokens: 1_000_000, maxOutputTokens: 48_000, credits: 'x0.11 credits' },
]

/** The five choices the host-surfaces acceptance names. */
const CHOICES = {
  enabledModelIds: ['kimi-k3'],
  imageModelIds: ['kimi-k3'],
  offModelIds: ['kimi-k3'],
  contextBudgets: { 'kimi-k3': 200_000 },
  defaultThinkingEfforts: { 'kimi-k3': 'high' },
}

/** One route the plugin registered on the capture web server. */
interface CapturedRoute {
  path: string
  auth?: unknown
  handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
}

/** Which web server the profile mounts. */
type WebServerFixture = 'none' | 'capture' | 'real'

/** One booted profile and its disposer. */
interface Booted {
  ctx: Context
  captured: CapturedRoute[]
  patchPath: string
  dispose: () => Promise<void>
}

let home: string | undefined
let previousHome: string | undefined
let realFetch: typeof fetch | undefined
const open: Booted[] = []

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'wb-host-surfaces-'))
  previousHome = process.env['DSH_HOME']
  process.env['DSH_HOME'] = home
})

afterEach(async () => {
  for (const booted of open.splice(0)) await booted.dispose()
  if (realFetch !== undefined) globalThis.fetch = realFetch
  realFetch = undefined
  if (home !== undefined) await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  if (previousHome === undefined) delete process.env['DSH_HOME']
  else process.env['DSH_HOME'] = previousHome
})

/** Replace the gateway, never the loopback shim (see the file header). */
function installGateway(): void {
  realFetch = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    if (url.startsWith('http://127.0.0.1:') || url.startsWith('http://localhost:')) {
      return await realFetch!(input, init)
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
    account: { uid: 'uid-host', uin: '100000000001', nickname: 'Alpha', enterpriseId: '' },
    auth: {
      accessToken: 'token-host',
      refreshToken: 'refresh-host',
      tokenType: 'Bearer',
      domain: 'www.codebuddy.cn',
      expiresAt: Date.now() + 86_400_000,
      refreshExpiresAt: Date.now() + 7 * 86_400_000,
    },
  }), 'utf8')
  return file
}

/** Boot one real Loader profile with the plugin under the Web bundle spelling. */
async function bootProfile(options: { authFile?: string, webServer?: WebServerFixture } = {}): Promise<Booted> {
  if (home === undefined) throw new Error('test home missing')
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
    { id: ENTRY_ID, name: 'cordis:workbuddy', config: { authFile: options.authFile ?? join(profileHome, 'missing-auth') } },
  ]
  if (options.webServer === 'real') rows.push({ id: 'webserver', name: 'cordis:webserver', config: { host: '127.0.0.1', port: 0 } })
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
  const captured: CapturedRoute[] = []
  const ctx = await boot('test', join(dir, 'cordis.yml'), readProfilePatches('test', profile), (context) => {
    context.provide('profileContext', profile)
    if (options.webServer === 'capture') {
      context.provide('webServer', {
        register: (route: CapturedRoute) => {
          captured.push(route)
          return () => {}
        },
      } as never)
    }
    Object.assign(context.loader.builtins, {
      editor: ConfigEditor,
      settings: Settings,
      llm: LlmRuntime,
      workbuddy: WorkBuddy,
      webserver: WebServer,
    })
  })
  const booted: Booted = {
    ctx,
    captured,
    patchPath: profile.patchPath,
    dispose: async () => { await ctx.fiber.dispose() },
  }
  open.push(booted)
  return booted
}

/** Release one booted profile early (the restart case boots a second one). */
async function close(booted: Booted): Promise<void> {
  const at = open.indexOf(booted)
  if (at !== -1) open.splice(at, 1)
  await booted.dispose()
}

/** A loopback request as the plugin's own route skeleton expects it. */
function request(method: string, url: string, body?: unknown): IncomingMessage {
  return {
    method,
    url,
    headers: { host: '127.0.0.1:3080' },
    socket: { localAddress: '127.0.0.1' },
    on(event: string, listener: (chunk?: Buffer) => void) {
      if (event === 'data' && body !== undefined) listener(Buffer.from(JSON.stringify(body)))
      if (event === 'end') listener()
      return this
    },
  } as unknown as IncomingMessage
}

/** A response that records its status and body. */
function response(): { res: ServerResponse, status: () => number, body: () => string } {
  let status = 0
  let payload = ''
  const res = {
    setHeader() { return res },
    writeHead(code: number) { status = code; return res },
    write(chunk: string) { payload += chunk; return true },
    end(chunk?: string) { if (chunk !== undefined) payload += chunk },
  } as unknown as ServerResponse
  return { res, status: () => status, body: () => payload }
}

async function callRoute(captured: CapturedRoute[], path: string, req: IncomingMessage): Promise<{ status: number, body: string }> {
  const route = captured.find(entry => entry.path === path)
  if (route === undefined) throw new Error(`route not registered: ${path}`)
  const answer = response()
  await route.handler(req, answer.res)
  return { status: answer.status(), body: answer.body() }
}

/** The signed-in usage document, waited for because the shim binds asynchronously. */
async function usageDocument(booted: Booted): Promise<Record<string, unknown>> {
  let document: Record<string, unknown> = {}
  await expect.poll(async () => {
    const answer = await callRoute(booted.captured, WORKBUDDY_USAGE_PATH, request('GET', `${WORKBUDDY_USAGE_PATH}?region=cn&detail=fast`))
    document = JSON.parse(answer.body) as Record<string, unknown>
    return document['status']
  }, { timeout: 10_000 }).toBe('signed-in')
  return document
}

/**
 * Wait until the usage document reports the saved region choices.
 *
 * `usageDocument` only waits for the sign-in status, while the saved fields
 * appear once the Loader has committed the volatile config update — a step
 * after the save response. Asserting them on the first signed-in read pinned
 * that scheduling order. A boot-time catalog repair that read the profile
 * before the save could also overwrite it outright; that lost update is fixed
 * in `writeRegionCatalog` with a revision check. Persistence is the claim this
 * case makes, so it polls the fields and gives a fully loaded runner room to
 * reach them.
 */
async function expectUsageChoices(booted: Booted): Promise<void> {
  await expect.poll(async () => {
    const document = await usageDocument(booted)
    return {
      enabledModelIds: document['enabledModelIds'],
      imageModelIds: document['imageModelIds'],
      offModelIds: document['offModelIds'],
      contextBudgets: document['contextBudgets'],
      defaultThinkingEfforts: document['defaultThinkingEfforts'],
    }
  }, { timeout: 25_000 }).toEqual(CHOICES)
}

const CREDENTIAL_PATTERN = /(?:accessToken|refreshToken|access_token|refresh_token|token-host|refresh-host)/u

describe('settings namespace through the real settings service', () => {
  it('resolves to the Loader entry id and advertises it to the model directory', async () => {
    const booted = await bootProfile()
    const settings = booted.ctx.get('settings') as {
      describe(): { ns: string, autoGenerate: boolean, value: Record<string, unknown> }[]
    }
    // The entry id — not the declared `workbuddy` fallback — is what the host
    // serves, so this is the namespace the models settings page and the card's
    // save endpoint must address.
    const descriptor = settings.describe().find(row => row.ns === ENTRY_ID)
    expect(descriptor, 'the settings service must serve the Loader entry id').toBeDefined()
    expect(descriptor?.autoGenerate).toBe(true)
    // The descriptor carries the volatile region document the card reads.
    expect(descriptor?.value['regions']).toBeTypeOf('object')
    // Credential material never enters the settings document: the values are
    // the plugin's own configuration, not the vault it points at.
    expect(JSON.stringify(descriptor)).not.toMatch(CREDENTIAL_PATTERN)

    // The configurable-provider directory advertises the same namespace, which
    // is how the host's model settings page resolves the plugin row.
    await expect.poll(() => {
      const entries = booted.ctx.get('llm')!
      return entries.listConfigurableProviders().map(entry => [entry.provider, entry.settingsNs])
    }, { timeout: 10_000 }).toEqual([
      ['workbuddy', ENTRY_ID],
      ['workbuddy-global', ENTRY_ID],
    ])
  })
})

describe('read routes over the real host webserver', () => {
  it('answers usage and account-credits from the plugin state without credential material', async () => {
    installGateway()
    const authFile = await writeAuthFile()
    const booted = await bootProfile({ authFile, webServer: 'real' })
    const origin = booted.ctx.get('webServer')!.getOrigin()

    // `detail=fast` is the first-paint read: local state only, no billing call.
    // Wait for the startup seed, so the directory asserted below is the
    // plugin's own roster rather than its static fallback.
    let usageText = ''
    await expect.poll(async () => {
      const answer = await fetch(`${origin}${WORKBUDDY_USAGE_PATH}?region=cn&detail=fast`)
      usageText = await answer.text()
      const body = JSON.parse(usageText) as { status?: string, models?: { id: string }[] }
      return body.status === 'signed-in' ? (body.models ?? []).map(model => model.id) : []
    }, { timeout: 10_000 }).toContain('kimi-k3')
    const usage = JSON.parse(usageText) as { enabled: boolean, models: { id: string, creditMultiplier?: number }[] }
    expect(usage).toMatchObject({ status: 'signed-in', enabled: true })
    expect(usage.models.find(model => model.id === 'kimi-k3')?.creditMultiplier, 'the picker price comes from the plugin catalog').toBe(0.69)

    // The read routes are admitted to the host's in-process caller (0.2.3
    // admission defaults to `required`); the body must still carry no token.
    const credits = await fetch(`${origin}${WORKBUDDY_ACCOUNT_CREDITS_PATH}?region=cn`)
    expect(credits.status).toBe(200)
    const creditsBody = await credits.text()
    expect(creditsBody).toContain('accountName')
    for (const body of [usageText, creditsBody]) {
      expect(body).not.toMatch(CREDENTIAL_PATTERN)
    }

    // The default admission policy still protects a write route, so an
    // anonymous caller cannot drive the settings/credential surface.
    const refused = await fetch(`${origin}/plugins/dsh-connect-workbuddy/__save`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ field: 'regions', value: {} }),
    })
    expect(refused.status).not.toBe(200)
  }, 30_000)
})

describe('model choices persist and survive a restart', () => {
  it('writes every choice through the plugin save route, the profile patch, and a fresh boot', async () => {
    installGateway()
    const authFile = await writeAuthFile()
    const first = await bootProfile({ authFile, webServer: 'capture' })
    await expect.poll(() => first.captured.length, { timeout: 10_000 }).toBeGreaterThanOrEqual(16)

    const before = await usageDocument(first)
    expect(before['enabledModelIds']).toEqual([])

    const saved = await callRoute(first.captured, '/plugins/dsh-connect-workbuddy/__save', request(
      'POST',
      '/plugins/dsh-connect-workbuddy/__save',
      { field: 'regions', value: { cn: CHOICES } },
    ))
    expect(saved.status).toBe(200)

    // The choice is the plugin's own settings path: the save endpoint merges
    // the posted slot and writes it through the HOST settings service.
    await expectUsageChoices(first)
    // The choices reach the plugin's behavior, not only its readout: the
    // enabled filter leaves one model, whose promoted budget and image opt-in
    // are what the picker and the adapter will use.
    const runtime = first.ctx.get('llm')!
    await expect.poll(async () => (await runtime.listModels('workbuddy')).map(model => model.id), { timeout: 10_000 })
      .toEqual(['kimi-k3'])
    const chosen = await runtime.resolveModelInfo('workbuddy', 'kimi-k3')
    expect(chosen.context?.contextWindow).toBe(200_000)
    expect(chosen.inputModalities).toEqual(['text', 'image'])

    // Persisted where the Loader will find it again.
    const patch = await readFile(first.patchPath, 'utf8')
    expect(patch).toContain('enabledModelIds')
    expect(patch).toContain('200000')
    expect(patch).toContain('high')

    // Restart: a new process tree reads the profile patch, so a value that
    // survived only in memory would disappear here.
    await close(first)

    const second = await bootProfile({ authFile, webServer: 'capture' })
    const runtimeAfter = second.ctx.get('llm')!
    await expect.poll(async () => (await runtimeAfter.listModels('workbuddy')).map(model => model.id), { timeout: 10_000 })
      .toEqual(['kimi-k3'])
    const restored = await runtimeAfter.resolveModelInfo('workbuddy', 'kimi-k3')
    expect(restored.context?.contextWindow).toBe(200_000)
    expect(restored.inputModalities).toEqual(['text', 'image'])
    await expectUsageChoices(second)
    // And the settings service describes the same five choices after the boot.
    const settings = second.ctx.get('settings') as { describe(): { ns: string, value: Record<string, unknown> }[] }
    const descriptor = settings.describe().find(row => row.ns === ENTRY_ID)
    expect(descriptor?.value['regions']).toMatchObject({ cn: CHOICES })
  }, 60_000)
})
