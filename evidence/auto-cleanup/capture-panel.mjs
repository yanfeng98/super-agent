// Captures the Superagent panel's Execution page and one Ticket from a running dsh web instance.
// Usage: node evidence/auto-cleanup/capture-panel.mjs <url> <out-prefix.png> <checkout-root> [ticket-title]
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const [url, output, root, title = '合并后自动清理 worktree 与分支', filter = 'Ended'] = process.argv.slice(2)
if (!url || !output || !root) throw new Error('usage: node evidence/auto-cleanup/capture-panel.mjs <url> <out.png> <checkout-root> [ticket-title]')
const { chromium } = createRequire(import.meta.url)(resolve(root, 'node_modules/.pnpm/playwright@1.61.1/node_modules/playwright/index.js'))
const browser = await chromium.launch({ headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 2 })
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(5000)
  // The first-run preview notice covers the app; acknowledge it once.
  for (const label of ['Continue', '继续', 'Got it', '知道了', 'Skip', '跳过']) {
    const button = page.getByRole('button', { name: label, exact: true })
    if (await button.count()) { await button.first().click({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(600) }
  }
  await page.keyboard.press('Escape')
  await page.waitForTimeout(500)
  // The sidebar's Superagent entry opens the management panel.
  await page.getByText('Superagent', { exact: true }).first().click({ timeout: 10_000 })
  await page.waitForTimeout(3000)
  await page.screenshot({ path: output.replace('.png', '-overview.png'), fullPage: true })
  // The Execution tab, where the Ticket list lives.
  await page.getByText('Execution', { exact: true }).first().click({ timeout: 10_000 })
  await page.waitForTimeout(2500)
  // The seeded Ticket is listed under the filter its ending lands in.
  await page.getByText(filter, { exact: true }).first().click({ timeout: 10_000 })
  await page.waitForTimeout(2000)
  await page.screenshot({ path: output.replace('.png', '-list.png'), fullPage: true })
  // The ended Ticket the seed created; its row opens the ticket page.
  await page.getByText(title).first().click({ timeout: 10_000 })
  await page.waitForTimeout(2500)
  await page.screenshot({ path: output, fullPage: true })
  const text = await page.locator('body').innerText()
  const index = text.indexOf('原始请求')
  console.log(`captured ${output}`)
  console.log(text.slice(index > 0 ? index : 0, (index > 0 ? index : 0) + 1800).replace(/\n+/g, ' | '))
} finally { await browser.close() }
