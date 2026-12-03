// Captures the merge controls of a Ticket page in a running dsh web instance, scrolled into view.
// Usage: node evidence/auto-cleanup/capture-merge-area.mjs <url> <out.png> <checkout-root> [filter] [title]
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const [url, output, root, filter = 'Ended', title = '合并后自动清理 worktree 与分支'] = process.argv.slice(2)
if (!url || !output || !root) throw new Error('usage: node evidence/auto-cleanup/capture-merge-area.mjs <url> <out.png> <checkout-root> [filter] [title]')
const { chromium } = createRequire(import.meta.url)(resolve(root, 'node_modules/.pnpm/playwright@1.61.1/node_modules/playwright/index.js'))
const browser = await chromium.launch({ headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 })
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(5000)
  for (const label of ['Continue', '继续', 'Got it', '知道了']) {
    const button = page.getByRole('button', { name: label, exact: true })
    if (await button.count()) { await button.first().click({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(500) }
  }
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)
  await page.getByText('Superagent', { exact: true }).first().click({ timeout: 10_000 })
  await page.waitForTimeout(2500)
  await page.getByText('Execution', { exact: true }).first().click({ timeout: 10_000 })
  await page.waitForTimeout(2000)
  await page.getByText(filter, { exact: true }).first().click({ timeout: 10_000 })
  await page.waitForTimeout(1500)
  await page.getByText(title).first().click({ timeout: 10_000 })
  await page.waitForTimeout(2500)
  // The merge controls are lower on the page; scroll them into the middle of the viewport and shoot around them.
  const row = page.locator('.dt-row-actions').filter({ hasText: 'Merge' }).first()
  await row.scrollIntoViewIfNeeded()
  await page.waitForTimeout(400)
  const box = await row.boundingBox()
  await page.screenshot({ path: output, clip: { x: Math.max(0, box.x - 60), y: Math.max(0, box.y - 120),
    width: Math.min(1280 - Math.max(0, box.x - 60), box.width + 80), height: box.height + 240 } })
  console.log(`captured ${output}`)
  console.log((await page.locator('.dt-row-actions').filter({ hasText: 'Merge' }).first().innerText()).replace(/\n+/g, ' | '))
} finally { await browser.close() }
