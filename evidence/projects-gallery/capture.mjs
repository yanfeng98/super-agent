/** Capture the Projects gallery and viewer from a running `dsh web` instance. */
import { createRequire } from 'node:module'

const requirement = createRequire(new URL('../../apps/web/package.json', import.meta.url))
const { chromium } = requirement('playwright')

const [url, out] = process.argv.slice(2)
if (url === undefined || out === undefined) {
  throw new Error('usage: node evidence/projects-gallery/capture.mjs <url> <out-dir>')
}

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'light' })
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: /New Session|New session|Open sidebar/ }).first().waitFor({ timeout: 90000 })
  await page.waitForTimeout(1500)

  await page.getByRole('button', { name: 'Projects', exact: true }).click()
  await page.waitForSelector('[aria-label="Projects list"]', { timeout: 30000 })
  await page.waitForTimeout(800)
  await page.screenshot({ path: `${out}/after-list.png` })

  await page.getByRole('button', { name: 'Open dsh-scene-laas', exact: true }).click()
  await page.getByRole('button', { name: 'Back to projects', exact: true }).waitFor({ timeout: 30000 })
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `${out}/after-project.png` })

  const gates = page.getByRole('button', { name: /Gate screenshots/ })
  await gates.scrollIntoViewIfNeeded()
  await gates.click()
  await page.getByRole('heading', { name: /phase-0/ }).waitFor({ timeout: 30000 })
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `${out}/after-gates.png` })

  await page.getByRole('button', { name: 'Open reference frame 2 of 3', exact: true }).click()
  await page.getByRole('dialog', { name: 'Image viewer' }).waitFor({ timeout: 30000 })
  await page.waitForFunction(() => {
    const image = document.querySelector('[role="dialog"][aria-label="Image viewer"] img')
    return image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0
  }, undefined, { timeout: 30000 })
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `${out}/after-viewer.png` })
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(600)
  await page.screenshot({ path: `${out}/after-viewer-next.png` })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)

  // The same project and viewer at the 390px acceptance minimum.
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(900)
  await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur() })
  await page.screenshot({ path: `${out}/after-project-narrow.png` })
  await gates.scrollIntoViewIfNeeded()
  await page.waitForTimeout(600)
  await page.screenshot({ path: `${out}/after-gates-narrow.png` })
  await page.getByRole('heading', { name: 'dsh-scene-laas' }).scrollIntoViewIfNeeded()
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: 'Open reference frame 2 of 3', exact: true }).click()
  await page.getByRole('dialog', { name: 'Image viewer' }).waitFor({ timeout: 30000 })
  await page.waitForFunction(() => {
    const image = document.querySelector('[role="dialog"][aria-label="Image viewer"] img')
    return image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0
  }, undefined, { timeout: 30000 })
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `${out}/after-viewer-narrow.png` })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(500)
  // Focus returns to the thumbnail that opened the viewer; capture that state.
  await page.screenshot({ path: `${out}/after-focus-return.png` })

  // Back to the list at the narrow width for the baseline/candidate pair.
  await page.getByRole('button', { name: 'Back to projects', exact: true }).click()
  await page.getByRole('list', { name: 'Projects list' }).waitFor({ timeout: 30000 })
  await page.waitForTimeout(900)
  await page.screenshot({ path: `${out}/after-list-narrow.png` })

  // Dark palette at the desktop viewport.
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.waitForTimeout(900)
  await page.getByRole('button', { name: 'Open dsh-scene-laas', exact: true }).click()
  await page.waitForTimeout(1200)
  await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur() })
  await page.screenshot({ path: `${out}/after-project-dark.png` })
  await page.getByRole('button', { name: 'Open reference frame 2 of 3', exact: true }).click()
  await page.getByRole('dialog', { name: 'Image viewer' }).waitFor({ timeout: 30000 })
  await page.waitForFunction(() => {
    const image = document.querySelector('[role="dialog"][aria-label="Image viewer"] img')
    return image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0
  }, undefined, { timeout: 30000 })
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `${out}/after-viewer-dark.png` })

  console.log(`captured ${out}`)
} finally {
  await browser.close()
}
