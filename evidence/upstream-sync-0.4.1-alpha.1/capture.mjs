// Capture the same shipped Web pages from two checkouts for the upstream sync comparison.
// Usage: node evidence/upstream-sync-0.4.1-alpha.1/capture.mjs <repo> <out-dir> <label>
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const [repoArg, outDir, label] = process.argv.slice(2)
if (!repoArg || !outDir || !label) throw new Error('usage: capture.mjs <repo> <out-dir> <label>')
const repo = repoArg
const playwrightModule = await import(pathToFileURL(join(repo, 'node_modules/.pnpm/playwright@1.61.1/node_modules/playwright/index.js')).href)
const playwright = playwrightModule.default ?? playwrightModule

const root = await mkdtemp(join(tmpdir(), `dsh-sync-${label}-`))
const home = join(root, 'home')
const profile = join(home, 'profiles', 'web')
await mkdir(profile, { recursive: true })
await writeFile(join(profile, 'package.json'), JSON.stringify({
  name: 'dsh-profile-web', private: true, dependencies: {},
  dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } },
}, null, 2) + '\n')
await writeFile(join(profile, 'pnpm-workspace.yaml'), 'packages: []\n')
await writeFile(join(profile, 'cordis.yml'), '[]\n')
await writeFile(join(profile, 'cordis.patch.yml'), `- id: ui-theme
  name: '@deepseek-ai/dsh-client-ui-theme'
  config:
    preference: light
`)

const child = spawn(process.execPath, ['--import', 'tsx/esm', 'apps/cli/src/bin.ts', 'web', '--host', '127.0.0.1', '--port', '0', '--no-open'], {
  cwd: repo,
  env: {
    ...process.env,
    DSH_HOME: home,
    DSH_AGENTS_HOME: join(root, '.agents'),
    DSH_TELEMETRY_DISABLED: '1',
    NODE_NO_WARNINGS: '1',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
})
let stdout = ''
let stderr = ''
child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk })
child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk })
const url = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`Web startup timed out\n${stdout}\n${stderr}`)), 90000)
  const poll = setInterval(() => {
    const match = stdout.match(/dsh web: (http:\/\/127\.0\.0\.1:\d+\/\?token=\S+)/)
    if (match) { clearInterval(poll); clearTimeout(timer); resolve(match[1]) }
  }, 200)
})
const browser = await playwright.chromium.launch({ headless: true })
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
let ok = false
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, colorScheme: 'light', locale: 'en-US',
  })
  const page = await context.newPage()
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await wait(4000)
  const later = page.getByRole('button', { name: /Configure later|稍后配置/ })
  if (await later.count()) { await later.click(); await wait(1000) }
  for (let i = 0; i < 10; i += 1) {
    if (!(await page.locator('body').innerText()).includes('Skip ▸')) break
    await page.keyboard.press('Space')
    await wait(500)
  }
  for (let i = 0; i < 8; i += 1) {
    const cont = page.getByRole('button', { name: /^(Continue|继续)$/ }).first()
    if (!await cont.count() || !await cont.isEnabled().catch(() => false)) break
    await cont.click()
    await wait(500)
  }
  for (let i = 0; i < 4; i += 1) {
    await page.keyboard.press('Escape')
    await wait(250)
  }
  const close = page.locator('[role="dialog"] button[aria-label="Close"], [role="dialog"] button[aria-label="关闭"]')
  if (await close.count()) await close.first().click()
  await wait(1500)
  await page.screenshot({ path: join(outDir, `${label}-home.png`) })

  const versionLocator = page.locator('[data-copy-version]').filter({ hasText: /\d+\.\d+\.\d+/ }).first()
  if (await versionLocator.count()) {
    await versionLocator.screenshot({ path: join(outDir, `${label}-version-marker.png`) })
  }
  const versionText = await page.locator('[data-copy-version]').allInnerTexts()

  // The Settings trigger sits in the sidebar footer's Account menu.
  const accountMenu = page.getByRole('button', { name: 'Account menu' }).first()
  if (await accountMenu.count()) { await accountMenu.click(); await wait(600) }
  const settingsButton = page.getByRole('button', { name: /^(Settings|设置)$/ }).first()
  if (await settingsButton.count()) { await settingsButton.click(); await wait(500) }
  else {
    const settingsItem = page.getByRole('menuitem', { name: /^(Settings|设置)$/ }).first()
    if (await settingsItem.count()) { await settingsItem.click(); await wait(500) }
  }
  await page.getByRole('dialog').first().waitFor({ timeout: 15000 })
  await wait(1200)
  await page.screenshot({ path: join(outDir, `${label}-settings.png`) })
  await page.keyboard.press('Escape')
  await wait(600)

  const pluginsButton = page.getByRole('button', { name: /^(Plugins|插件)$/ }).first()
  await pluginsButton.click()
  await page.locator('[data-plugin-panel]').waitFor({ timeout: 20000 })
  await page.getByText('Game Studio', { exact: true }).first().waitFor({ timeout: 30000 })
  await wait(1500)
  await page.screenshot({ path: join(outDir, `${label}-plugins.png`) })

  console.log(JSON.stringify({ label, versionText: versionText.map(text => text.trim()), stderr: stderr.trim() }, null, 2))
  ok = true
} finally {
  await browser.close()
  child.kill('SIGTERM')
  await wait(1500)
  child.kill('SIGKILL')
}
if (!ok) process.exitCode = 1
