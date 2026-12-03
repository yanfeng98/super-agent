/**
 * Accounts, the vault and the pool through THIS fork's real services.
 *
 * The vendored suite proves the individual pieces against hand-built doubles.
 * This file proves the composition the handoff's accounts-and-pool acceptance
 * names, on the packages the shipped Web application actually runs:
 *
 * - a real Loader profile with `@deepseek-ai/dsh-settings` and the plugin's
 *   own Host, so account discovery, region defaults, pool preferences and the
 *   `__save` path run against the real settings service;
 * - the plugin's own HTTP routes, so the transfer, OAuth, pool and benefit
 *   handlers are exercised through the code the card calls, not through a
 *   reimplementation of them;
 * - temporary desktop auth files and a temporary `DSH_HOME`, so the desktop
 *   application's files can be checked byte-for-byte and the plugin's vault can
 *   be located where the harness home puts it.
 *
 * Every upstream request is replaced on `fetch`; the loopback shims are the
 * plugin's real listeners. No test reaches WorkBuddy and none needs a real
 * sign-in: the auth documents are fixtures under the test's own home.
 */
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import Settings from '@deepseek-ai/dsh-settings'
import ConfigEditor from '@deepseek-ai/dsh-config-editor'
import { boot, initProfile, readProfilePatches, type ProfileContext } from '@deepseek-ai/dsh-app-boot'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as WorkBuddy from '../src/index.ts'
import {
  WORKBUDDY_ACCOUNT_CREDITS_PATH,
  WORKBUDDY_BENEFIT_CLAIM_PATH,
  WORKBUDDY_OAUTH_PATH,
  WORKBUDDY_POOL_PATH,
  WORKBUDDY_TRANSFER_PATH,
  WORKBUDDY_USAGE_PATH,
} from '../src/status-paths.ts'

/** The Loader entry id the Web bundle inserts. */
const ENTRY_ID = 'include:dsh-connect-workbuddy'

/** The CN catalog document the plugin's `/v3/config` reads. */
const CATALOG = [
  { id: 'free-1', name: 'Free One', maxInputTokens: 1_000_000, maxOutputTokens: 32_000, credits: 'x0 credits' },
  { id: 'paid-1', name: 'Paid One', maxInputTokens: 1_000_000, maxOutputTokens: 48_000, credits: 'x0.69 credits' },
]

/** One route the capture web server received. */
interface CapturedRoute {
  path: string
  handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
}

/** One booted profile and its disposer. */
interface Booted {
  ctx: Context
  captured: CapturedRoute[]
  dispose: () => Promise<void>
}

/** One upstream call the fake gateway received. */
interface GatewayCall {
  url: string
  authorization: string
}

let home: string | undefined
let previousHome: string | undefined
let realFetch: typeof fetch | undefined
const open: Booted[] = []
let gatewayCalls: GatewayCall[] = []

/**
 * Mutable gateway state, so a test can make one account differ from another
 * and watch a write change the answer the next read receives.
 */
interface GatewayState {
  /** Credit total per account token. */
  credits: Record<string, number>
  /** Whether a gift package is inside the 3-day window for that token. */
  expiringSoon: Record<string, boolean>
  /** Which tokens have claimed today's check-in. */
  checkedIn: Set<string>
  /** Which tokens have claimed the compensation campaign. */
  compensationClaimed: Set<string>
  /** The tokens whose check-in status claims an active campaign. */
  checkinActive: boolean
}

let gateway: GatewayState

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'wb-accounts-vault-pool-'))
  previousHome = process.env['DSH_HOME']
  process.env['DSH_HOME'] = home
  gatewayCalls = []
  gateway = {
    credits: {},
    expiringSoon: {},
    checkedIn: new Set(),
    compensationClaimed: new Set(),
    checkinActive: true,
  }
})

afterEach(async () => {
  for (const booted of open.splice(0)) await booted.dispose()
  if (realFetch !== undefined) globalThis.fetch = realFetch
  realFetch = undefined
  if (home !== undefined) await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  if (previousHome === undefined) delete process.env['DSH_HOME']
  else process.env['DSH_HOME'] = previousHome
})

/** A JSON response the way the gateway writes one. */
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

/** One `code: 0` envelope. */
function envelope(data: unknown): Response {
  return json({ code: 0, msg: 'OK', data })
}

/** The Authorization header of a request init, whatever form it took. */
function authorizationOf(init: RequestInit | undefined): string {
  const headers = init?.headers
  if (headers === undefined) return ''
  if (headers instanceof Headers) return headers.get('authorization') ?? ''
  if (Array.isArray(headers)) {
    const entry = headers.find(header => header[0]?.toLowerCase() === 'authorization')
    return entry?.[1] ?? ''
  }
  for (const [name, value] of Object.entries(headers)) {
    if (name.toLowerCase() === 'authorization') return String(value)
  }
  return ''
}

/** Replace the WorkBuddy gateway; loopback shims stay real. */
function installGateway(): void {
  realFetch = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    if (url.startsWith('http://127.0.0.1:') || url.startsWith('http://localhost:')) {
      return await realFetch!(input, init)
    }
    const authorization = authorizationOf(init)
    gatewayCalls.push({ url, authorization })
    const token = authorization.replace(/^Bearer /u, '')

    // Catalog and the read-only companion documents the plugin loads at mount.
    if (url.includes('/v3/config') || url.includes('/v2/enterprises/personal/models')) {
      return envelope({ models: CATALOG, agents: [{ name: 'cli', models: CATALOG.map(model => model.id) }] })
    }
    if (url.includes('/v2/chat/busy')) return envelope({})

    // Credit balances: a gift package whose window the test controls, so the
    // documented "expiring soon first" rule has something to order.
    if (url.includes('/v2/billing/meter/get-user-resource')) {
      const expireMs = gateway.expiringSoon[token] === true
        ? Date.now() + 2 * 86_400_000
        : Date.now() + 30 * 86_400_000
      return envelope({
        Response: {
          Data: {
            Accounts: [{
              PackageName: 'Gift',
              CapacityType: 1,
              CapacityRemain: gateway.credits[token] ?? 0,
              CapacitySize: gateway.credits[token] ?? 0,
              ExpiredTime: new Date(expireMs).toISOString(),
            }],
          },
        },
      })
    }

    // Daily check-in: status is idempotent, the claim flips it.
    if (url.includes('/billing/meter/checkin-activity-status')) {
      return envelope({
        active: gateway.checkinActive,
        today_checked_in: gateway.checkedIn.has(token),
        streak_days: 3,
        daily_credit: 60,
        today_credit: gateway.checkedIn.has(token) ? 60 : 0,
      })
    }
    if (url.includes('/billing/meter/daily-checkin')) {
      gateway.checkedIn.add(token)
      return envelope({ credit: 60, streak_days: 3 })
    }

    // Promotion: claimable until the claim is made, then invisible.
    if (url.includes('/billing/meter/compensation-status')) {
      const claimed = gateway.compensationClaimed.has(token)
      return envelope({
        active: !claimed,
        claimed,
        credit_num: 500,
        end_time: new Date(Date.now() + 5 * 86_400_000).toISOString().replace('T', ' ').slice(0, 19),
      })
    }
    if (url.includes('/billing/meter/claim-compensation')) {
      gateway.compensationClaimed.add(token)
      return envelope({})
    }
    if (url.includes('/billing/meter/check-gift-claimed')) {
      return envelope({ active: false, claimed: false, credit_num: 0 })
    }

    // A probe's real-volume request, answered as a successful stream.
    if (url.includes('/v2/chat/completions')) {
      return new Response(JSON.stringify({ usage: { credit: 0.01 } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }

    // OAuth: a state, a token, then the profile the token belongs to.
    if (url.includes('/v2/plugin/auth/state')) {
      return envelope({ state: 'state-1', auth_url: 'https://www.codebuddy.cn/login?state=state-1' })
    }
    if (url.includes('/v2/plugin/auth/token')) {
      return envelope({
        accessToken: 'token-oauth',
        refreshToken: 'refresh-oauth',
        domain: 'www.codebuddy.cn',
        expiresAt: Date.now() + 86_400_000,
      })
    }
    if (url.includes('/v2/plugin/account')) {
      return envelope({ uid: 'uid-oauth', nickname: 'OAuth User', uin: '100000000009' })
    }
    return json({}, 404)
  }) as typeof fetch
}

/** One desktop sign-in document, as the application writes it. */
async function writeAuthFile(
  name: string,
  overrides: { uid?: string, uin?: string, nickname?: string, domain?: string, token?: string } = {},
): Promise<string> {
  if (home === undefined) throw new Error('test home missing')
  const dir = join(home, 'auth')
  await mkdir(dir, { recursive: true })
  const file = join(dir, name)
  const token = overrides.token ?? 'token-alpha'
  await writeFile(file, JSON.stringify({
    account: {
      uid: overrides.uid ?? 'uid-host',
      uin: overrides.uin ?? '100000000001',
      nickname: overrides.nickname ?? 'Alpha',
      enterpriseId: '',
    },
    auth: {
      accessToken: token,
      refreshToken: `refresh-${token}`,
      tokenType: 'Bearer',
      domain: overrides.domain ?? 'www.codebuddy.cn',
      expiresAt: Date.now() + 86_400_000,
      refreshExpiresAt: Date.now() + 7 * 86_400_000,
    },
  }), 'utf8')
  return file
}

/** Boot one real Loader profile with the plugin under the Web bundle spelling. */
async function bootProfile(options: { authFile: string }): Promise<Booted> {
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
    {
      id: ENTRY_ID,
      name: 'cordis:workbuddy',
      config: { authFile: options.authFile, regions: { cn: { enabled: true } } },
    },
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
  const captured: CapturedRoute[] = []
  const ctx = await boot('test', join(dir, 'cordis.yml'), readProfilePatches('test', profile), (context) => {
    context.provide('profileContext', profile)
    context.provide('webServer', {
      register: (route: CapturedRoute) => {
        captured.push(route)
        return () => {}
      },
    } as never)
    Object.assign(context.loader.builtins, {
      editor: ConfigEditor,
      settings: Settings,
      llm: LlmRuntime,
      workbuddy: WorkBuddy,
    })
  })
  const booted: Booted = {
    ctx,
    captured,
    dispose: async () => { await ctx.fiber.dispose() },
  }
  open.push(booted)
  return booted
}

/** Release one booted profile early (a restart boots a second one). */
async function close(booted: Booted): Promise<void> {
  const at = open.indexOf(booted)
  if (at !== -1) open.splice(at, 1)
  await booted.dispose()
}

/** A loopback request as the plugin's route skeleton expects it. */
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

/** A response that records its status and every written chunk. */
function response(): {
  res: ServerResponse
  status: () => number
  body: () => string
} {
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

/** Call one registered route by path. */
async function callRoute(
  captured: CapturedRoute[],
  path: string,
  req: IncomingMessage,
): Promise<{ status: number, body: string, json: () => Record<string, unknown> }> {
  const route = captured.find(entry => entry.path === path)
  if (route === undefined) throw new Error(`route not registered: ${path}`)
  const answer = response()
  await route.handler(req, answer.res)
  return {
    status: answer.status(),
    body: answer.body(),
    json: () => JSON.parse(answer.body()) as Record<string, unknown>,
  }
}

/** The usage document, waited for because the shim binds asynchronously. */
async function usageDocument(booted: Booted, region = 'cn'): Promise<Record<string, unknown>> {
  let document: Record<string, unknown> = {}
  await expect.poll(async () => {
    const answer = await callRoute(booted.captured, WORKBUDDY_USAGE_PATH, request(
      'GET',
      `${WORKBUDDY_USAGE_PATH}?region=${region}&detail=fast`,
    ))
    document = JSON.parse(answer.body) as Record<string, unknown>
    return document['status']
  }, { timeout: 10_000 }).toBe('signed-in')
  return document
}

/** The account ids the plugin discovered, in the Host's order. */
interface WebAccount { id: string, accountName: string }
async function discoveredAccounts(booted: Booted, region = 'cn'): Promise<WebAccount[]> {
  const document = await usageDocument(booted, region)
  return (document['accounts'] ?? []) as WebAccount[]
}

/** The pool block the card reads. */
interface WebPool {
  enabled: boolean
  autoCheckin?: boolean
  checkinSupported: boolean
  memberAccountIds: string[]
  accounts: {
    accountId: string
    accountName: string
    member: boolean
    credits?: number
    expiringSoon?: number
    probe?: { outcome: string }
    checkedInToday?: boolean
    benefits?: { kind: string, title: string, creditNum: number }[]
  }[]
}
async function poolDocument(booted: Booted, region = 'cn'): Promise<WebPool> {
  return (await usageDocument(booted, region))['pool'] as WebPool
}

/** The vault's account files for one region, under the harness home. */
async function vaultIds(region = 'cn'): Promise<string[]> {
  if (home === undefined) throw new Error('test home missing')
  try {
    const entries = await readdir(join(home, 'workbuddy-vault', region))
    return entries.filter(name => name.endsWith('.json')).map(name => name.slice(0, -'.json'.length)).sort()
  } catch {
    return []
  }
}

/** A transfer file entry for a vault-only account. */
function transferRecord(uid: string, uin: string, token: string): Record<string, unknown> {
  return {
    access_token: token,
    refresh_token: `refresh-${token}`,
    uid,
    uin,
    nickname: 'Transfer User',
    domain: 'www.codebuddy.cn',
    expiresAt: Date.now() + 86_400_000,
    refreshExpiresAt: Date.now() + 7 * 86_400_000,
  }
}

/** Every token-shaped string the fixture world uses. */
const TOKENS = [
  'token-alpha',
  'refresh-token-alpha',
  'token-beta',
  'refresh-token-beta',
  'token-transfer',
  'refresh-token-transfer',
  'token-oauth',
  'refresh-oauth',
]

/** Assert a document carries none of the fixture tokens. */
function expectNoToken(text: string, label: string): void {
  for (const token of TOKENS) {
    expect(text, `${label} must not carry ${token}`).not.toContain(token)
  }
}

/** Save one region's literal value through the card's save route. */
async function saveRegion(booted: Booted, value: Record<string, unknown>): Promise<void> {
  const answer = await callRoute(booted.captured, '/plugins/dsh-connect-workbuddy/__save', request(
    'POST',
    '/plugins/dsh-connect-workbuddy/__save',
    { field: 'regions', value: { cn: value } },
  ))
  expect(answer.status).toBe(200)
}

describe('account discovery and the plugin vault', () => {
  it('discovers every desktop sign-in, keeps the desktop documents read-only, and writes the vault under the harness home', async () => {
    installGateway()
    const live = await writeAuthFile('workbuddy-desktop.info', { uid: 'uid-a', uin: '100000000001', nickname: 'Alpha', token: 'token-alpha' })
    const backup = await writeAuthFile('workbuddy-desktop-20260101.info', { uid: 'uid-b', uin: '100000000002', nickname: 'Beta', token: 'token-beta' })
    const before = new Map([
      [live, await readFile(live, 'utf8')],
      [backup, await readFile(backup, 'utf8')],
    ])
    const booted = await bootProfile({ authFile: live })

    const accounts = await discoveredAccounts(booted)
    expect(accounts.map(account => account.accountName).sort()).toEqual(['Alpha', 'Beta'])
    expect(accounts).toHaveLength(2)

    // The desktop application's files are a READ-ONLY source: a scan that
    // mirrors them into the vault must not touch them at all.
    for (const [file, text] of before) {
      expect(await readFile(file, 'utf8'), `${file} must stay byte-identical`).toBe(text)
    }

    // The plugin's own vault is under the harness home, one file per account,
    // keyed by the account id the Host reported.
    const ids = await vaultIds()
    expect(ids.sort()).toEqual(accounts.map(account => account.id).sort())
    for (const id of ids) {
      const entry = JSON.parse(await readFile(join(home!, 'workbuddy-vault', 'cn', `${id}.json`), 'utf8')) as {
        version: number
        accountId: string
        auth: { accessToken: string }
      }
      expect(entry.version).toBe(1)
      expect(entry.accountId).toBe(id)
      expect(entry.auth.accessToken).toMatch(/^token-/u)
    }
  }, 30_000)

  it('starts with an empty pool membership and automatic check-in off', async () => {
    installGateway()
    const live = await writeAuthFile('workbuddy-desktop.info', { token: 'token-alpha' })
    const booted = await bootProfile({ authFile: live })

    const pool = await poolDocument(booted)
    expect(pool.memberAccountIds).toEqual([])
    expect(pool.enabled).toBe(false)
    // Absent reads as OFF, the truth for a profile nobody has touched.
    expect(pool.autoCheckin).not.toBe(true)
    expect(pool.accounts.every(row => row.member === false)).toBe(true)

    // The empty pool refuses BOTH batch actions instead of degrading into
    // "then run every local account".
    for (const action of ['checkin', 'test']) {
      const refused = await callRoute(booted.captured, WORKBUDDY_POOL_PATH, request(
        'POST',
        `${WORKBUDDY_POOL_PATH}?region=cn&action=${action}`,
      ))
      expect(refused.status).toBe(409)
      expect(refused.json()).toMatchObject({ reason: 'no-members' })
    }
    // And no automatic claim happened on the startup path.
    expect(gatewayCalls.some(call => call.url.includes('/billing/meter/daily-checkin'))).toBe(false)
    // Read routes carry no credential material.
    expectNoToken(JSON.stringify(await usageDocument(booted)), 'usage document')
  }, 30_000)
})

describe('import, export, preview, scan sign-in and removal', () => {
  it('exports records, previews them redacted, imports a new account, signs in by scan and removes an account without touching the desktop files', async () => {
    installGateway()
    const live = await writeAuthFile('workbuddy-desktop.info', { token: 'token-alpha' })
    const desktopBefore = await readFile(live, 'utf8')
    const booted = await bootProfile({ authFile: live })
    const [alpha] = await discoveredAccounts(booted)
    expect(alpha).toBeDefined()
    const alphaId = alpha!.id

    // Export: the one response that carries live tokens, by contract.
    const exported = await callRoute(booted.captured, WORKBUDDY_TRANSFER_PATH, request(
      'POST',
      `${WORKBUDDY_TRANSFER_PATH}?region=cn&action=export`,
      { accountIds: [alphaId] },
    ))
    expect(exported.status).toBe(200)
    const exportBody = exported.json() as { accounts: Record<string, unknown>[] }
    expect(exportBody.accounts).toHaveLength(1)
    expect(exportBody.accounts[0]?.['access_token']).toBe('token-alpha')
    expect(exportBody.accounts[0]?.['refresh_token']).toBe('refresh-token-alpha')

    // Preview: the SAME file, answered with redacted fields and no token text.
    const fileText = JSON.stringify([...exportBody.accounts, transferRecord('uid-transfer', '100000000004', 'token-transfer')])
    const preview = await callRoute(booted.captured, WORKBUDDY_TRANSFER_PATH, request(
      'POST',
      `${WORKBUDDY_TRANSFER_PATH}?region=cn&action=preview`,
      { text: fileText },
    ))
    expect(preview.status).toBe(200)
    const previewBody = preview.json() as {
      total: number
      accounts: { uid?: string, nickname?: string, hasToken?: boolean }[]
    }
    expect(previewBody.total).toBe(2)
    expect(previewBody.accounts[1]).toMatchObject({ uid: 'uid-transfer', hasToken: true })
    expectNoToken(preview.body, 'import preview')

    // Import only the new record; the desktop account is already local.
    const imported = await callRoute(booted.captured, WORKBUDDY_TRANSFER_PATH, request(
      'POST',
      `${WORKBUDDY_TRANSFER_PATH}?region=cn&action=import`,
      { text: fileText, indexes: [1] },
    ))
    expect(imported.status).toBe(200)
    expect(imported.json()).toMatchObject({ imported: 1 })
    expectNoToken(imported.body, 'import answer')
    expect((await discoveredAccounts(booted)).map(account => account.accountName).sort())
      .toEqual(['Alpha', 'Transfer User'])

    // Scan sign-in: start and poll the OAuth session through the route the
    // card calls, and let the Host persist the finished credential.
    const started = await callRoute(booted.captured, WORKBUDDY_OAUTH_PATH, request(
      'POST',
      `${WORKBUDDY_OAUTH_PATH}?region=cn&action=start`,
    ))
    expect(started.status).toBe(200)
    const startBody = started.json() as { loginId: string, verificationUri: string }
    expect(startBody.verificationUri).toContain('state-1')
    const polled = await callRoute(booted.captured, WORKBUDDY_OAUTH_PATH, request(
      'POST',
      `${WORKBUDDY_OAUTH_PATH}?region=cn&action=poll`,
      { loginId: startBody.loginId },
    ))
    expect(polled.status).toBe(200)
    expect(polled.json()).toMatchObject({ done: true, accountName: 'OAuth User' })
    expectNoToken(polled.body, 'OAuth poll answer')
    expect((await discoveredAccounts(booted)).map(account => account.accountName).sort())
      .toEqual(['Alpha', 'OAuth User', 'Transfer User'])

    // Removal: forgets the plugin's vault entry (and its dismissal keeps a
    // rescan from resurrecting it), never the desktop application's file.
    const transferId = (await discoveredAccounts(booted)).find(account => account.accountName === 'Transfer User')!.id
    const removed = await callRoute(booted.captured, WORKBUDDY_POOL_PATH, request(
      'POST',
      `${WORKBUDDY_POOL_PATH}?region=cn&action=remove&accountId=${encodeURIComponent(transferId)}`,
    ))
    expect(removed.status).toBe(200)
    expect(removed.json()).toMatchObject({ action: 'remove', accountId: transferId, removed: true })
    expectNoToken(removed.body, 'removal answer')
    expect((await discoveredAccounts(booted)).map(account => account.accountName).sort())
      .toEqual(['Alpha', 'OAuth User'])
    expect(await vaultIds()).not.toContain(transferId)

    expect(await readFile(live, 'utf8'), 'the desktop file must stay byte-identical').toBe(desktopBefore)
    // The vault still holds the other accounts, including the scanned one.
    expect(await vaultIds()).toContain(alphaId)
  }, 60_000)
})

describe('credential hygiene', () => {
  it('keeps token material out of the route answers the UI reads and out of the plugin log lines', async () => {
    installGateway()
    const live = await writeAuthFile('workbuddy-desktop.info', { token: 'token-alpha' })
    const logs: string[] = []
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => {
      logs.push(String(chunk))
      return true
    })
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: unknown) => {
      logs.push(String(chunk))
      return true
    })
    const consoleError = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      logs.push(args.map(String).join(' '))
    })
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
      logs.push(args.map(String).join(' '))
    })
    try {
      const booted = await bootProfile({ authFile: live })
      const [alpha] = await discoveredAccounts(booted)
      const usage = await callRoute(booted.captured, WORKBUDDY_USAGE_PATH, request('GET', `${WORKBUDDY_USAGE_PATH}?region=cn`))
      expectNoToken(usage.body, 'usage document')
      const credits = await callRoute(booted.captured, WORKBUDDY_ACCOUNT_CREDITS_PATH, request(
        'GET',
        `${WORKBUDDY_ACCOUNT_CREDITS_PATH}?region=cn`,
      ))
      expectNoToken(credits.body, 'account-credits document')
      // The plugin's own log lines never carry a token: the usage and credit
      // reads above are the documents the card renders.
      expectNoToken(logs.join('\n'), 'plugin log output')

      // A malformed import is a real failure path: its answer and its log lines
      // name the position, never the record's credential.
      const failed = await callRoute(booted.captured, WORKBUDDY_TRANSFER_PATH, request(
        'POST',
        `${WORKBUDDY_TRANSFER_PATH}?region=cn&action=import`,
        { text: JSON.stringify([{ access_token: 'token-transfer', refresh_token: 'refresh-token-transfer', uid: '' }]), indexes: [0] },
      ))
      expectNoToken(failed.body, 'failed import answer')
      expectNoToken(logs.join('\n'), 'plugin log output after a failed import')
      expect(alpha).toBeDefined()
    } finally {
      stdout.mockRestore()
      stderr.mockRestore()
      consoleError.mockRestore()
      consoleWarn.mockRestore()
    }
  }, 30_000)
})

describe('pool membership, ordering, batches and benefits', () => {
  it('runs the checked members only, orders them by the documented rule, claims benefits and keeps check-in opt-in', async () => {
    installGateway()
    const live = await writeAuthFile('workbuddy-desktop.info', { uid: 'uid-a', uin: '100000000001', nickname: 'Alpha', token: 'token-alpha' })
    await writeAuthFile('workbuddy-desktop-2.info', { uid: 'uid-b', uin: '100000000002', nickname: 'Beta', token: 'token-beta' })
    const desktopBefore = await readFile(live, 'utf8')
    const booted = await bootProfile({ authFile: live })
    const accounts = await discoveredAccounts(booted)
    const alphaId = accounts.find(account => account.accountName === 'Alpha')!.id
    const betaId = accounts.find(account => account.accountName === 'Beta')!.id

    // Alpha's gift is inside the 3-day window, Beta's is a month away: the
    // documented order is "expiring soon first", not "highest balance first".
    gateway.credits = { 'token-alpha': 120, 'token-beta': 9000 }
    gateway.expiringSoon = { 'token-alpha': true }

    await saveRegion(booted, {
      enabled: true,
      pool: { enabled: true, memberAccountIds: [alphaId, betaId], targetModelId: 'free-1' },
    })
    await expect.poll(async () => (await poolDocument(booted)).memberAccountIds, { timeout: 25_000 })
      .toEqual([alphaId, betaId])
    const pool = await poolDocument(booted)
    expect(pool.enabled).toBe(true)
    expect(pool.autoCheckin).not.toBe(true)

    // The full document pays for the per-account credit readings; their order
    // is the pool's ranking, with the account whose points are about to lapse
    // first.
    await expect.poll(async () => {
      const document = await callRoute(booted.captured, WORKBUDDY_USAGE_PATH, request(
        'GET',
        `${WORKBUDDY_USAGE_PATH}?region=cn`,
      ))
      const full = JSON.parse(document.body) as { pool: WebPool }
      return full.pool.accounts.map(row => row.accountId)
    }, { timeout: 25_000 }).toEqual([alphaId, betaId])
    const ranked = await callRoute(booted.captured, WORKBUDDY_USAGE_PATH, request('GET', `${WORKBUDDY_USAGE_PATH}?region=cn`))
    const rankedPool = (JSON.parse(ranked.body) as { pool: WebPool }).pool
    expect(rankedPool.accounts[0]).toMatchObject({ accountId: alphaId, credits: 120, expiringSoon: 120 })

    // Batch test: one NDJSON line per member, and a real probe per member.
    const tested = await callRoute(booted.captured, WORKBUDDY_POOL_PATH, request(
      'POST',
      `${WORKBUDDY_POOL_PATH}?region=cn&action=test`,
    ))
    expect(tested.status).toBe(200)
    const lines = tested.body.split('\n').filter(line => line.trim() !== '').map(line => JSON.parse(line) as {
      action?: string
      modelId?: string
      row?: { accountId: string, result: { outcome: string } }
      done?: boolean
    })
    expect(lines[0]).toMatchObject({ action: 'test', modelId: 'free-1' })
    expect(lines.filter(line => line.row !== undefined).map(line => [line.row!.accountId, line.row!.result.outcome]))
      .toEqual([[alphaId, 'ok'], [betaId, 'ok']])
    expect(lines.at(-1)).toMatchObject({ done: true })
    expect(gatewayCalls.filter(call => call.url.includes('/v2/chat/completions'))).toHaveLength(2)

    // The measurements are persisted, so the next pool reading shows them.
    await expect.poll(async () => {
      const document = await callRoute(booted.captured, WORKBUDDY_USAGE_PATH, request('GET', `${WORKBUDDY_USAGE_PATH}?region=cn`))
      const full = JSON.parse(document.body) as { pool: WebPool }
      return full.pool.accounts.filter(row => row.member).map(row => row.probe?.outcome)
    }, { timeout: 25_000 }).toEqual(['ok', 'ok'])

    // Batch check-in: reads the day's status first and claims once per member.
    const checked = await callRoute(booted.captured, WORKBUDDY_POOL_PATH, request(
      'POST',
      `${WORKBUDDY_POOL_PATH}?region=cn&action=checkin`,
    ))
    expect(checked.status).toBe(200)
    expectNoToken(checked.body, 'check-in answer')
    const checkedRows = (checked.json() as { rows: { accountId: string, status: string }[] }).rows
    expect(checkedRows.map(row => [row.accountId, row.status])).toEqual([
      [alphaId, 'claimed'],
      [betaId, 'claimed'],
    ])
    const claimsAfterFirst = gatewayCalls.filter(call => call.url.includes('/billing/meter/daily-checkin')).length
    expect(claimsAfterFirst).toBe(2)

    // Idempotent: a second batch reports "already" and sends NO second claim.
    const again = await callRoute(booted.captured, WORKBUDDY_POOL_PATH, request(
      'POST',
      `${WORKBUDDY_POOL_PATH}?region=cn&action=checkin`,
    ))
    expect((again.json() as { rows: { status: string }[] }).rows.map(row => row.status)).toEqual(['already', 'already'])
    expect(gatewayCalls.filter(call => call.url.includes('/billing/meter/daily-checkin'))).toHaveLength(claimsAfterFirst)

    // The default-off automatic check-in never fired on its own.
    expect(await poolDocument(booted)).not.toHaveProperty('autoCheckinToday')

    // Benefits: the full read advertises the campaign on the account row, the
    // claim route redeems one account, and the next read drops the row.
    await expect.poll(async () => {
      const document = await callRoute(booted.captured, WORKBUDDY_USAGE_PATH, request('GET', `${WORKBUDDY_USAGE_PATH}?region=cn`))
      const full = JSON.parse(document.body) as { pool: WebPool }
      return full.pool.accounts.find(row => row.accountId === alphaId)?.benefits?.map(benefit => benefit.kind)
    }, { timeout: 25_000 }).toEqual(['compensation'])
    const claim = await callRoute(booted.captured, WORKBUDDY_BENEFIT_CLAIM_PATH, request(
      'POST',
      `${WORKBUDDY_BENEFIT_CLAIM_PATH}?region=cn&accountId=${encodeURIComponent(alphaId)}&kind=compensation`,
    ))
    expect(claim.status).toBe(200)
    expect(claim.json()).toMatchObject({ claimed: true })
    expectNoToken(claim.body, 'benefit claim answer')
    expect(gatewayCalls.some(call => call.url.includes('/billing/meter/claim-compensation'))).toBe(true)
    await expect.poll(async () => {
      const document = await callRoute(booted.captured, WORKBUDDY_USAGE_PATH, request('GET', `${WORKBUDDY_USAGE_PATH}?region=cn`))
      const full = JSON.parse(document.body) as { pool: WebPool }
      return full.pool.accounts.find(row => row.accountId === alphaId)?.benefits
    }, { timeout: 25_000 }).toBeUndefined()

    expect(await readFile(live, 'utf8'), 'the desktop file must stay byte-identical').toBe(desktopBefore)

    // The saved membership is a settings value, so a restart must bring it
    // back — and an automatic claim must still be OFF, never inferred from the
    // pool being enabled.
    await close(booted)
    const restarted = await bootProfile({ authFile: live })
    const restored = await poolDocument(restarted)
    expect(restored.memberAccountIds).toEqual([alphaId, betaId])
    expect(restored.enabled).toBe(true)
    expect(restored.autoCheckin).not.toBe(true)
    expect(gatewayCalls.filter(call => call.url.includes('/billing/meter/daily-checkin'))).toHaveLength(claimsAfterFirst)
  }, 90_000)
})

describe('per-account credit readings follow the region', () => {
  it('answers each region from its own accounts and never ships a credential', async () => {
    installGateway()
    const cnLive = await writeAuthFile('workbuddy-desktop.info', { uid: 'uid-cn', uin: '100000000001', nickname: 'CN One', token: 'token-alpha' })
    await writeAuthFile('workbuddy-desktop-global.info', {
      uid: 'uid-global',
      uin: '100000000005',
      nickname: 'Global One',
      domain: 'www.workbuddy.ai',
      token: 'token-beta',
    })
    gateway.credits = { 'token-alpha': 1072, 'token-beta': 88 }
    const booted = await bootProfile({ authFile: cnLive })

    const cn = await callRoute(booted.captured, WORKBUDDY_ACCOUNT_CREDITS_PATH, request(
      'GET',
      `${WORKBUDDY_ACCOUNT_CREDITS_PATH}?region=cn`,
    ))
    expect(cn.status).toBe(200)
    expectNoToken(cn.body, 'CN credit reading')
    const cnCredit = cn.json() as { accounts: { accountId: string, accountName: string, credits?: number, error?: string }[] }
    expect(cnCredit.accounts.map(account => [account.accountName, account.credits])).toEqual([['CN One', 1072]])

    const global = await callRoute(booted.captured, WORKBUDDY_ACCOUNT_CREDITS_PATH, request(
      'GET',
      `${WORKBUDDY_ACCOUNT_CREDITS_PATH}?region=global`,
    ))
    expect(global.status).toBe(200)
    expectNoToken(global.body, 'global credit reading')
    const globalCredit = global.json() as { accounts: { accountName: string, credits?: number }[] }
    expect(globalCredit.accounts.map(account => [account.accountName, account.credits])).toEqual([['Global One', 88]])

    // The credit reading is a READ: no claim, no check-in and no other write
    // reached the upstream while two regions were read.
    expect(gatewayCalls.some(call =>
      call.url.includes('/billing/meter/daily-checkin')
      || call.url.includes('/claim-'),
    )).toBe(false)

    // The composer readout's region mapping is the same two providers; its
    // render path is covered by `composer-credits-gate.spec.ts` and
    // `composer-credits-render.spec.tsx`, which pin that a WorkBuddy session
    // reads its own region and a foreign provider reads nothing.
    const usageCn = await usageDocument(booted, 'cn')
    const usageGlobal = await usageDocument(booted, 'global')
    expect(usageCn['region']).toBe('cn')
    expect(usageGlobal['region']).toBe('global')
    expectNoToken(JSON.stringify(usageCn), 'CN usage document')
    expectNoToken(JSON.stringify(usageGlobal), 'global usage document')
  }, 30_000)
})
