/** Capture the project page's Showcase section from a running `dsh web` instance. */
import { createRequire } from 'node:module'

const requirement = createRequire(new URL('../../apps/web/package.json', import.meta.url))
const { chromium } = requirement('playwright')

const [url, out, mode = 'after'] = process.argv.slice(2)
if (url === undefined || out === undefined) {
  throw new Error('usage: node evidence/projects-showcase/capture.mjs <url> <out-dir> [before|after]')
}

/** Scroll the page's own scroll container to its end, where the Showcase section sits. */
async function scrollPageToEnd(page) {
  await page.evaluate(() => {
    const heading = [...document.querySelectorAll('h1')].find((element) => element.textContent === 'dsh-scene-laas')
    let node = heading?.parentElement ?? null
    while (node !== null) {
      if (node.scrollHeight > node.clientHeight + 100 && getComputedStyle(node).overflowY === 'auto') {
        node.scrollTop = node.scrollHeight
        return
      }
      node = node.parentElement
    }
  })
  await page.waitForTimeout(800)
}

const browser = await chromium.launch()
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    colorScheme: 'light',
  })
  // The real app writes the phrase; reading it back proves the copied text, not just the toast.
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const page = await context.newPage()
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: /New Session|New session|Open sidebar/ }).first().waitFor({ timeout: 90000 })
  await page.waitForTimeout(1500)

  await page.getByRole('button', { name: 'Projects', exact: true }).click()
  await page.waitForSelector('[aria-label="Projects list"]', { timeout: 30000 })
  await page.getByRole('button', { name: 'Open dsh-scene-laas', exact: true }).click()
  await page.getByRole('button', { name: 'Back to projects', exact: true }).waitFor({ timeout: 30000 })
  await page.waitForTimeout(1200)

  if (mode === 'before') {
    // The base revision has no Showcase section; the page bottom is the same region the
    // after captures show, so the pair stays directly comparable.
    await scrollPageToEnd(page)
    await page.screenshot({ path: `${out}/before-project.png` })
  } else {
    const showcase = page.getByRole('region', { name: 'Showcase' })
    await showcase.scrollIntoViewIfNeeded()
    await page.waitForTimeout(800)
    await page.screenshot({ path: `${out}/after-project.png` })

    const trigger = await showcase.locator('code').first().textContent()
    const steps = await showcase.locator('ol code').allTextContents()
    console.log(`trigger: ${trigger}`)
    console.log(`steps: ${JSON.stringify(steps)}`)
    console.log(`first step: ${steps[0]}`)
    if (steps.length !== 4) throw new Error(`expected four display steps, saw ${String(steps.length)}`)
    if (steps[0]?.includes('/assets/scenes/dsh-scene-laas') !== true) {
      throw new Error(`the first step does not carry the packaged base directory: ${String(steps[0])}`)
    }

    await showcase.getByRole('button', { name: 'Copy', exact: true }).click()
    await page.waitForTimeout(400)
    const clipboard = await page.evaluate(() => navigator.clipboard.readText())
    console.log(`clipboard: ${clipboard}`)
    if (clipboard !== trigger) throw new Error(`clipboard ${clipboard} does not match trigger ${String(trigger)}`)
    await page.screenshot({ path: `${out}/after-copied.png` })
    // Let the toast finish before the layout captures, so it does not sit over the page.
    await page.getByRole('alert').waitFor({ state: 'detached', timeout: 10000 })
  }

  // The same page region at the 390px acceptance minimum.
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(900)
  if (mode === 'before') {
    await scrollPageToEnd(page)
    await page.screenshot({ path: `${out}/before-project-narrow.png` })
  } else {
    await page.getByRole('region', { name: 'Showcase' }).scrollIntoViewIfNeeded()
    await page.waitForTimeout(600)
    await page.screenshot({ path: `${out}/after-project-narrow.png` })
  }

  // Dark palette at the desktop viewport.
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.waitForTimeout(900)
  if (mode === 'before') {
    await scrollPageToEnd(page)
    await page.screenshot({ path: `${out}/before-project-dark.png` })
  } else {
    await page.getByRole('region', { name: 'Showcase' }).scrollIntoViewIfNeeded()
    await page.waitForTimeout(600)
    await page.screenshot({ path: `${out}/after-project-dark.png` })
  }

  if (mode === 'after') {
    // The same section with the UI language set to Simplified Chinese.
    const zhContext = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
      colorScheme: 'light',
      locale: 'zh-CN',
    })
    const zhPage = await zhContext.newPage()
    await zhPage.goto(url, { waitUntil: 'domcontentloaded' })
    await zhPage.waitForTimeout(2000)
    await zhPage.getByRole('button', { name: '项目', exact: true }).click()
    await zhPage.waitForSelector('[aria-label="项目列表"]', { timeout: 30000 })
    await zhPage.getByRole('button', { name: '打开 dsh-scene-laas', exact: true }).click()
    await zhPage.getByRole('region', { name: '展示' }).scrollIntoViewIfNeeded()
    await zhPage.waitForTimeout(800)
    await zhPage.screenshot({ path: `${out}/after-project-zh.png` })
    await zhContext.close()
  }

  console.log(`captured ${mode} into ${out}`)
} finally {
  await browser.close()
}
