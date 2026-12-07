/** Capture the sidebar and the Projects page from a running `dsh web` instance. */
import { createRequire } from 'node:module'

const requirement = createRequire(new URL('../../apps/web/package.json', import.meta.url))
const { chromium } = requirement('playwright')

const [url, out, mode = 'feature', theme = 'light', width = '1440', height = '900'] = process.argv.slice(2)
if (url === undefined || out === undefined) {
  throw new Error('usage: node evidence/projects-panel/capture.mjs <url> <out-prefix> [feature|baseline|rail] [light|dark] [width] [height]')
}
const viewport = { width: Number(width), height: Number(height) }
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 2, colorScheme: theme })
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: /New Session|New session|Open sidebar/ }).first().waitFor({ timeout: 90000 })
  await page.waitForTimeout(1500)
  const projects = page.getByRole('button', { name: 'Projects', exact: true })
  if (mode === 'feature' || mode === 'rail') {
    // A narrow window keeps the sidebar in a drawer; the entry is the same row once it opens.
    if (!(await projects.isVisible())) {
      await page.getByRole('button', { name: 'Open sidebar' }).click()
      await page.waitForSelector('nav[aria-label="Global panels"]')
      await page.waitForTimeout(500)
    }
    await projects.click()
    await page.waitForSelector('[aria-label="Projects list"], [role="status"], [role="alert"]', { timeout: 30000 })
    await page.waitForTimeout(1500)
  }
  if (mode === 'rail') {
    // Collapse to the icon rail and rest the pointer on the entry so its tooltip shows.
    await page.locator('[data-sidebar-toggle]').first().click()
    await page.waitForTimeout(600)
    await projects.hover()
    await page.waitForTimeout(900)
  }
  await page.screenshot({ path: `${out}-full.png` })
  const nav = await page.locator('nav[aria-label="Global panels"]').boundingBox()
  if (nav !== null) {
    const padding = 16
    const x = Math.max(0, nav.x - padding)
    const y = Math.max(0, nav.y - padding)
    await page.screenshot({ path: `${out}-nav.png`, clip: {
      x, y, width: Math.min(viewport.width - x, nav.width + padding * 2), height: nav.height + padding * 2,
    } })
  }
  console.log(`captured ${out}`)
} finally {
  await browser.close()
}
