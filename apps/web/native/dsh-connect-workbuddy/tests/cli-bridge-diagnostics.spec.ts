/**
 * The optional CodeBuddy CLI route and the diagnostic CLI through THIS fork's
 * host services.
 *
 * The vendored suite proves each half against doubles: `runAsk`/`runAgent`
 * against a mocked child process, the command against a hand-built command
 * registry, and `doctor`/`status` against a temporary home with a fake gateway.
 * What none of those can prove is the wiring the handoff's
 * `cli-bridge-diagnostics` acceptance names:
 *
 * - with the plugin's own defaults, NEITHER entrance is registered on the
 *   host's real tool and command registries;
 * - enabling the route registers both, and a turn really spawns the configured
 *   CLI with the token the plugin's own vault account supplies;
 * - the result reaches the caller (the tool's canonical value) and the session
 *   (the command's injected message) with the credential redacted;
 * - a missing or unauthenticated CLI is an actionable result, not a crash;
 * - `doctor`, `status` and `logout` report sign-in, region, catalog and account
 *   state without a GUI and without printing token material.
 *
 * This file boots a real Loader profile with `@deepseek-ai/dsh-tools` and
 * `@deepseek-ai/dsh-commands`, replaces only the WorkBuddy gateway on `fetch`,
 * and runs the plugin's own `run()` entry for the diagnostic commands. No
 * network request is made, no real account is used, and the fake CLI is a
 * temporary script that speaks the same NDJSON protocol the runner reads.
 */
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import Settings from '@deepseek-ai/dsh-settings'
import ConfigEditor from '@deepseek-ai/dsh-config-editor'
import ToolsService, { validateJsonSchemaValue } from '@deepseek-ai/dsh-tools'
import { NativeToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'
import CommandRuntime from '@deepseek-ai/dsh-commands'
import { boot, initProfile, readProfilePatches, type ProfileContext } from '@deepseek-ai/dsh-app-boot'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as WorkBuddy from '../src/index.ts'
import { run } from '../src/bin.ts'
import {
  legacyWorkbuddyOwnAuthPath,
  WORKBUDDY_AUTH_FILE_ENV,
  workbuddyAccountId,
  workbuddyOwnAuthPath,
  workbuddyVaultDir,
} from '../src/auth.ts'

/** The Loader entry id this test bundle uses; it is also the settings namespace. */
const ENTRY_ID = 'workbuddy'

/** The credential fixture the desktop document carries. */
const ACCESS_TOKEN = 'fixture-cli-access-token-0001'
const REFRESH_TOKEN = 'fixture-cli-refresh-token-0001'
const ACCOUNT_ID = 'uid-cli'
const ACCOUNT_UIN = '100000000001'
/** The plugin's stable id for that sign-in: a hash of the billing identity, never the raw uid. */
const STABLE_ACCOUNT_ID = workbuddyAccountId({ uid: ACCOUNT_ID, uin: ACCOUNT_UIN, nickname: 'Alpha' })

/** The catalog the plugin's `/v3/config` reads; its fallback counts are reported too. */
const CATALOG = [
  { id: 'kimi-k3', name: 'Kimi-K3', maxInputTokens: 1_000_000, maxOutputTokens: 32_000, credits: 'x0.69 credits' },
  { id: 'glm-5.3', name: 'GLM-5.3', maxInputTokens: 1_000_000, maxOutputTokens: 48_000, credits: 'x0.11 credits' },
]

let home: string | undefined
let previousHome: string | undefined
let previousAuthFile: string | undefined
let previousTokenEnv: string | undefined
let realFetch: typeof fetch | undefined
const open: Context[] = []

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'wb-cli-diagnostics-'))
  previousHome = process.env['DSH_HOME']
  previousAuthFile = process.env[WORKBUDDY_AUTH_FILE_ENV]
  previousTokenEnv = process.env['CODEBUDDY_AUTH_TOKEN']
  process.env['DSH_HOME'] = home
  // Each case owns its account state: a booted profile mirrors a desktop sign-in
  // into the vault, and a later case must not silently inherit it.
  delete process.env[WORKBUDDY_AUTH_FILE_ENV]
  delete process.env['CODEBUDDY_AUTH_TOKEN']
  installGateway()
})

afterEach(async () => {
  for (const ctx of open.splice(0)) await ctx.fiber.dispose()
  if (realFetch !== undefined) globalThis.fetch = realFetch
  realFetch = undefined
  if (home !== undefined) await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  if (previousHome === undefined) delete process.env['DSH_HOME']
  else process.env['DSH_HOME'] = previousHome
  if (previousAuthFile === undefined) delete process.env[WORKBUDDY_AUTH_FILE_ENV]
  else process.env[WORKBUDDY_AUTH_FILE_ENV] = previousAuthFile
  if (previousTokenEnv === undefined) delete process.env['CODEBUDDY_AUTH_TOKEN']
  else process.env['CODEBUDDY_AUTH_TOKEN'] = previousTokenEnv
})

/** A JSON response the way the gateway writes one. */
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

/** One `code: 0` envelope. */
function envelope(data: unknown): Response {
  return json({ code: 0, msg: 'OK', data })
}

/**
 * Replace only the WorkBuddy gateway.
 *
 * A booted profile discovers its catalog and credit balance at startup; leaving
 * those calls on the real fetch would make the suite depend on WorkBuddy being
 * reachable, which is exactly what this handoff forbids.
 */
function installGateway(): void {
  realFetch = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    if (url.startsWith('http://127.0.0.1:') || url.startsWith('http://localhost:')) {
      return await realFetch!(input, init)
    }
    if (url.includes('/v3/config') || url.includes('/v2/enterprises/personal/models')) {
      return envelope({ models: CATALOG, agents: [{ name: 'cli', models: CATALOG.map(model => model.id) }] })
    }
    if (url.includes('/v2/chat/busy')) return envelope({})
    if (url.includes('/v2/billing/meter/get-user-resource')) {
      return envelope({
        Response: {
          Data: {
            Accounts: [{
              PackageName: 'Gift',
              CapacityType: 1,
              CapacityRemain: 42,
              CapacitySize: 42,
              ExpiredTime: new Date(Date.now() + 30 * 86_400_000).toISOString(),
            }],
          },
        },
      })
    }
    return envelope({})
  }) as typeof fetch
}

/** One CN desktop sign-in document, as the application writes it. */
async function writeDesktopAuth(): Promise<string> {
  if (home === undefined) throw new Error('test home missing')
  const dir = join(home, 'auth')
  await mkdir(dir, { recursive: true })
  const file = join(dir, 'workbuddy-desktop.info')
  await writeFile(file, JSON.stringify({
    account: { uid: ACCOUNT_ID, uin: ACCOUNT_UIN, nickname: 'Alpha', enterpriseId: '' },
    auth: {
      accessToken: ACCESS_TOKEN,
      refreshToken: REFRESH_TOKEN,
      tokenType: 'Bearer',
      domain: 'www.codebuddy.cn',
      expiresAt: Date.now() + 86_400_000,
      refreshExpiresAt: Date.now() + 7 * 86_400_000,
    },
  }), 'utf8')
  return file
}

/**
 * A temporary Node script that speaks the runner's NDJSON protocol.
 *
 * It records the environment token, argv and cwd before answering, so a test
 * can assert the CLI really ran under the plugin's account context instead of
 * trusting the plugin's own report. The reply can echo the token, which is how
 * the redaction path is exercised end to end.
 */
async function writeFakeCli(reply: string, failure?: string): Promise<string> {
  if (home === undefined) throw new Error('test home missing')
  const path = join(home, 'fake-codebuddy.mjs')
  const script = `import { writeFileSync } from 'node:fs'
let input = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', chunk => { input += chunk })
writeFileSync(process.env.CLI_CALL_RECORD, JSON.stringify({
  token: process.env.CODEBUDDY_AUTH_TOKEN,
  entry: process.argv[1],
  argv: process.argv.slice(2),
  cwd: process.cwd(),
}))
const failure = ${JSON.stringify(failure ?? null)}
const reply = ${JSON.stringify(reply)} + (process.env.CLI_ECHO_TOKEN === '1' ? ' token=' + process.env.CODEBUDDY_AUTH_TOKEN : '')
if (failure === null) process.stdout.write(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: reply }] } }) + '\\n')
process.stdout.write(JSON.stringify({
  type: 'result',
  session_id: 'cli-session-7',
  is_error: failure !== null,
  ...(failure === null ? {} : { errors: [failure] }),
  num_turns: failure === null ? 3 : 1,
  usage: { input_tokens: 120, output_tokens: 34, cache_read_input_tokens: 100 },
}) + '\\n')
process.stdin.on('end', () => process.exit(0))
setTimeout(() => process.exit(0), 5_000)
`
  await writeFile(path, script, 'utf8')
  return path
}

/** The path the fake CLI writes its call record to. */
function callRecordPath(): string {
  if (home === undefined) throw new Error('test home missing')
  return join(home, 'call-record.json')
}

/** Read the fake CLI's record of the turn it served. */
async function readCallRecord(): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(callRecordPath(), 'utf8')) as Record<string, unknown>
}

/** One session-shaped agent, which is all the tool and command entrances read. */
function fakeAgent(cwd: string): {
  agent: Record<string, unknown>
  steered: unknown[]
} {
  const steered: unknown[] = []
  return {
    agent: {
      id: 'session-codebuddy',
      status: 'idle',
      session: { header: { cwd } },
      inject: () => {},
      steer: (message: unknown) => { steered.push(message) },
    },
    steered,
  }
}

/**
 * Boot one real Loader profile with the host tool and command registries and
 * the plugin under the entry id the Web bundle uses.
 *
 * `systemPrompt` is a no-op recorder: `dsh-tools` registers its prompt sections
 * through it, and the prompt compiler is not what this file asserts.
 */
async function bootProfile(options: {
  authFile: string
  cliBridge?: Record<string, unknown>
}): Promise<Context> {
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
    { id: 'tools', name: 'cordis:tools' },
    { id: 'commands', name: 'cordis:commands' },
    {
      id: ENTRY_ID,
      name: 'cordis:workbuddy',
      config: {
        authFile: options.authFile,
        regions: { cn: { enabled: true } },
        ...options.cliBridge === undefined ? {} : { cliBridge: options.cliBridge },
      },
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
  const ctx = await boot('test', join(dir, 'cordis.yml'), readProfilePatches('test', profile), (context) => {
    context.provide('profileContext', profile)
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
      commands: CommandRuntime,
      workbuddy: WorkBuddy,
    })
  })
  open.push(ctx)
  return ctx
}

/** Wait until the plugin's provider half has bound, so its apply path has run. */
async function waitForProviders(ctx: Context): Promise<void> {
  await expect.poll(() => ctx.get('llm')!.listProviders().map(provider => provider.id), { timeout: 10_000 })
    .toEqual(expect.arrayContaining(['workbuddy', 'workbuddy-global']))
}

/** The tool registry with the native root the host's `get()` resolves through. */
function nativeTools(ctx: Context): ToolsService {
  const tools = ctx.get('tools')!
  tools.setRoot(new NativeToolRegistry())
  return tools
}

/** The command definition the host registry resolves for one agent. */
function codebuddyCommand(ctx: Context, agent: Record<string, unknown>): Record<string, unknown> | undefined {
  const commands = ctx.get('commands')!
  return commands.find(agent as never, 'codebuddy') as Record<string, unknown> | undefined
}

/** Capture what one `run()` call writes, without letting it reach the test log. */
async function runCaptured(argv: readonly string[]): Promise<{ code: number, stdout: string, stderr: string }> {
  const stdout: string[] = []
  const stderr: string[] = []
  const originalOut = process.stdout.write.bind(process.stdout)
  const originalErr = process.stderr.write.bind(process.stderr)
  process.stdout.write = ((chunk: unknown) => {
    stdout.push(String(chunk))
    return true
  }) as typeof process.stdout.write
  process.stderr.write = ((chunk: unknown) => {
    stderr.push(String(chunk))
    return true
  }) as typeof process.stderr.write
  try {
    return { code: await run([...argv]), stdout: stdout.join(''), stderr: stderr.join('') }
  } finally {
    process.stdout.write = originalOut
    process.stderr.write = originalErr
  }
}

/** A valid absolute directory the tool and command may run in. */
async function workspace(): Promise<string> {
  if (home === undefined) throw new Error('test home missing')
  const dir = join(home, 'workspace')
  await mkdir(dir, { recursive: true })
  return realpath(dir)
}

describe('the CodeBuddy CLI route is opt-in on this fork\'s tool and command registries', () => {
  it('registers neither entrance under the plugin defaults', async () => {
    const authFile = await writeDesktopAuth()
    const ctx = await bootProfile({ authFile })
    await waitForProviders(ctx)
    const tools = nativeTools(ctx)

    expect(tools.get('codebuddy_ask')).toBeUndefined()
    expect(codebuddyCommand(ctx, fakeAgent(await workspace()).agent)).toBeUndefined()
    // The plugin's own defaults are the gate: no settings write, no route.
    expect(tools.getAll().map(tool => tool.name)).not.toContain('codebuddy_ask')
  })

  it('mounts both entrances when enabled and runs the configured CLI with the vault token', async () => {
    const authFile = await writeDesktopAuth()
    const cli = await writeFakeCli('BRIDGE-OK')
    process.env['CLI_CALL_RECORD'] = callRecordPath()
    process.env['CLI_ECHO_TOKEN'] = '1'
    const ctx = await bootProfile({
      authFile,
      cliBridge: { enabled: true, binary: cli, maxTurnsPerHour: 0, maxTurnsPerSessionHour: 0 },
    })
    await waitForProviders(ctx)
    const tools = nativeTools(ctx)
    await expect.poll(() => tools.get('codebuddy_ask')?.name, { timeout: 10_000 }).toBe('codebuddy_ask')

    const dir = await workspace()
    const { agent } = fakeAgent(dir)
    const tool = tools.get('codebuddy_ask')!
    const value = await tool.execute(
      { message: 'review the working tree' },
      { signal: new AbortController().signal, agent } as never,
    ) as Record<string, unknown>

    // The turn succeeded through the plugin's account context: the CLI read the
    // fixture token from its environment and ran in the session's workspace.
    expect(value['ok']).toBe(true)
    expect(value['reply']).toContain('BRIDGE-OK')
    expect(value['reply']).not.toContain(ACCESS_TOKEN)
    expect(value['reply']).toContain('token=[redacted]')
    expect(value['session_id']).toBe('cli-session-7')
    expect(value['num_turns']).toBe(3)
    expect(value['tokens_in']).toBe(120)
    expect(value['tokens_out']).toBe(34)
    expect(value['cache_read_tokens']).toBe(100)
    expect(value['credential_region']).toBe('cn')
    expect(value['working_dir']).toBe(dir)

    const record = await readCallRecord()
    expect(record['token']).toBe(ACCESS_TOKEN)
    expect(record['cwd']).toBe(dir)
    const argv = record['argv'] as string[]
    expect(record['entry']).toBe(await realpath(cli))
    expect(argv).toEqual(expect.arrayContaining(['-p', '--permission-mode', 'dontAsk', '--input-format', 'stream-json']))

    // The canonical value is inside the schema the host was handed, and its
    // render reaches the model without credential material.
    expect(validateJsonSchemaValue(tool.output.schema, value)).toEqual([])
    const blocks = tool.output.render({}, value as never)
    const text = blocks.map(block => block.type === 'text' ? block.text : '').join('\n')
    expect(text).toContain('BRIDGE-OK')
    expect(text).not.toContain(ACCESS_TOKEN)
  })

  it('hands a successful /codebuddy turn back to the session', async () => {
    const authFile = await writeDesktopAuth()
    const cli = await writeFakeCli('BRIDGE-COMMAND-OK')
    process.env['CLI_CALL_RECORD'] = callRecordPath()
    process.env['CLI_ECHO_TOKEN'] = '1'
    const ctx = await bootProfile({
      authFile,
      cliBridge: { enabled: true, binary: cli, maxTurnsPerHour: 0, maxTurnsPerSessionHour: 0 },
    })
    await waitForProviders(ctx)
    const dir = await workspace()
    const { agent, steered } = fakeAgent(dir)
    await expect.poll(() => codebuddyCommand(ctx, agent)?.name, { timeout: 10_000 }).toBe('codebuddy')

    const definition = codebuddyCommand(ctx, agent)!
    const handler = definition['handler'] as (invocation: unknown) => Promise<Record<string, unknown>>
    const result = await handler({
      commandId: 'cmd-test',
      agent,
      rawInput: '',
      attachments: [],
      signal: new AbortController().signal,
    })

    expect(result['kind']).toBe('success')
    expect(result['text']).toContain('BRIDGE-COMMAND-OK')
    expect(result['text']).not.toContain(ACCESS_TOKEN)
    // The command's default `injectResult` hands the outcome to the session's
    // model: an idle agent is woken with one attributed message.
    expect(steered).toHaveLength(1)
    const message = steered[0] as { content?: Array<{ text?: string }> }
    const injected = (message.content ?? []).map(block => block.text ?? '').join('\n')
    expect(injected).toContain('BRIDGE-COMMAND-OK')
    expect(injected).toContain('由 /codebuddy 自动回注')
    expect(injected).not.toContain(ACCESS_TOKEN)
  })

  it('reports a CLI that refuses the account token as a failed turn, not a crash', async () => {
    const authFile = await writeDesktopAuth()
    const cli = await writeFakeCli('unused', '401 Unauthorized: the access token was refused')
    process.env['CLI_CALL_RECORD'] = callRecordPath()
    const ctx = await bootProfile({
      authFile,
      cliBridge: { enabled: true, binary: cli, maxTurnsPerHour: 0, maxTurnsPerSessionHour: 0 },
    })
    await waitForProviders(ctx)
    const tools = nativeTools(ctx)
    await expect.poll(() => tools.get('codebuddy_ask')?.name, { timeout: 10_000 }).toBe('codebuddy_ask')
    const dir = await workspace()
    const { agent } = fakeAgent(dir)
    const tool = tools.get('codebuddy_ask')!

    const value = await tool.execute(
      { message: 'review the working tree' },
      { signal: new AbortController().signal, agent } as never,
    ) as Record<string, unknown>
    expect(value['ok']).toBe(false)
    expect(value['error']).toContain('401 Unauthorized')
    // The CLI really ran; the refusal is the CLI's answer, not a setup failure.
    expect((await readCallRecord())['token']).toBe(ACCESS_TOKEN)

    const definition = codebuddyCommand(ctx, agent)!
    const handler = definition['handler'] as (invocation: unknown) => Promise<Record<string, unknown>>
    const result = await handler({
      commandId: 'cmd-refused',
      agent,
      rawInput: 'review',
      attachments: [],
      signal: new AbortController().signal,
    })
    expect(result['kind']).toBe('error')
    expect(result['text']).toContain('401 Unauthorized')
  })

  it('reports a missing CLI as an actionable result instead of crashing', async () => {
    const authFile = await writeDesktopAuth()
    const missing = join(home!, 'not-installed', 'bin', 'codebuddy')
    const ctx = await bootProfile({
      authFile,
      cliBridge: { enabled: true, binary: missing },
    })
    await waitForProviders(ctx)
    const tools = nativeTools(ctx)
    await expect.poll(() => tools.get('codebuddy_ask')?.name, { timeout: 10_000 }).toBe('codebuddy_ask')
    const dir = await workspace()
    const { agent } = fakeAgent(dir)
    const tool = tools.get('codebuddy_ask')!

    const value = await tool.execute(
      { message: 'review the working tree' },
      { signal: new AbortController().signal, agent } as never,
    ) as Record<string, unknown>
    expect(value['ok']).toBe(false)
    expect(value['error']).toContain('cliBridge.binary')
    expect(value['error']).toContain(missing)

    const definition = codebuddyCommand(ctx, agent)!
    const handler = definition['handler'] as (invocation: unknown) => Promise<Record<string, unknown>>
    const result = await handler({
      commandId: 'cmd-missing',
      agent,
      rawInput: '',
      attachments: [],
      signal: new AbortController().signal,
    })
    expect(result['kind']).toBe('error')
    expect(result['text']).toContain('cliBridge.binary')
  })

  it('reports an unauthenticated CLI as an actionable diagnostic', async () => {
    const cli = await writeFakeCli('SHOULD-NOT-RUN')
    process.env['CLI_CALL_RECORD'] = callRecordPath()
    const ctx = await bootProfile({
      authFile: join(home!, 'no-desktop-sign-in'),
      cliBridge: { enabled: true, binary: cli },
    })
    await waitForProviders(ctx)
    const tools = nativeTools(ctx)
    await expect.poll(() => tools.get('codebuddy_ask')?.name, { timeout: 10_000 }).toBe('codebuddy_ask')
    const dir = await workspace()
    const { agent } = fakeAgent(dir)
    const tool = tools.get('codebuddy_ask')!

    const value = await tool.execute(
      { message: 'review the working tree' },
      { signal: new AbortController().signal, agent } as never,
    ) as Record<string, unknown>
    expect(value['ok']).toBe(false)
    expect(value['error']).toContain('没有可用的 WorkBuddy 登录凭据')
    expect(value['error']).toContain('先在 WorkBuddy / CodeBuddy 里登录')
    // No credential means no process: the CLI never started.
    expect(existsSync(callRecordPath())).toBe(false)

    const definition = codebuddyCommand(ctx, agent)!
    const handler = definition['handler'] as (invocation: unknown) => Promise<Record<string, unknown>>
    const result = await handler({
      commandId: 'cmd-signed-out',
      agent,
      rawInput: '',
      attachments: [],
      signal: new AbortController().signal,
    })
    expect(result['kind']).toBe('error')
    expect(result['text']).toContain('先在 WorkBuddy / CodeBuddy 里登录')
  })
})

describe('the diagnostic commands run without the GUI and report state without credentials', () => {
  it('doctor --json reports sign-in, region, catalog and account state without token material', async () => {
    const authFile = await writeDesktopAuth()
    process.env[WORKBUDDY_AUTH_FILE_ENV] = authFile

    const { code, stdout, stderr } = await runCaptured(['doctor', '--json'])
    expect(stderr).toBe('')
    expect(code).toBe(0)
    const document = JSON.parse(stdout.trim().split('\n').filter(line => line.startsWith('{'))[0]!) as Record<string, unknown>

    // Sign-in and the region split: the CN document is discovered, the global
    // region reports the same scan filtered by domain (none here).
    expect((document['desktopAuthFile'] as Record<string, unknown>)['present']).toBe(true)
    const regions = document['regions'] as Record<string, Array<Record<string, unknown>>>
    expect(regions['cn']?.map(account => account['id'])).toEqual([STABLE_ACCOUNT_ID])
    expect(regions['cn']?.[0]?.['accountName']).toBe('Alpha')
    expect(regions['cn']?.[0]?.['domain']).toBe('www.codebuddy.cn')
    expect(regions['cn']?.[0]?.['tokenExpiresAt']).toMatch(/^\d{4}-\d{2}-\d{2}T/u)
    // Catalog state: both regions still carry their built-in fallback rosters.
    const fallback = document['fallbackModels'] as Record<string, number>
    expect(fallback['cn']).toBeGreaterThan(0)
    expect(fallback['global']).toBeGreaterThan(0)
    // No token material anywhere in the report or its hints.
    expect(stdout).not.toContain(ACCESS_TOKEN)
    expect(stdout).not.toContain(REFRESH_TOKEN)
    expect(stdout).not.toContain('"accessToken":')
    expect(stdout).not.toContain('"refreshToken":')
  })

  it('status --json reports each region\'s sign-in and credit without token material', async () => {
    const authFile = await writeDesktopAuth()
    process.env[WORKBUDDY_AUTH_FILE_ENV] = authFile

    const { code, stdout, stderr } = await runCaptured(['status', '--json'])
    expect(stderr).toBe('')
    expect(code).toBe(0)
    const document = JSON.parse(stdout.trim().split('\n').filter(line => line.startsWith('{'))[0]!) as Record<string, unknown>

    expect(document['status']).toBe('signed-in')
    const regions = document['regions'] as Record<string, Record<string, unknown>>
    expect(regions['cn']?.['status']).toBe('signed-in')
    expect(regions['cn']?.['accountCount']).toBe(1)
    expect(regions['cn']?.['accountId']).toBe(STABLE_ACCOUNT_ID)
    expect(regions['cn']?.['accountName']).toBe('Alpha')
    expect(regions['cn']?.['credits']).toBe(42)
    expect(regions['global']?.['status']).toBe('signed-out')
    expect(stdout).not.toContain(ACCESS_TOKEN)
    expect(stdout).not.toContain(REFRESH_TOKEN)
    expect(stdout).not.toContain('"accessToken":')
    expect(stdout).not.toContain('"refreshToken":')
  })

  it('doctor\'s human output names the account and the regions without printing tokens', async () => {
    const authFile = await writeDesktopAuth()
    process.env[WORKBUDDY_AUTH_FILE_ENV] = authFile

    const { code, stdout, stderr } = await runCaptured(['doctor'])
    expect(stderr).toBe('')
    expect(code).toBe(0)
    expect(stdout).toContain('CN (domestic) accounts: 1')
    expect(stdout).toContain(STABLE_ACCOUNT_ID)
    expect(stdout).toContain('Global accounts: 0')
    expect(stdout).toContain('Static fallback models: CN')
    expect(stdout).not.toContain(ACCESS_TOKEN)
    expect(stdout).not.toContain(REFRESH_TOKEN)
  })

  it('logout removes the plugin-owned copies and the vault, leaving the desktop sign-in untouched', async () => {
    if (home === undefined) throw new Error('test home missing')
    const authFile = await writeDesktopAuth()
    process.env[WORKBUDDY_AUTH_FILE_ENV] = authFile
    const desktopBefore = await readFile(authFile)
    // The plugin's own pre-vault copy and one vault entry stand in for what a
    // signed-in install leaves behind. `logout` must remove both and nothing else.
    const ownCopy = workbuddyOwnAuthPath('cn')
    await writeFile(ownCopy, '{"plugin":"copy"}', 'utf8')
    const vaultDir = workbuddyVaultDir('cn')
    await mkdir(vaultDir, { recursive: true })
    await writeFile(join(vaultDir, 'vault-entry.json'), '{"version":1}', 'utf8')
    expect(existsSync(legacyWorkbuddyOwnAuthPath())).toBe(false)

    const { code, stdout, stderr } = await runCaptured(['logout'])
    expect(stderr).toBe('')
    expect(code).toBe(0)
    expect(existsSync(ownCopy)).toBe(false)
    expect(existsSync(vaultDir)).toBe(false)
    expect(await readFile(authFile)).toEqual(desktopBefore)
    // The message says what was removed and what was left alone.
    expect(stdout).toContain('desktop app')
    expect(stdout).toContain('untouched')
    expect(stdout).not.toContain(ACCESS_TOKEN)
  })
})
