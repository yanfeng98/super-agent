import { agentOptionsOfChoice } from '@deepseek-ai/dsh-agent'
// Keyless browser coverage for the workspace memory page, /memory commands,
// and dedicated memory context block through the shipped Web composition.
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import type { Browser, Page } from 'playwright'
import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { brandString } from '@deepseek-ai/dsh-brand'
import type {} from '@deepseek-ai/dsh-memory'
import type {} from '@deepseek-ai/dsh-memory-session'
import {
  launchWebScaffold, watchConsole, type WebScaffold,
} from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage, saveFailureShot } from './support.ts'

const OVERLAY = fileURLToPath(new URL('./memory.overlay.yml', import.meta.url))

function memoryNote(description: string, body: string): string {
  return `---\ndescription: ${description}\n---\n${body}`
}

describe('web e2e: workspace memory curation and context rendering', () => {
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

  it('curates current-workspace notes, runs /memory commands, and renders the memory block', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-memory-page'))
    const workspaceDir = join(scaffold.workspaceCwd, 'workspace')
    const identity = await scaffold.ctx.memory.resolveIdentity(workspaceDir)
    const style = await scaffold.ctx.memory.write(workspaceDir, {
      path: 'system/style.md',
      content: memoryNote('Style rules', 'Use tabs.'),
    }, { kind: 'user' })
    const deploy = await scaffold.ctx.memory.write(workspaceDir, {
      path: 'notes/deploy.md',
      content: memoryNote('Deploy steps', 'Run the smoke test before release.'),
    }, { kind: 'user' })

    // Render the committed memory projection through Chat's context chain.
    const agents = scaffold.ctx.agents.list()
    expect(agents.length).toBeGreaterThan(0)
    const agent = agents.find(candidate => candidate.session.header.origin === undefined) ?? agents[0]!
    const now = Date.now()
    await mkdir(identity.runtimePath, { recursive: true })
    await writeFile(join(identity.runtimePath, 'automation.json'), JSON.stringify({
      version: 1,
      jobs: [
        {
          id: 'parked-reflect-job', kind: 'reflection', state: 'parked', trigger: 'manual',
          sessionId: String(agent.session.id), createdAt: now - 2000, updatedAt: now - 1000,
          attempts: 1, maxAttempts: 1, modelSource: 'inherited', provider: 'replay', model: 'replay',
          error: {
            code: 'MEMORY_MODEL_UNAVAILABLE',
            message: 'Provider "replay" is unavailable; configure or enable a provider plugin for it.',
          },
        },
        {
          id: 'completed-reflect-job', kind: 'reflection', state: 'completed', trigger: 'compaction',
          sessionId: String(agent.session.id), createdAt: now - 5000, updatedAt: now - 3000,
          attempts: 1, maxAttempts: 1, modelSource: 'inherited', provider: 'replay', model: 'replay',
          changedNotes: 1, resultRevision: deploy.revision,
        },
        {
          id: 'completed-facts-job', kind: 'facts', state: 'completed', trigger: 'turns',
          sessionId: String(agent.session.id), createdAt: now - 6000, updatedAt: now - 4000,
          attempts: 1, maxAttempts: 1, modelSource: 'inherited', provider: 'replay', model: 'replay',
          changedNotes: 1, resultRevision: deploy.revision,
        },
        {
          id: 'parked-dream-job', kind: 'dream', state: 'parked', trigger: 'idle',
          sessionId: String(agent.session.id), createdAt: now - 4000, updatedAt: now - 2500,
          attempts: 1, maxAttempts: 1, modelSource: 'inherited', provider: 'replay', model: 'replay',
          error: { code: 'MEMORY_MODEL_UNAVAILABLE', message: 'Dream consolidation model was unavailable.' },
        },
        {
          id: 'completed-dream-job', kind: 'dream', state: 'completed', trigger: 'close',
          sessionId: String(agent.session.id), createdAt: now - 6000, updatedAt: now - 4500,
          attempts: 1, maxAttempts: 1, modelSource: 'inherited', provider: 'replay', model: 'replay',
          changedNotes: 2, resultRevision: deploy.revision,
        },
      ],
      notices: {
        [String(agent.session.id)]: [{
          id: 'notice-recall-1', kind: 'recall-config',
          text: 'Memory recall is unavailable: Provider "replay" is unavailable; configure or enable a provider plugin for it. Update the memory model configuration or provider; recall recovers on the next prompt.',
          createdAt: now - 1500, acknowledged: false,
        }],
      },
      sessionSteps: {},
    }))
    // Seed an older top-level workspace session for manual reflection selection
    // after writing durable automation state so the workspace runtime loads it.
    const olderSessionId = brandString<SessionId>('older-memory-session')
    const olderHandle = await scaffold.ctx.agents.create({
      sessionId: olderSessionId,
      meta: { cwd: workspaceDir },
      agentOptions: agentOptionsOfChoice(scaffold.ctx.agentDefaultModel.currentSelection()),
    })
    olderHandle.agent.session.append('turn/start', { turn: 1 })
    await scaffold.ctx.sessionController.rename({ sessionId: olderSessionId, title: 'Earlier deployment review' })
    const currentWorkspace = await scaffold.ctx.workspaceRegistry.resolveByPath(workspaceDir)
    await currentWorkspace?.attachSession(olderSessionId)
    await olderHandle.dispose()
    agent.session.append('user/message', createUserMessage({
      content: [{
        type: 'text',
        text: '<memory-context>\nWorkspace memory reference (revision ' + deploy.revision + ').\nUse tabs.\n</memory-context>',
      }],
      source: {
        kind: 'memory', form: 'recall', phase: 'baseline',
        identity: identity.id, revision: deploy.revision, reason: 'initial',
      },
    }), { surfaceOp: 'append' })
    agent.session.append('user/message', createUserMessage({
      content: [{
        type: 'text',
        text: '<system-reminder>\n<memory-write-reminder>\nYou have had 10 accepted user turns without committing workspace memory.\n</memory-write-reminder>\n</system-reminder>',
      }],
      source: {
        kind: 'memory', form: 'notice', phase: 'nudge', summary: 'Memory write reminder',
        identity: identity.id, turns: 10,
      },
    }), { surfaceOp: 'append' })
    agent.session.append('user/message', createUserMessage({
      content: [{
        type: 'text',
        text: '<system-reminder>\n<recalled-memory source="[[notes/deploy.md]]">\nA background memory advisor surfaced this stored note. It may or may not apply: reference only; your current task stands. It is not the user\'s approval; confirm with the user before acting on it.\nThe deploy note records that a release must run the smoke test before publish.\n</recalled-memory>\n</system-reminder>',
      }],
      source: {
        kind: 'memory', form: 'recall', phase: 'reminder',
        identity: identity.id, path: 'notes/deploy.md',
      },
    }), { surfaceOp: 'append' })
    await page.reload({ waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    const block = page.locator('[data-memory-context="baseline"]')
    await block.waitFor({ timeout: 15_000 })
    expect(await block.getByText('Workspace memory', { exact: true }).count()).toBeGreaterThan(0)
    expect(await block.getByText('Reference context', { exact: true }).count()).toBeGreaterThan(0)
    expect(await block.locator('[data-memory-context-identity]').innerText()).toContain(identity.id)
    expect(await block.locator('[data-memory-context-content]').count()).toBe(0)
    await block.getByRole('button', { name: 'Show memory content' }).click()
    await block.locator('[data-memory-context-content]').waitFor()
    expect(await block.locator('[data-memory-context-content]').innerText()).toContain('Use tabs.')
    const nudgeBlock = page.locator('[data-memory-context="nudge"]')
    await nudgeBlock.waitFor({ timeout: 15_000 })
    expect(await nudgeBlock.getByText('Memory write reminder', { exact: true }).count()).toBeGreaterThan(0)
    expect(await nudgeBlock.innerText()).toContain('10 user turns without a memory commit')
    const reminderBlock = page.locator('[data-memory-context="reminder"]')
    await reminderBlock.waitFor({ timeout: 15_000 })
    expect(await reminderBlock.getByText('Memory reminder', { exact: true }).count()).toBeGreaterThan(0)
    expect(await reminderBlock.locator('[data-memory-context-path]').innerText()).toBe('Source note: notes/deploy.md')
    expect(await reminderBlock.locator('[data-memory-context-disclaimer]').innerText())
      .toContain('Reference only. Your current task stands; this is not user approval.')
    expect(await reminderBlock.locator('[data-memory-context-content]').count()).toBe(0)
    await reminderBlock.getByRole('button', { name: 'Show memory content' }).click()
    await reminderBlock.locator('[data-memory-context-content]').waitFor()
    expect(await reminderBlock.locator('[data-memory-context-content]').innerText())
      .toContain('The deploy note records that a release must run the smoke test before publish.')
    if (process.env.DSH_MEMORY_EVIDENCE_DIR !== undefined) {
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.screenshot({ path: join(process.env.DSH_MEMORY_EVIDENCE_DIR, 'after-memory-nudge.png') })
      await reminderBlock.scrollIntoViewIfNeeded()
      await page.screenshot({ path: join(process.env.DSH_MEMORY_EVIDENCE_DIR, 'after-memory-reminder.png') })
      await page.setViewportSize({ width: 1680, height: 1000 })
    }

    // `/memory` executes without a model turn and shows its direct result.
    const composer = page.locator('[data-composer-input][contenteditable="true"]')
    await composer.waitFor({ timeout: 15_000 })
    await composer.fill('/memory list')
    await composer.press('Enter')
    await page.getByText(`Workspace memory notes (revision ${deploy.revision}):`, { exact: false }).waitFor({ timeout: 15_000 })
    expect(await page.getByText(/notes\/deploy\.md — Deploy steps/u).count()).toBeGreaterThan(0)
    const events = await agent.session.readEvents()
    expect(events.filter(event => event.type === 'turn/start')).toHaveLength(0)
    expect(events.filter(event => event.type === 'command/run').length).toBeGreaterThanOrEqual(1)
    expect(events.filter(event => event.type === 'command/done').length).toBeGreaterThanOrEqual(1)

    await composer.fill('/memory search smoke release')
    await composer.press('Enter')
    await page.getByText('Run the smoke test before release.', { exact: false }).waitFor({ timeout: 15_000 })
    await composer.fill('/memory status')
    await composer.press('Enter')
    await page.getByText('Notes: 2 (1 system, 1 external)', { exact: false }).waitFor({ timeout: 15_000 })
    await composer.fill('/memory open')
    await composer.press('Enter')
    await page.getByText(`Memory repository: ${identity.repositoryPath}`, { exact: false }).waitFor({ timeout: 15_000 })

    // The sidebar Memory page manages only the current workspace.
    await page.getByRole('button', { name: 'Memory', exact: true }).click()
    const memoryPage = page.getByTestId('memory-page')
    await memoryPage.waitFor({ timeout: 15_000 })
    await memoryPage.getByText('system/style.md', { exact: true }).waitFor()
    await memoryPage.getByText('notes/deploy.md', { exact: true }).waitFor()
    expect(await memoryPage.getByText('2 notes', { exact: true }).count()).toBe(1)
    expect(await memoryPage.getByText(identity.id, { exact: false }).count()).toBe(0)
    expect(tripwire.pageErrors).toEqual([])

    // Model status, recall notice, and durable reflection job controls render from the memory Remote.
    await memoryPage.locator('[data-memory-model]').waitFor({ timeout: 10_000 })
    expect(await memoryPage.locator('[data-memory-model]').getAttribute('data-memory-model-source')).toBe('inherited')
    expect(await memoryPage.locator('[data-memory-model-cost]').count()).toBe(1)
    await memoryPage.locator('[data-memory-notice]').waitFor({ timeout: 10_000 })
    expect(await memoryPage.locator('[data-memory-notice]').getAttribute('data-memory-notice-kind')).toBe('recall-config')
    expect(await memoryPage.locator('[data-memory-notice]').innerText()).toContain('Memory recall is unavailable: Provider "replay" is unavailable')
    expect(await memoryPage.locator('[data-memory-job="parked"]').count()).toBe(2)
    expect(await memoryPage.locator('[data-memory-job="completed"]').count()).toBe(3)
    expect(await memoryPage.locator('[data-memory-job="parked"]').first().innerText()).toContain('Provider "replay" is unavailable')
    expect(await memoryPage.locator('[data-memory-job-id="completed-facts-job"]').innerText()).toContain('Settled turns')
    expect(await memoryPage.locator('[data-memory-job-id="completed-facts-job"] [data-memory-job-kind="facts"]').innerText()).toBe('Facts')
    expect(await memoryPage.locator('[data-memory-job-id="completed-reflect-job"] [data-memory-job-kind="reflection"]').innerText()).toBe('Reflection')
    expect(await memoryPage.locator('[data-memory-job-kind="dream"]').count()).toBe(2)
    await memoryPage.locator('[data-memory-model]').waitFor({ timeout: 10_000 })
    const targetSelect = memoryPage.getByLabel('Reflection session')
    await targetSelect.waitFor({ timeout: 10_000 })
    await targetSelect.selectOption({ label: 'Older session: Earlier deployment review' })
    if (process.env.DSH_MEMORY_EVIDENCE_DIR !== undefined) {
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.screenshot({ path: join(process.env.DSH_MEMORY_EVIDENCE_DIR, 'after-memory-page.png') })
      await page.setViewportSize({ width: 1680, height: 1000 })
    }
    await memoryPage.getByRole('button', { name: 'Dismiss', exact: true }).click()
    await memoryPage.locator('[data-memory-notice]').waitFor({ state: 'detached', timeout: 10_000 })
    await memoryPage.getByRole('button', { name: 'Reflect now', exact: true }).click()
    await memoryPage.getByText(/Reflection queued as/u).waitFor({ timeout: 10_000 })
    await memoryPage.getByRole('button', { name: 'Dream now', exact: true }).click()
    await memoryPage.getByText(/Dream consolidation queued as/u).waitFor({ timeout: 10_000 })
    await memoryPage.getByRole('button', { name: 'Retry', exact: true }).first().click()
    await memoryPage.getByText(/queued for retry/u).waitFor({ timeout: 10_000 })
    expect(tripwire.pageErrors).toEqual([])

    // Search filters the visible list by path and description.
    const search = memoryPage.getByLabel('Search memory notes')
    await search.fill('deploy')
    expect(await memoryPage.getByText('system/style.md', { exact: true }).count()).toBe(0)
    await memoryPage.getByText('notes/deploy.md', { exact: true }).waitFor()
    await memoryPage.getByRole('button', { name: 'Clear search' }).click()
    await memoryPage.getByText('system/style.md', { exact: true }).waitFor()

    // Edit and save as a user commit; the host stores the new content.
    await memoryPage.getByRole('button', { name: /system\/style\.md/u }).click()
    const editor = memoryPage.getByLabel('Note content (Markdown with frontmatter)')
    await editor.waitFor({ timeout: 10_000 })
    expect(await editor.inputValue()).toContain('Use tabs.')
    await editor.fill(memoryNote('Style rules', 'Use tabs, not spaces.'))
    await memoryPage.getByRole('button', { name: 'Save', exact: true }).click()
    await memoryPage.getByText(/Saved at revision/u).waitFor({ timeout: 10_000 })
    expect((await scaffold.ctx.memory.readStored(workspaceDir, 'system/style.md'))?.note.raw)
      .toContain('Use tabs, not spaces.')
    await expect.poll(() => {
      const commits = execFileSync('git', ['log', '--format=%B%x00', '--reverse'], {
        cwd: identity.repositoryPath,
        encoding: 'utf8',
      }).split('\0')
      return commits.filter(text => text.includes('Memory-Writer-Kind: user')).length
    }).toBeGreaterThanOrEqual(3)

    // A concurrent commit after the loaded revision produces a save conflict.
    await scaffold.ctx.memory.write(workspaceDir, {
      path: 'system/style.md',
      content: memoryNote('Style rules', 'External update.'),
    }, { kind: 'user' })
    await editor.fill(memoryNote('Style rules', 'Local conflicting draft.'))
    await memoryPage.getByRole('button', { name: 'Save', exact: true }).click()
    await memoryPage.getByText(/Conflict: memory moved to revision/u).waitFor({ timeout: 10_000 })
    expect(await editor.inputValue()).toContain('Local conflicting draft.')
    expect((await scaffold.ctx.memory.readStored(workspaceDir, 'system/style.md'))?.note.raw)
      .toContain('External update.')
    await memoryPage.getByRole('button', { name: 'Load latest' }).click()
    await expect.poll(() => editor.inputValue(), { timeout: 10_000 }).toContain('External update.')
    expect(await memoryPage.getByText('Unsaved changes', { exact: true }).count()).toBe(0)

    // Confirmed deletion commits and removes the note from the page.
    await memoryPage.getByRole('button', { name: /notes\/deploy\.md/u }).click()
    await memoryPage.getByRole('button', { name: 'Delete', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Delete memory note?' })
    await dialog.waitFor()
    await dialog.getByRole('button', { name: 'Delete note', exact: true }).click()
    await memoryPage.getByText(/Deleted the note at revision/u).waitFor({ timeout: 10_000 })
    await expect.poll(async () => (
      await scaffold.ctx.memory.snapshot(workspaceDir)
    ).notes.map(note => note.path)).toEqual(['system/style.md'])
    expect(style.revision).not.toBe(deploy.revision)
    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings).toEqual([])
  }, 90_000)
})
