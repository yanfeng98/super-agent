// Capture the landing composer model seat before and after applying the
// modelOverrides display name to a running isolated Web instance.
// Usage: node evidence/model-name-override-audit/capture.mjs
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const repo = process.env.DSH_REPO ?? '/home/luyanfeng/luyanfeng/super-agent'
const playwrightModule = await import(pathToFileURL(join(repo, 'node_modules/.pnpm/playwright@1.61.1/node_modules/playwright/index.js')).href)
const playwright = playwrightModule.default ?? playwrightModule
const root = process.argv[2] && process.argv[2] !== '-' ? process.argv[2] : await mkdtemp(join(tmpdir(), 'dsh-model-name-audit-'))
const home = join(root, 'home')
const profile = join(home, 'profiles', 'web')
await mkdir(profile, { recursive: true })
await writeFile(join(profile, 'package.json'), JSON.stringify({
  name: 'dsh-profile-web', private: true, dependencies: {},
  dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } },
}, null, 2) + '\n')
await writeFile(join(profile, 'pnpm-workspace.yaml'), 'packages: []\n')
await writeFile(join(profile, 'cordis.yml'), '[]\n')
const patchPath = join(profile, 'cordis.patch.yml')
const common = `- id: ui-theme
  name: '@deepseek-ai/dsh-client-ui-theme'
  config:
    preference: light
- id: agent-default-model
  name: '@deepseek-ai/dsh-agent-default-model'
  config:
    provider: opencode-go
    model: deepseek-v4.1-flash
`
const baseline = `- id: llm-pi-ai
  name: '@deepseek-ai/dsh-llm-pi-ai'
  config:
    providers:
      opencode-go:
        apiKeyEnv: OPENCODE_GO_API_KEY
${common}`
const patched = `- id: llm-pi-ai
  name: '@deepseek-ai/dsh-llm-pi-ai'
  config:
    providers:
      opencode-go:
        apiKeyEnv: OPENCODE_GO_API_KEY
        modelOverrides:
          deepseek-v4.1-flash:
            name: DeepSeek V4.1 Flash 1214
${common}`
await writeFile(patchPath, baseline)

const child = spawn(process.execPath, ['--import', 'tsx/esm', 'apps/cli/src/bin.ts', 'web', '--host', '127.0.0.1', '--port', '0', '--no-open'], {
  cwd: repo,
  env: {
    ...process.env,
    DSH_HOME: home,
    DSH_AGENTS_HOME: join(root, '.agents'),
    DSH_TELEMETRY_DISABLED: '1',
    OPENCODE_GO_API_KEY: 'test-key',
    NODE_NO_WARNINGS: '1',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
})
let stdout = ''
let stderr = ''
child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk })
child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk })
const url = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`Web startup timed out\n${stdout}\n${stderr}`)), 30000)
  const poll = setInterval(() => {
    const match = stdout.match(/dsh web: (http:\/\/127\.0\.0\.1:\d+\/\?token=\S+)/)
    if (match) { clearInterval(poll); clearTimeout(timer); resolve(match[1]) }
  }, 200)
})
const browser = await playwright.chromium.launch({ headless: true })
let ok = false
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(3500)
  for (let i = 0; i < 10; i += 1) {
    if (!(await page.locator('body').innerText()).includes('Skip ▸')) break
    await page.keyboard.press('Space')
    await page.waitForTimeout(450)
  }
  for (let i = 0; i < 5; i += 1) {
    const cont = page.getByRole('button', { name: /^(Continue|继续)$/ }).first()
    if (!await cont.count() || !await cont.isEnabled().catch(() => false)) break
    await cont.click()
    await page.waitForTimeout(400)
  }
  for (let i = 0; i < 3; i += 1) { await page.keyboard.press('Escape'); await page.waitForTimeout(200) }
  const close = page.locator('[role="dialog"] button[aria-label="Close"], [role="dialog"] button[aria-label="关闭"]')
  if (await close.count()) await close.first().click()
  await page.waitForTimeout(700)
  const labelOf = async () => {
    const text = await page.locator('body').innerText()
    const line = text.split('\n').find(candidate => /DeepSeek V4\.1 Flash/.test(candidate))
    if (!line) throw new Error('model label not found')
    return line.trim()
  }
  const before = await labelOf()
  await page.screenshot({ path: join(import.meta.dirname, 'before-home.png') })
  await writeFile(patchPath, patched)
  await page.waitForTimeout(6000)
  const after = await labelOf()
  await page.screenshot({ path: join(import.meta.dirname, 'after-home.png') })
  console.log(JSON.stringify({ before, after, stderr: stderr.trim() }, null, 2))
  ok = before === 'DeepSeek V4.1 Flash 1017' && after === 'DeepSeek V4.1 Flash 1214' && stderr.trim() === ''
} finally {
  await browser.close()
  child.kill('SIGTERM')
  await new Promise(resolve => setTimeout(resolve, 2000))
  child.kill('SIGKILL')
}
if (!ok) process.exitCode = 1
