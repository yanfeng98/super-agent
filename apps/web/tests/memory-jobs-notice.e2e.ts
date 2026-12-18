// Keyless browser coverage for memory recall notices, factual job labels, and
// complete job lists through the shipped Web composition.
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Browser, Page } from 'playwright'
import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import type {} from '@deepseek-ai/dsh-memory'
import {
  launchWebScaffold, watchConsole, type WebScaffold,
} from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage, saveFailureShot } from './support.ts'

const OVERLAY = fileURLToPath(new URL('./memory.overlay.yml', import.meta.url))

function memoryNote(description: string, body: string): string {
  return `---\ndescription: ${description}\n---\n${body}`
}

describe('web e2e: workspace memory recall notice and job list', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>

  beforeAll(async () => {
    scaffold = await launchWebScaffold({ extraOverlayPath: OVERLAY })
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    await connectFreshWorkspace(page, scaffold.workspaceCwd)
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
  })

  it('renders recall notice copy, the Facts job label, and parked jobs beyond the tenth row', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-memory-jobs-notice'))
    const workspaceDir = join(scaffold.workspaceCwd, 'workspace')
    const identity = await scaffold.ctx.memory.resolveIdentity(workspaceDir)
    await scaffold.ctx.memory.write(workspaceDir, {
      path: 'system/style.md',
      content: memoryNote('Style rules', 'Use tabs.'),
    }, { kind: 'user' })
    const agents = scaffold.ctx.agents.list()
    const agent = agents.find(candidate => candidate.session.header.origin === undefined) ?? agents[0]!
    const now = Date.now()
    const completed = Array.from({ length: 10 }, (_, index) => ({
      id: `completed-job-${index}`, kind: 'reflection', state: 'completed', trigger: 'manual',
      sessionId: String(agent.session.id), createdAt: now - 20_000 + index, updatedAt: now - 5_000 + index * 10,
      attempts: 1, maxAttempts: 1, modelSource: 'inherited', provider: 'replay', model: 'replay',
      changedNotes: 0,
    }))
    const factsJob = {
      id: 'completed-facts-job', kind: 'facts', state: 'completed', trigger: 'turns',
      sessionId: String(agent.session.id), createdAt: now - 9_000, updatedAt: now - 4_000,
      attempts: 1, maxAttempts: 1, modelSource: 'inherited', provider: 'replay', model: 'replay',
      changedNotes: 1, resultRevision: 'a'.repeat(40),
    }
    const parkedJob = {
      id: 'parked-old-job', kind: 'reflection', state: 'parked', trigger: 'compaction',
      sessionId: String(agent.session.id), createdAt: now - 30_000, updatedAt: now - 25_000,
      attempts: 1, maxAttempts: 1, modelSource: 'inherited', provider: 'replay', model: 'replay',
      error: { code: 'MEMORY_MODEL_UNAVAILABLE', message: 'Old parked failure stays retryable.' },
    }
    const noticeText = 'Memory recall is unavailable: Provider "replay" is unavailable; configure or enable a provider plugin for it.'
    await mkdir(identity.runtimePath, { recursive: true })
    await writeFile(join(identity.runtimePath, 'automation.json'), JSON.stringify({
      version: 1,
      jobs: [...completed, factsJob, parkedJob],
      notices: {
        [String(agent.session.id)]: [{
          id: 'notice-recall-1', kind: 'recall-config', text: noticeText,
          createdAt: now - 1_500, acknowledged: false,
        }],
      },
      sessionSteps: {},
      pendingFacts: {},
    }))
    await page.reload({ waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    await page.getByRole('button', { name: 'Memory', exact: true }).click()
    const memoryPage = page.getByTestId('memory-page')
    await memoryPage.waitFor({ timeout: 15_000 })
    await memoryPage.locator('[data-memory-notice]').waitFor({ timeout: 10_000 })
    await memoryPage.locator('[data-memory-job-id="completed-facts-job"]').waitFor({ timeout: 10_000 })
    if (process.env.DSH_MEMORY_EVIDENCE_DIR !== undefined) {
      await page.setViewportSize({ width: 1440, height: 1300 })
      await page.screenshot({ path: join(process.env.DSH_MEMORY_EVIDENCE_DIR, 'memory-notice-jobs.png') })
      await page.setViewportSize({ width: 1680, height: 1000 })
    }

    expect(await memoryPage.locator('[data-memory-notice]').getAttribute('data-memory-notice-kind')).toBe('recall-config')
    expect(await memoryPage.locator('[data-memory-notice]').innerText()).toContain(noticeText)
    expect(await memoryPage.locator('[data-memory-job-id="completed-facts-job"] [data-memory-job-kind="facts"]').innerText())
      .toBe('Facts')
    expect(await memoryPage.locator('[data-memory-job-id="parked-old-job"]').count()).toBe(1)
    expect(await memoryPage.locator('[data-memory-job-id="parked-old-job"]').innerText())
      .toContain('Old parked failure stays retryable.')
    expect(await memoryPage.locator('[data-memory-job-id="parked-old-job"]').getByRole('button', { name: 'Retry', exact: true }).count())
      .toBe(1)
    expect(tripwire.pageErrors).toEqual([])
  })
})
