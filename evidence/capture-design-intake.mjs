// Exercise the real orchestration-session acceptance path: open the main Session, type `设计：<question>`, send it,
// then open the Superagent panel and capture the design Ticket the host opened.
// Usage: node evidence/capture-design-intake.mjs <port> <token> <outDir>
import playwright from '../node_modules/.pnpm/playwright@1.61.1/node_modules/playwright/index.js'
const { chromium } = playwright
const [port, token, out] = process.argv.slice(2)
if (!port || !token || !out) throw new Error('usage: node evidence/capture-design-intake.mjs <port> <token> <outDir>')
const QUESTION = '把缓存命中率提到 90%'
const TITLE = QUESTION
const browser = await chromium.launch({ headless: true })
async function settle(page, ms = 2000) { await page.waitForTimeout(ms) }
async function dismiss(page) {
  const add = page.getByRole('button', { name: /Add API Key|添加 API Key/ })
  if (await add.count()) { await add.click(); await page.waitForTimeout(700) }
  const later = page.getByRole('button', { name: /Configure later|稍后配置/ })
  if (await later.count()) { await later.click(); await page.waitForTimeout(1200) }
  for (let i = 0; i < 8; i += 1) {
    if (!(await page.locator('body').innerText()).includes('Skip ▸')) break
    await page.keyboard.press('Space')
    await page.waitForTimeout(900)
  }
  for (let i = 0; i < 8; i += 1) {
    const cont = page.getByRole('button', { name: /^(Continue|继续)$/ }).first()
    if (!await cont.count() || !await cont.isEnabled().catch(() => false)) break
    await cont.click()
    await page.waitForTimeout(600)
  }
  for (let i = 0; i < 3; i += 1) { await page.keyboard.press('Escape'); await page.waitForTimeout(500) }
  const close = page.locator('[role="dialog"] button[aria-label="Close"], [role="dialog"] button[aria-label="关闭"]')
  if (await close.count()) await close.first().click()
  await settle(page)
}
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
  await page.goto(`http://127.0.0.1:${port}/?token=${token}`, { waitUntil: 'domcontentloaded' })
  await settle(page, 4000)
  await dismiss(page)
  await page.getByText('Superagent', { exact: true }).first().click()
  await settle(page, 1500)
  await page.getByRole('button', { name: /Open main Session|打开主 Session/ }).first().click()
  await settle(page, 3000)
  const composer = page.locator('[data-composer-input]').last()
  await composer.waitFor({ timeout: 20_000 })
  await composer.click()
  await composer.fill(`设计：${QUESTION}`)
  await page.keyboard.press('Enter')
  await settle(page, 5000)
  await page.screenshot({ path: `${out}/e2e-design-intake-sent.png` })
  // Back to the panel: the design Ticket should exist with the question as its title.
  await page.getByText('Superagent', { exact: true }).first().click()
  await settle(page, 2000)
  await page.getByRole('tab', { name: /^(执行|Execution)$/ }).click()
  await settle(page, 1500)
  const open = page.getByText(/^(进行中|Open)$/).first()
  if (await open.count()) { await open.click(); await settle(page, 1500) }
  const row = page.getByText(TITLE, { exact: true }).first()
  await row.waitFor({ timeout: 30_000 })
  await row.scrollIntoViewIfNeeded()
  await settle(page, 600)
  await page.screenshot({ path: `${out}/e2e-design-intake-row.png` })
  await page.locator('.dt-ticket', { hasText: TITLE }).first().locator('button.dt-open').click()
  await settle(page, 2500)
  await page.screenshot({ path: `${out}/e2e-design-intake-ticket.png`, fullPage: true })
  console.log('captured the design Ticket opened from a real main-Session message')
} finally {
  await browser.close()
}
