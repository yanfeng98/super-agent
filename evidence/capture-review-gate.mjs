// Capture the Superagent review gate from a running local DSH Web instance:
// the Execution settings page and the merge of one ended, unreviewed Ticket.
// Usage: node evidence/capture-review-gate.mjs <port> <token> <outDir> <before|after>
import playwright from '../node_modules/.pnpm/playwright@1.61.1/node_modules/playwright/index.js'
const { chromium } = playwright
const [port, token, out, mode] = process.argv.slice(2)
if (!port || !token || !out || !['before', 'after'].includes(mode)) {
  throw new Error('usage: node evidence/capture-review-gate.mjs <port> <token> <outDir> <before|after>')
}
const browser = await chromium.launch({ headless: true })
const any = (page, pattern) => page.getByText(pattern).first()
const button = (page, pattern) => page.getByRole('button', { name: pattern }).first()
async function settle(page, ms = 2500) { await page.waitForTimeout(ms) }
async function dismiss(page) {
  // A fresh DSH home starts with the first-run screens: skip the account step, then advance the boot sequence with the
  // key its own hint names, because its skip control sits under the animation layer.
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
async function openPanel(page) {
  await page.getByText('Superagent', { exact: true }).first().click()
  await settle(page, 1500)
}
async function openSettings(page) {
  await page.getByRole('tab', { name: /^(设置|Settings)$/ }).click()
  await settle(page, 1200)
  await page.locator('.dt-settings-nav').getByRole('button', { name: /^(执行|Execution)$/ }).click()
  await settle(page, 2000)
  // The review switch sits after the check command; scroll to the last Executor field so both builds show the same block.
  await page.getByText(/^(禁止调用的命令|Blocked commands)$/).first().scrollIntoViewIfNeeded()
  await settle(page, 600)
}
async function openTicket(page) {
  await page.getByRole('tab', { name: /^(执行|Execution)$/ }).click()
  await settle(page, 1500)
  const ticket = button(page, '评审门验收工单')
  // A completed Ticket with no standing merge request sits under Settled; also try Ended for the other seed states.
  for (const filter of [/^(无需合并 \/ 已收尾|Settled \/ no merge needed)$/, /^(已结束|Ended)$/]) {
    if (await ticket.count()) break
    const pill = page.getByText(filter).first()
    if (await pill.count()) { await pill.click(); await settle(page, 1200) }
  }
  await ticket.click()
  await settle(page, 2500)
}
async function merge(page) {
  await button(page, /^(合并|Merge)$/).click()
  await page.getByRole('dialog').getByRole('button', { name: /^(确定|Confirm)$/ }).click()
  await settle(page, 3500)
}
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
  await page.goto(`http://127.0.0.1:${port}/?token=${token}`, { waitUntil: 'domcontentloaded' })
  await settle(page, 4000)
  await dismiss(page)
  await openPanel(page)
  await openSettings(page)
  await page.screenshot({ path: `${out}/${mode}-require-review-setting.png` })
  console.log('captured settings', mode)
  await openTicket(page)
  await page.screenshot({ path: `${out}/${mode}-review-gate-ticket.png`, fullPage: true })
  await merge(page)
  if (mode === 'before') {
    await any(page, /已合并到|Merged into/).waitFor({ timeout: 30_000 })
    await page.screenshot({ path: `${out}/before-review-gate-merged.png`, fullPage: true })
    console.log('captured before merged')
  } else {
    // A refused confirmation keeps its dialog open with the error, so close it before the page's own record is visible.
    for (let i = 0; i < 3; i += 1) { await page.keyboard.press('Escape'); await page.waitForTimeout(400) }
    await any(page, /上次合并没有成功|The last merge did not happen/).waitFor({ timeout: 30_000 })
    await page.screenshot({ path: `${out}/after-review-gate-refused.png`, fullPage: true })
    console.log('captured after refused')
    await button(page, /^(批准变更|Approve changes)$/).click()
    await any(page, /评审人|Reviewed by/).waitFor({ timeout: 20_000 })
    await page.screenshot({ path: `${out}/after-review-gate-approved.png`, fullPage: true })
    await merge(page)
    await any(page, /已合并到|Merged into/).waitFor({ timeout: 30_000 })
    await page.screenshot({ path: `${out}/after-review-gate-merged.png`, fullPage: true })
    console.log('captured after merged')
  }
  console.log((await page.locator('body').innerText()).slice(-1600))
} finally {
  await browser.close()
}
