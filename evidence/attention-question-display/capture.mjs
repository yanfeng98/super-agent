// Capture the before/after production-component renders written by
// packages/client/ui-chat/tests/capture-attention-display.spec.tsx.
import { createRequire } from 'node:module'
import { join } from 'node:path'

const require = createRequire(join(process.cwd(), 'apps/web/package.json'))
const { chromium } = require('playwright')
const browser = await chromium.launch({ headless: true })
for (const name of ['long-before', 'long-after', 'context-local-before', 'context-local-after']) {
  const page = await browser.newPage({ viewport: { width: 760, height: 480 }, deviceScaleFactor: 2 })
  await page.goto(`file://${process.cwd()}/evidence/attention-question-display/capture-${name}.html`)
  await page.screenshot({ path: `${process.cwd()}/evidence/attention-question-display/${name}.png`, fullPage: true })
  await page.close()
}
await browser.close()
console.log('captured attention question display evidence')
