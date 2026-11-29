// Capture the design Ticket's panel mark and abandon state from a running local DSH Web instance.
// Usage: node evidence/capture-design-ticket.mjs <port> <token> <outDir> <before|after>
import playwright from '../node_modules/.pnpm/playwright@1.61.1/node_modules/playwright/index.js'
const { chromium } = playwright
const [port, token, out, mode] = process.argv.slice(2)
if (!port || !token || !out || !['before', 'after'].includes(mode)) {
  throw new Error('usage: node evidence/capture-design-ticket.mjs <port> <token> <outDir> <before|after>')
}
const LIVE = '把搜索做成离线可用'
const ABANDONED = '把导出做成离线可用'
const browser = await chromium.launch({ headless: true })
async function settle(page, ms = 2500) { await page.waitForTimeout(ms) }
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
  await page.getByRole('tab', { name: /^(执行|Execution)$/ }).click()
  await settle(page, 1500)

  // The live design Ticket waits for a person after its failed report.
  const pending = page.getByText(/^(待处理|Pending)$/).first()
  if (await pending.count()) { await pending.click(); await settle(page, 1200) }
  const liveRow = page.getByText(LIVE, { exact: true }).first()
  await liveRow.waitFor({ timeout: 30_000 })
  await liveRow.scrollIntoViewIfNeeded()
  await settle(page, 600)
  await page.screenshot({ path: `${out}/${mode}-design-live-row.png` })
  console.log('captured live row', mode)
  await liveRow.click()
  await settle(page, 2500)
  await page.screenshot({ path: `${out}/${mode}-design-live.png`, fullPage: true })
  console.log('captured live page', mode)

  // The abandoned design Ticket is settled; its page shows the abandonment and whether it offers a reopen.
  await page.getByRole('tab', { name: /^(执行|Execution)$/ }).click()
  await settle(page, 1200)
  const settled = page.getByText(/^(无需合并 \/ 已收尾|Settled \/ no merge needed)$/).first()
  if (await settled.count()) { await settled.click(); await settle(page, 1200) }
  const abandonedRow = page.getByText(ABANDONED, { exact: true }).first()
  await abandonedRow.waitFor({ timeout: 30_000 })
  await abandonedRow.click()
  await settle(page, 2500)
  await page.screenshot({ path: `${out}/${mode}-design-abandoned.png`, fullPage: true })
  console.log('captured abandoned page', mode)
} finally {
  await browser.close()
}
