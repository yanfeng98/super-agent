// Capture the design Ticket's page with the loaded engineering skills row: the same seeded Ticket, viewport, theme and
// scroll position on a baseline revision and on the changed one.
// Usage: node evidence/capture-design-skill-loads.mjs <port> <token> <outDir> <before|after>
import playwright from '../node_modules/.pnpm/playwright@1.61.1/node_modules/playwright/index.js'
const { chromium } = playwright
const [port, token, out, mode] = process.argv.slice(2)
if (!port || !token || !out || !['before', 'after'].includes(mode)) {
  throw new Error('usage: node evidence/capture-design-skill-loads.mjs <port> <token> <outDir> <before|after>')
}
const TITLE = '把搜索做成离线可用'
const browser = await chromium.launch({ headless: true })
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
async function dismiss(page) {
  const add = page.getByRole('button', { name: /Add API Key|添加 API Key/ })
  if (await add.count()) { await add.click(); await wait(700) }
  const later = page.getByRole('button', { name: /Configure later|稍后配置/ })
  if (await later.count()) { await later.click(); await wait(1200) }
  for (let i = 0; i < 8; i += 1) { if (!(await page.locator('body').innerText()).includes('Skip ▸')) break; await page.keyboard.press('Space'); await wait(900) }
  for (let i = 0; i < 8; i += 1) {
    const cont = page.getByRole('button', { name: /^(Continue|继续)$/ }).first()
    if (!await cont.count() || !await cont.isEnabled().catch(() => false)) break
    await cont.click(); await wait(600)
  }
  for (let i = 0; i < 3; i += 1) { await page.keyboard.press('Escape'); await wait(500) }
  await wait(1000)
}
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
  // Open the seeded Ticket's page directly, recorded the way the panel keeps its route, on both revisions.
  await page.addInitScript(() => sessionStorage.setItem('dsh-superagent/route',
    JSON.stringify({ route: { page: 'execution', id: 'design-skills' }, stack: [] })))
  await page.goto(`http://127.0.0.1:${port}/?token=${token}`, { waitUntil: 'domcontentloaded' })
  await wait(4000)
  await dismiss(page)
  await page.getByText('Superagent', { exact: true }).first().click()
  await wait(3000)
  await page.getByText(TITLE, { exact: true }).first().waitFor({ timeout: 30_000 })
  // The section scrolls with the page; the full capture keeps the same viewport, theme and page for both revisions.
  await page.screenshot({ path: `${out}/${mode}-design-skills.png`, fullPage: true })
  const heading = page.getByText(/^(Loaded design skills|加载的设计技能)$/).first()
  const shown = await heading.count() ? await heading.isVisible() : false
  console.log(mode, 'section:', shown)
  if (shown) {
    await heading.scrollIntoViewIfNeeded()
    await wait(600)
    await page.screenshot({ path: `${out}/${mode}-design-skills-section.png`, fullPage: false })
  }
} finally {
  await browser.close()
}
