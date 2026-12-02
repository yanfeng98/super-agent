/**
 * The provider slice through THIS fork's LLM seam.
 *
 * The vendored suite proves the adapter, the shim and the credential store one
 * at a time. This file proves the composition the handoff's provider-core
 * acceptance names: both routes registered against `@deepseek-ai/dsh-llm`, the
 * plugin's model discovery answering through `ctx.llm.discoverModels`, and one
 * real chat stream (text deltas + a tool call) travelling
 * `ctx.llm.stream` → adapter → loopback shim → a fake gateway.
 *
 * Every request is local. The loopback shim is a real listener; only the
 * gateway is replaced, and the replacement sits on `fetch` for the upstream
 * hosts while loopback calls delegate to the real implementation. No test
 * reaches WorkBuddy, and none needs a real account: accounts are temporary
 * files under the test's own home, exactly like the desktop application's
 * documents.
 */
import { Context, Service } from '@deepseek-ai/cordis'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as WorkBuddy from '../src/index.ts'
import { workbuddyAccountId, workbuddyVaultDir } from '../src/auth.ts'

/** The config object the mounted plugin reads; reset between tests. */
let liveConfig: Record<string, unknown> = {}
let context: Context | undefined
/** The real `fetch`, restored after every test. */
let realFetch: (input: unknown, init?: unknown) => Promise<Response>
/** Chat bodies the fake gateway received during ONE test. */
let bodies: Record<string, unknown>[] = []
/** The test's own DSH home, so vault writes never leak between cases. */
let home = ''
let previousHome: string | undefined

/**
 * The settings service the host would supply. The plugin is mounted with a
 * direct `apply(ctx, config)` call, so `config` is a plain object this service
 * and the plugin share by reference; `update()` mutates it and announces the
 * volatile write, exactly like the Loader.
 */
class MemorySettings extends Service {
  constructor(ctx: Context) { super(ctx, 'settings') }
  configure() { return () => {} }
  describe() {
    return [{
      ns: WorkBuddy.WORKBUDDY_SETTINGS_NS,
      autoGenerate: true,
      revision: 0,
      applies: 'live',
      value: liveConfig,
    }]
  }
  async update(_ns: string, patch: Record<string, unknown>): Promise<void> {
    for (const [key, value] of Object.entries(patch)) liveConfig[key] = structuredClone(value)
    ;(context as unknown as { emit(name: string): void })?.emit('loader/volatile-update')
  }
}

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'wb-provider-core-'))
  previousHome = process.env['DSH_HOME']
  process.env['DSH_HOME'] = home
  realFetch = globalThis.fetch as unknown as (input: unknown, init?: unknown) => Promise<Response>
  bodies = []
  liveConfig = {}
})

afterEach(async () => {
  globalThis.fetch = realFetch
  await context?.fiber.dispose()
  context = undefined
  liveConfig = {}
  if (previousHome === undefined) delete process.env['DSH_HOME']
  else process.env['DSH_HOME'] = previousHome
})

/** One CN desktop sign-in document, as the application writes it. */
async function cnAuthFile(): Promise<string> {
  const dir = join(home, 'auth')
  await mkdir(dir, { recursive: true })
  const file = join(dir, 'workbuddy-desktop.info')
  await writeFile(file, JSON.stringify({
    account: { uid: 'uid-provider', uin: '100000000001', nickname: 'Provider', enterpriseId: '' },
    auth: {
      accessToken: 'token-provider',
      refreshToken: 'refresh-provider',
      tokenType: 'Bearer',
      domain: 'www.codebuddy.cn',
      expiresAt: Date.now() + 86_400_000,
      refreshExpiresAt: Date.now() + 7 * 86_400_000,
    },
  }), 'utf8')
  return file
}

/** The CN catalog document the plugin's `/v3/config` reads. */
const CATALOG = [
  { id: 'kimi-k3', name: 'Kimi-K3', maxInputTokens: 1_000_000, maxOutputTokens: 32_000, credits: 'x0.69 credits' },
  { id: 'glm-5.3', name: 'GLM-5.3', maxInputTokens: 1_000_000, maxOutputTokens: 48_000, credits: 'x0.11 credits' },
]

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

/**
 * Replace the gateway, never the loopback shim.
 *
 * The plugin's chat client and its catalog reader call the real WorkBuddy
 * hosts; the adapter calls `http://127.0.0.1:<port>`. Intercepting only the
 * former is what makes the request path below end to end: the shim really
 * listens, validates the bearer and forwards, and only the byte after that
 * leaves the process is a fixture.
 */
function installGateway(chat?: () => Response): void {
  globalThis.fetch = (async (input: unknown, init?: { body?: unknown }) => {
    const url = String(input)
    if (url.startsWith('http://127.0.0.1:') || url.startsWith('http://localhost:')) {
      return await realFetch(input, init)
    }
    if (url.includes('/v3/config') || url.includes('/v2/enterprises/personal/models')) {
      return json({
        code: 0,
        data: { models: CATALOG, agents: [{ name: 'cli', models: CATALOG.map(model => model.id) }] },
      })
    }
    if (url.includes('/v2/chat/busy')) return json({ code: 0, data: {} })
    if (url.includes('/v2/chat/completions')) {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {}
      bodies.push(body)
      return chat === undefined ? sseText('ok') : chat()
    }
    return json({}, 404)
  }) as typeof fetch
}

/** One SSE answer carrying a text delta, a stop and the terminator. */
function sseText(text: string): Response {
  const frames = [
    `data: ${JSON.stringify({ id: 'c1', choices: [{ index: 0, delta: { content: text }, finish_reason: null }] })}\n\n`,
    `data: ${JSON.stringify({ id: 'c1', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`,
    'data: [DONE]\n\n',
  ]
  return new Response(frames.join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

/** One SSE answer carrying a native `tool_calls` delta. */
function sseToolCall(): Response {
  const frames = [
    `data: ${JSON.stringify({
      id: 'c1',
      choices: [{
        index: 0,
        delta: {
          tool_calls: [{
            index: 0,
            id: 'call-1',
            type: 'function',
            function: { name: 'echo', arguments: '' },
          }],
        },
        finish_reason: null,
      }],
    })}\n\n`,
    `data: ${JSON.stringify({
      id: 'c1',
      choices: [{
        index: 0,
        delta: { tool_calls: [{ index: 0, function: { arguments: '{"q":"hi"}' } }] },
        finish_reason: null,
      }],
    })}\n\n`,
    `data: ${JSON.stringify({ id: 'c1', choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] })}\n\n`,
    'data: [DONE]\n\n',
  ]
  return new Response(frames.join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

/** Mount the plugin against this fork's real LLM runtime and its settings seam. */
async function mount(config: Record<string, unknown>): Promise<Context> {
  liveConfig = config
  const ctx = new Context()
  context = ctx
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(MemorySettings)
  WorkBuddy.apply(ctx, config as WorkBuddy.Config)
  return ctx
}

/** Wait for the first real catalog refresh, not the constructor's static seed. */
async function liveCatalog(ctx: Context): Promise<void> {
  await expect.poll(
    async () => (await ctx.llm.listModels('workbuddy')).map(model => model.id).sort(),
    { timeout: 15_000, interval: 25 },
  ).toContain('kimi-k3')
}

describe('the provider core through this fork\'s LLM seam', () => {
  it('registers both routes and answers discovery with the upstream multipliers', async () => {
    const authFile = await cnAuthFile()
    installGateway()
    const ctx = await mount({ authFile })

    await expect.poll(() => ctx.llm.listProviders().map(provider => provider.id))
      .toEqual(expect.arrayContaining(['workbuddy', 'workbuddy-global']))
    expect(ctx.llm.listConfigurableProviders()).toEqual(expect.arrayContaining([
      expect.objectContaining({ provider: 'workbuddy', displayName: 'WorkBuddy' }),
      expect.objectContaining({ provider: 'workbuddy-global', displayName: 'WorkBuddy Global' }),
    ]))

    await liveCatalog(ctx)
    // Discovery is the seam a configuration surface interrogates. Its names are
    // the picker's names, so the upstream multiplier must survive it.
    const discovered = await ctx.llm.discoverModels('workbuddy', { provider: 'workbuddy' })
    expect(discovered).toEqual([
      { id: 'kimi-k3', name: 'Kimi-K3 · x0.69', contextWindow: 1_000_000, maxTokens: 32_000, inputModalities: ['text'] },
      { id: 'glm-5.3', name: 'GLM-5.3 · x0.11', contextWindow: 1_000_000, maxTokens: 48_000, inputModalities: ['text'] },
    ])
    const models = await ctx.llm.listModels('workbuddy')
    expect(models.map(model => [model.id, model.name])).toContainEqual(['kimi-k3', 'Kimi-K3 · x0.69'])

    // The other region stays REGISTERED without a local sign-in while listing
    // no models; its card is how the user signs it in.
    expect(ctx.llm.listProviders().map(provider => provider.id)).toContain('workbuddy-global')
    expect(await ctx.llm.listModels('workbuddy-global')).toEqual([])
  })

  it('serves a plugin-vault account when no desktop sign-in exists', async () => {
    const account = { uid: 'uid-vault', uin: '100000000001', nickname: 'Vault' }
    const id = workbuddyAccountId(account)
    const vaultDir = workbuddyVaultDir('cn')
    await mkdir(vaultDir, { recursive: true })
    await writeFile(join(vaultDir, `${id}.json`), JSON.stringify({
      version: 1,
      accountId: id,
      refreshedAtMs: Date.now(),
      auth: {
        accessToken: 'token-vault',
        refreshToken: 'refresh-vault',
        expiresAt: Math.floor((Date.now() + 86_400_000) / 1_000),
        domain: 'www.codebuddy.cn',
      },
      account,
    }), 'utf8')
    installGateway()
    const desktopFile = join(home, 'no-desktop-app.info')
    const ctx = await mount({ authFile: desktopFile })

    await liveCatalog(ctx)
    expect((await ctx.llm.listModels('workbuddy')).map(model => model.id).sort())
      .toEqual(['glm-5.3', 'kimi-k3'])
    // Reading the vault must not create or alter a desktop document.
    await expect(readFile(desktopFile, 'utf8')).rejects.toThrow()
  })

  it('streams a tool-call request through the shim to a fake upstream', async () => {
    const authFile = await cnAuthFile()
    const before = await readFile(authFile, 'utf8')
    installGateway(sseToolCall)
    const ctx = await mount({ authFile })
    await liveCatalog(ctx)

    const chunks: Record<string, unknown>[] = []
    for await (const chunk of ctx.llm.stream({
      provider: 'workbuddy',
      model: 'kimi-k3',
      messages: [{ role: 'user', content: [{ type: 'text', text: 'call echo' }] }],
      tools: [{
        name: 'echo',
        description: 'Echo the argument back',
        parameters: { type: 'object', properties: { q: { type: 'string' } }, required: ['q'] },
      }],
    }) as AsyncIterable<Record<string, unknown>>) chunks.push(chunk)

    expect(chunks.some(chunk => chunk['type'] === 'tool-call-delta' && chunk['name'] === 'echo')).toBe(true)
    expect(chunks).toContainEqual(expect.objectContaining({
      type: 'block-end',
      block: expect.objectContaining({ type: 'tool-call', name: 'echo', arguments: '{"q":"hi"}' }),
    }))
    // The declaration really reached the upstream, inside the body the shim
    // forwarded, rather than being dropped between the host and the wire.
    const sent = bodies.at(-1)
    expect(sent?.['model']).toBe('kimi-k3')
    expect(sent?.['tools']).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'function', function: expect.objectContaining({ name: 'echo' }) }),
    ]))
    // A read-only credential path: the desktop document is byte-identical.
    expect(await readFile(authFile, 'utf8')).toBe(before)
  })

  it('maps a fake upstream credit refusal into the host quota failure', async () => {
    const authFile = await cnAuthFile()
    installGateway(() => json({ code: 14018, msg: 'Credits exhausted.' }, 402))
    const ctx = await mount({ authFile })
    await liveCatalog(ctx)

    let last: Record<string, unknown> | undefined
    for await (const chunk of ctx.llm.stream({
      provider: 'workbuddy',
      model: 'kimi-k3',
      messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
    }) as AsyncIterable<Record<string, unknown>>) last = chunk

    expect(last).toMatchObject({ type: 'finish', reason: { kind: 'error' } })
    const failure = (last?.['reason'] as { failure?: { code?: string, message?: string } }).failure
    expect(failure?.code).toBe('QUOTA')
    expect(failure?.message).toContain('Credits exhausted.')
  })
})
