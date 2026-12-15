// Capture the landing composer model seat in an isolated DSH Web profile.
// Usage: node evidence/model-name-override/capture.mjs <port> <token> <output.png>
import playwright from '../../node_modules/.pnpm/playwright@1.61.1/node_modules/playwright/index.js'
const { chromium } = playwright
const [port, token, output] = process.argv.slice(2)
if (!port || !token || !output) throw new Error('usage: node capture.mjs <port> <token> <output.png>')
const browser = await chromium.launch({ headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  await page.goto(`http://127.0.0.1:${port}/?token=${token}`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(3500)
  for (let i = 0; i < 10; i += 1) {
    if (!(await page.locator('body').innerText()).includes('Skip ▸')) break
    await page.keyboard.press('Space')
    await page.waitForTimeout(450)
  }
  for (let i = 0; i < 5; i += 1) {
    const cont = page.getByRole('button', { name: /^(Continue|继续)$/ }).first()
    if (!await cont.count() || !await cont.isEnabled().catch(() => false)) break
    await cont.click()
    await page.waitForTimeout(400)
  }
  for (let i = 0; i < 3; i += 1) { await page.keyboard.press('Escape'); await page.waitForTimeout(200) }
  const close = page.locator('[role="dialog"] button[aria-label="Close"], [role="dialog"] button[aria-label="关闭"]')
  if (await close.count()) await close.first().click()
  await page.waitForTimeout(700)
  await page.screenshot({ path: output })
  console.log((await page.locator('body').innerText()).slice(-400))
} finally {
  await browser.close()
}
