// Capture the Design session Full prompt at one anchor, for a before/after panel comparison.
// Usage: node evidence/capture-design-host-writes-prompt.mjs <web-url?token=...> <outPrefix>
import playwright from '../node_modules/.pnpm/playwright@1.61.1/node_modules/playwright/index.js'
const { chromium } = playwright
const [url, out] = process.argv.slice(2)
if (!url || !out) throw new Error('usage: node capture-design-host-writes-prompt.mjs <url> <outPrefix>')
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const ANCHOR = "Stop only at the interview's questions and at the slicing granularity confirmation."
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
  const found = await page.evaluate(anchor => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent.indexOf(anchor)
      if (at < 0) continue
      const range = document.createRange()
      range.setStart(node, at)
      range.setEnd(node, at + anchor.length)
      const rect = range.getBoundingClientRect()
      for (let element = node.parentElement; element; element = element.parentElement) {
        if (element.scrollHeight <= element.clientHeight + 4) continue
        const style = getComputedStyle(element)
        if (!/(auto|scroll)/.test(style.overflowY)) continue
        element.scrollTop += rect.top - element.getBoundingClientRect().top - 160
      }
      window.scrollBy(0, rect.top - 160)
      return true
    }
    return false
  }, ANCHOR)
  if (!found) throw new Error('the design-work anchor is not in the rendered prompt')
  await wait(1500)
  await page.screenshot({ path: `${out}-design-work.png` })
  console.log('captured', `${out}-design-work.png`)
} finally { await browser.close() }
