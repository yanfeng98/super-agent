// Capture one seeded Ticket's detail page from a running local DSH Web instance.
// Usage: node evidence/capture-pr-body.mjs <port> <token> <output.png> <pr|none>
import playwright from '../node_modules/.pnpm/playwright@1.61.1/node_modules/playwright/index.js'
const { chromium } = playwright
const [port, token, output, expectation] = process.argv.slice(2)
if (!port || !token || !output) throw new Error('usage: node evidence/capture-pr-body.mjs <port> <token> <output.png> <pr|none>')
const browser = await chromium.launch({ headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
  await page.goto(`http://127.0.0.1:${port}/?token=${token}`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(4000)
  const skip = page.getByRole('button', { name: /Skip/ })
  if (await skip.count()) await skip.click()
  await page.waitForTimeout(2500)
  await page.keyboard.press('Escape')
  const cont = page.getByRole('button', { name: 'Continue' })
  for (let i = 0; i < 30 && await cont.count(); i += 1) { await cont.click(); await page.waitForTimeout(400) }
  await page.keyboard.press('Escape')
  const close = page.locator('[role="dialog"] button[aria-label="Close"], button[aria-label="Close"]')
  for (let i = 0; i < 5 && await close.count(); i += 1) { await close.first().click(); await page.waitForTimeout(300) }
  await page.waitForTimeout(800)
  await page.getByText('Superagent', { exact: true }).first().click({ force: true })
  await page.waitForTimeout(800)
  await page.getByText('Execution', { exact: true }).first().click({ force: true })
  await page.waitForTimeout(1200)
  const ended = page.getByText('Ended', { exact: true }).first()
  const zhEnded = page.getByText('已结束', { exact: true }).first()
  await (await ended.count() ? ended : zhEnded).click()
  await page.waitForTimeout(1200)
  await page.getByText('Read notes in one step', { exact: true }).first().click()
  await page.waitForTimeout(1500)
  const section = page.locator('.dt-section-name', { hasText: /^PR 正文$|^PR body$/ })
  if (expectation === 'pr' && !await section.count()) throw new Error('the PR body section did not render')
  if (expectation === 'none' && await section.count()) throw new Error('the baseline already renders a PR body section')
  const text = await page.locator('body').innerText()
  await page.screenshot({ path: output, fullPage: true })
  console.log('captured', output)
  console.log(text.slice(-1600).replace(/\n/g, ' | '))
} finally { await browser.close() }
