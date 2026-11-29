// Capture the Prompts settings page's built-in parts and Full prompt target list, for a before/after panel comparison.
// Usage: node evidence/capture-design-prompts.mjs <web-url?token=...> <outPrefix> <before|after>
import playwright from '../node_modules/.pnpm/playwright@1.61.1/node_modules/playwright/index.js'
const { chromium } = playwright
const [url, out, mode] = process.argv.slice(2)
if (!url || !out || !mode) throw new Error('usage: node drelay-capture-prompts.mjs <url> <outPrefix> <before|after>')
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const wait = ms => new Promise(r => setTimeout(r, ms))
await page.goto(url, { waitUntil: 'domcontentloaded' }); await wait(4000)
const later = page.getByRole('button', { name: /Configure later|稍后配置/ }); if (await later.count()) { await later.click(); await wait(1200) }
for (let i = 0; i < 8; i += 1) { if (!(await page.locator('body').innerText()).includes('Skip ▸')) break; await page.keyboard.press('Space'); await wait(900) }
for (let i = 0; i < 8; i += 1) { const cont = page.getByRole('button', { name: /^(Continue|继续)$/ }).first(); if (!await cont.count() || !await cont.isEnabled().catch(() => false)) break; await cont.click(); await wait(600) }
for (let i = 0; i < 3; i += 1) { await page.keyboard.press('Escape'); await wait(400) }
await page.getByText('Superagent', { exact: true }).first().click(); await wait(1500)
await page.getByRole('tab', { name: 'Settings' }).click(); await wait(1200)
await page.getByRole('button', { name: 'Prompts', exact: true }).click(); await wait(2000)
await page.screenshot({ path: `${out}-prompts-parts.png`, fullPage: true })
const partsText = await page.locator('body').innerText()
console.log('PARTS HAS DESIGN', partsText.includes('Design session role'), partsText.includes('Design session work'))
await page.getByRole('tab', { name: /^(Full prompt|完整提示词)$/ }).click(); await wait(2000)
const options = await page.locator('select[aria-label="Preview target"]').evaluate(n => [...n.options].map(o => o.textContent))
console.log('TARGETS', JSON.stringify(options))
await page.screenshot({ path: `${out}-prompts-full.png`, fullPage: true })
if (mode === 'after') {
  await page.locator('select[aria-label="Preview target"]').selectOption({ label: 'Design session (Executor)' })
  await wait(1500)
  await page.screenshot({ path: `${out}-prompts-design.png`, fullPage: true })
}
await browser.close()
