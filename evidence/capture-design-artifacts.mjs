// Capture the Prompts settings page's Design session Full prompt scrolled to its design-work section, for a before/after
// panel comparison. Usage: node evidence/capture-design-artifacts.mjs <web-url?token=...> <outPrefix>
import playwright from '../node_modules/.pnpm/playwright@1.61.1/node_modules/playwright/index.js'
import { writeFileSync } from 'node:fs'
const { chromium } = playwright
const [url, out] = process.argv.slice(2)
if (!url || !out) throw new Error('usage: node evidence/capture-design-artifacts.mjs <url> <outPrefix>')
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
try {
  await page.goto(url, { waitUntil: 'domcontentloaded' }); await wait(4000)
  const later = page.getByRole('button', { name: /Configure later|稍后配置/ }); if (await later.count()) { await later.click(); await wait(1200) }
  for (let i = 0; i < 8; i += 1) { if (!(await page.locator('body').innerText()).includes('Skip ▸')) break; await page.keyboard.press('Space'); await wait(900) }
  for (let i = 0; i < 8; i += 1) { const cont = page.getByRole('button', { name: /^(Continue|继续)$/ }).first(); if (!await cont.count() || !await cont.isEnabled().catch(() => false)) break; await cont.click(); await wait(600) }
  for (let i = 0; i < 3; i += 1) { await page.keyboard.press('Escape'); await wait(400) }
  await page.getByText('Superagent', { exact: true }).first().click(); await wait(1500)
  await page.getByRole('tab', { name: 'Settings' }).click(); await wait(1200)
  await page.getByRole('button', { name: 'Prompts', exact: true }).click(); await wait(2000)
  await page.getByRole('tab', { name: /^(Full prompt|完整提示词)$/ }).click(); await wait(2000)
  await page.locator('select[aria-label="Preview target"]').selectOption({ value: 'designer' })
  await wait(1500)
  const section = page.getByText('Design session work', { exact: false }).first()
  await section.scrollIntoViewIfNeeded()
  await wait(1200)
  await page.screenshot({ path: `${out}-design-work.png` })
  writeFileSync(`${out}-design-work.txt`, await page.locator('body').innerText())
  console.log('captured', `${out}-design-work.png`)
} finally {
  await browser.close()
}
