// Capture the composer's `/` skill menu from a running local DSH Web instance.
// Usage: node evidence/capture-superagent-skill.mjs <url> <workspace-root> <query> <output.png>
import playwright from '../apps/web/node_modules/playwright/index.js'

const [url, workspaceRoot, query, output] = process.argv.slice(2)
if (!url || !workspaceRoot || !query || !output) {
  throw new Error('usage: node evidence/capture-superagent-skill.mjs <url> <workspace-root> <query> <output.png>')
}

const browser = await playwright.chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1680, height: 1000 }, locale: 'en-US', timezoneId: 'Asia/Shanghai' })
try {
  await page.goto(url, { waitUntil: 'load' })
  await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })

  // First-run composition: a preview notice needs Continue, then the missing
  // model setup offers only Close. Either may arrive a moment after the frame.
  const settleDialogs = async (deadlineMs) => {
    const deadline = Date.now() + deadlineMs
    let quiet = 0
    while (Date.now() < deadline && quiet < 30) {
      const dialogs = page.getByRole('dialog')
      if (await dialogs.count() === 0) {
        quiet += 1
        await page.waitForTimeout(300)
        continue
      }
      quiet = 0
      const continueButton = dialogs.getByRole('button', { name: 'Continue', exact: true })
      if (await continueButton.count()) {
        await continueButton.first().click({ force: true })
      } else {
        const closeButton = dialogs.getByRole('button', { name: 'Close' })
        if (await closeButton.count()) await closeButton.first().click({ force: true })
      }
      await page.waitForTimeout(400)
    }
  }
  await settleDialogs(30_000)
  const skip = page.getByRole('button', { name: /^Skip/ })
  if (await skip.count()) await skip.first().click({ force: true })
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: 'Add workspace', exact: true }).click({ force: true })
  const dialog = page.getByRole('dialog', { name: 'Select Workspace Directory' })
  await dialog.waitFor({ timeout: 10_000 })
  await dialog.getByRole('button', { name: 'Edit path' }).click({ force: true })
  const pathInput = dialog.getByRole('textbox', { name: 'Edit path' })
  await pathInput.fill(workspaceRoot)
  await pathInput.press('Enter')
  await page.waitForTimeout(800)
  const openButton = dialog.getByRole('button', { name: 'Open', exact: true })
  await openButton.click({ force: true })
  await dialog.waitFor({ state: 'detached', timeout: 5_000 }).catch(async () => {
    await openButton.click()
    await dialog.waitFor({ state: 'detached', timeout: 10_000 })
  })
  const composer = page.locator('[data-composer-input][contenteditable="true"]').last()
  await composer.waitFor({ timeout: 20_000 })

  await settleDialogs(10_000)
  await composer.fill(query)
  const menu = page.getByRole('listbox', { name: 'Trigger suggestions' })
  await menu.waitFor({ timeout: 10_000 })
  await page.waitForTimeout(500)
  await page.screenshot({ path: output, fullPage: true })
  console.log(await menu.innerText())
  console.log(`captured ${output}`)
} finally {
  await browser.close()
}
