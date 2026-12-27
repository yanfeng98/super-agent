// Web e2e scenario: edit a middle sent message in place from the Chat view.
// The seeded three-turn Session is rewritten through the real Host command and
// JSONL backend, a replayed model answer continues from the corrected Turn,
// and the browser keeps the same sidebar row while showing exactly one edited
// bubble, one new Turn, and a cleared search index for the discarded content.
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Browser, Page, Request as BrowserRequest } from 'playwright'
import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import type { StreamChunk } from '@deepseek-ai/dsh-llm'
import type { ReplayOverrideDoc } from '@deepseek-ai/dsh-llm-replay'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { brandString } from '@deepseek-ai/dsh-brand'
import {
  launchWebScaffold, parseSeedFixture, renderSeedFixture, seedSession, watchConsole, webSnapshotMode,
  type WebScaffold,
} from './scaffold.ts'
import { newEnglishPage, pinBrowserClock, pinHostClock, saveFailureShot, WEB_FIXTURE_TIME, writeComposerDraft } from './support.ts'

const MODE = webSnapshotMode()
const SEED_ID = brandString<SessionId>('in-place-edit-web-e2e')
const FIRST_QUESTION = 'FIRST QUESTION stays in the conversation'
const MIDDLE_QUESTION = 'MIDDLE QUESTION is replaced in place'
const MIDDLE_ANSWER = 'MIDDLE ANSWER is discarded'
const LATER_QUESTION = 'LATER QUESTION must disappear'
const LATER_ANSWER = 'LATER ANSWER must disappear'
const CORRECTED_QUESTION = 'CORRECTED QUESTION replaces the middle'
const CORRECTED_ANSWER = 'CORRECTED ANSWER'
const STALE_DRAFT = 'STALE DRAFT must stay unsent'

function replyChunks(text: string): StreamChunk[] {
  return [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text },
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'usage', usage: { inputTokens: 16, outputTokens: 4 } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]
}

/** Three editable completed Turns; each Turn carries the inbox admission the Host validates. */
function seededConversation(): string {
  let seq = 0
  let time = WEB_FIXTURE_TIME
  const at = (event: Record<string, unknown>): Record<string, unknown> & { seq: number; time: number } => ({
    ...event, seq: seq++, time: time++,
  })
  const turns = [
    { turn: 1, messageToken: '{{message:10}}', assistantToken: '{{message:11}}', user: FIRST_QUESTION, answer: 'FIRST ANSWER', reason: 'initial' },
    { turn: 2, messageToken: '{{message:12}}', assistantToken: '{{message:13}}', user: MIDDLE_QUESTION, answer: MIDDLE_ANSWER, reason: 'resume' },
    { turn: 3, messageToken: '{{message:14}}', assistantToken: '{{message:15}}', user: LATER_QUESTION, answer: LATER_ANSWER, reason: 'resume' },
  ] as const
  const events: Array<Record<string, unknown> & { seq: number; time: number }> = []
  for (const turn of turns) {
    const message = {
      content: [{ type: 'text', text: turn.user }],
      source: { kind: 'user' },
      role: 'user',
      id: turn.messageToken,
    }
    events.push(at({
      type: 'agent/inbox/spliced',
      data: { target: 'next-turn', start: 0, inserted: [message] },
    }))
    events.push(at({ type: 'turn/start', data: { turn: turn.turn } }))
    events.push(at({
      type: 'agent/inbox/spliced',
      data: { target: 'next-turn', start: 0, removedCount: 1, inserted: [] },
    }))
    events.push(at({ type: 'step/start', data: { turn: turn.turn, step: 1 } }))
    events.push(at({
      type: 'user/message',
      surfaceOp: 'append',
      data: message,
    }))
    if (turn.turn === 1) {
      events.push(at({
        type: 'session/title',
        data: { title: 'Original title', messageSeqs: [seq - 1], source: { kind: 'fallback' } },
      }))
    }
    events.push(at({
      type: 'request/header',
      data: {
        header: {
          config: { provider: 'deepseek-official', model: 'deepseek-v4-flash' },
        },
        reason: turn.reason,
      },
    }))
    events.push(at({
      type: 'assistant/message',
      surfaceOp: 'append',
      data: {
        turn: turn.turn,
        step: 1,
        message: {
          role: 'assistant',
          content: [{ type: 'text', text: turn.answer }],
          source: { kind: 'model', provider: 'deepseek-official', model: 'deepseek-v4-flash' },
          id: turn.assistantToken,
        },
        stream: [
          { type: 'chunk', time: 0, chunk: { type: 'block-start', index: 0, blockType: 'text' } },
          { type: 'text-chunks', time0: 0, index: 0, dt: [], texts: [turn.answer] },
          { type: 'chunk', time: 0, chunk: { type: 'block-end', index: 0, block: { type: 'text', text: turn.answer } } },
          { type: 'chunk', time: 0, chunk: { type: 'finish', reason: { kind: 'stop' } } },
        ],
      },
    }))
    events.push(at({ type: 'step/end', data: { turn: turn.turn, step: 1 } }))
    events.push(at({ type: 'turn/end', data: { turn: turn.turn, reason: { kind: 'completed' } } }))
  }
  const header = '{"version":3,"isSeeded":false,"createdAt":0,"cwd":"{{cwd}}","delegationDepth":0,"type":"session","id":"{{session:1}}"}'
  return renderSeedFixture(header, events)
}

describe('web e2e: in-place message edit from the Chat view', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let replayDir: string
  let hostClock: ReturnType<typeof pinHostClock> | undefined
  let tripwire: ReturnType<typeof watchConsole>

  beforeAll(async () => {
    replayDir = await mkdtemp(join(tmpdir(), 'dsh-in-place-edit-'))
    const replayOverride = join(replayDir, 'replay.override.json')
    const override: ReplayOverrideDoc = [{ kind: 'chunks', chunks: replyChunks(CORRECTED_ANSWER) }]
    await writeFile(replayOverride, JSON.stringify(override))
    scaffold = await launchWebScaffold({
      replayFixture: join(replayDir, 'override-only.jsonl'),
      replayOverride,
    })
    const raw = seededConversation()
    expect(parseSeedFixture(raw).events.filter(event => event.type === 'turn/start')).toHaveLength(3)
    await seedSession(scaffold, raw, SEED_ID, undefined, { createdAt: WEB_FIXTURE_TIME - 90_000 })
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    hostClock = pinHostClock()
    await pinBrowserClock(page)
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
  }, 120_000)

  afterAll(async () => {
    try {
      await browser?.close()
      await scaffold?.close()
    } finally {
      hostClock?.mockRestore()
      if (replayDir !== undefined) await rm(replayDir, { recursive: true, force: true })
    }
  })

  async function searchSessions(query: string): Promise<readonly SessionId[]> {
    const ids: SessionId[] = []
    for await (const frame of scaffold.ctx.sessionController.searchStream({ query }, new AbortController().signal)) {
      if (frame.type === 'matches') ids.push(...frame.items.map(item => item.sessionId))
    }
    return ids
  }

  it.skipIf(MODE === 'record')('replaces the middle message in place and keeps one row, one bubble, and one new Turn', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-in-place-message-edit'))
    const groupRow = page.locator('[role="treeitem"]').first()
    await groupRow.waitFor({ timeout: 15_000 })
    if (await groupRow.getAttribute('aria-expanded') === 'false') await groupRow.click()
    const sessionRow = page.locator(`[data-row-key="session:${SEED_ID}"]`)
    await sessionRow.waitFor({ timeout: 10_000 })
    await sessionRow.click()
    await expect.poll(() => page.getByText(FIRST_QUESTION, { exact: true }).count(), { timeout: 15_000 }).toBe(1)
    await expect.poll(() => page.getByText(MIDDLE_QUESTION, { exact: true }).count(), { timeout: 15_000 }).toBe(1)
    await expect.poll(() => page.getByText(LATER_QUESTION, { exact: true }).count(), { timeout: 15_000 }).toBe(1)
    await expect.poll(() => page.getByText(LATER_ANSWER, { exact: true }).count(), { timeout: 15_000 }).toBe(1)
    expect(await sessionRow.textContent()).toContain('Original title')
    const rowsBefore = await page.locator('[role="treeitem"]').count()
    // Prime the full-text index with the later message that the edit discards.
    await expect.poll(() => searchSessions(LATER_QUESTION), { timeout: 15_000 }).toContain(SEED_ID)

    // A second connected client views the same Session with an unsent draft.
    const otherPage = await newEnglishPage(browser)
    await pinBrowserClock(otherPage)
    const otherTripwire = watchConsole(otherPage)
    onTestFailed(() => { void saveFailureShot(otherPage, 'web-e2e-in-place-edit-other-client') })
    const otherPrompts: string[] = []
    const trackOtherPrompt = (request: BrowserRequest): void => {
      if (new URL(request.url()).pathname === '/api/session/prompt') otherPrompts.push(request.url())
    }
    await otherPage.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await otherPage.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    const otherGroupRow = otherPage.locator('[role="treeitem"]').first()
    await otherGroupRow.waitFor({ timeout: 15_000 })
    if (await otherGroupRow.getAttribute('aria-expanded') === 'false') await otherGroupRow.click()
    const otherSessionRow = otherPage.locator(`[data-row-key="session:${SEED_ID}"]`)
    await otherSessionRow.waitFor({ timeout: 10_000 })
    await otherSessionRow.click()
    await expect.poll(() => otherPage.getByText(MIDDLE_QUESTION, { exact: true }).count(), { timeout: 15_000 }).toBe(1)
    await expect.poll(() => otherPage.getByText(LATER_QUESTION, { exact: true }).count(), { timeout: 15_000 }).toBe(1)
    const otherComposer = otherPage.locator('[data-composer-input][contenteditable="true"]').last()
    await writeComposerDraft(otherPage, otherComposer, STALE_DRAFT)
    otherPage.on('request', trackOtherPrompt)

    const requests: string[] = []
    const track = (request: BrowserRequest): void => {
      const path = new URL(request.url()).pathname
      if (path === '/api/session/edit' || path === '/api/session/fork' || path === '/api/session/create') requests.push(path)
    }
    page.on('request', track)
    try {
      await page.getByRole('button', { name: 'Edit and resend', exact: true }).nth(1).click()
      const dialog = page.getByRole('dialog', { name: 'Edit and resend', exact: true })
      await dialog.waitFor({ timeout: 10_000 })
      const warning = await dialog.textContent()
      expect(warning).toContain('permanently deleted from the record and from search and cannot be undone')
      const editor = dialog.getByRole('textbox', { name: 'Message text', exact: true })
      await editor.fill(CORRECTED_QUESTION)
      const settled = scaffold.whenTurnSettled(30_000)
      await dialog.getByRole('button', { name: 'Resend', exact: true }).click()
      await settled
      await expect.poll(() => dialog.count(), { timeout: 15_000 }).toBe(0)
    } finally {
      page.off('request', track)
    }
    // The other client reloads the rewritten Session through its notification.
    await expect.poll(() => otherPage.getByText(CORRECTED_QUESTION, { exact: true }).count(), { timeout: 15_000 }).toBe(1)
    await expect.poll(() => otherPage.getByText(CORRECTED_ANSWER, { exact: true }).count(), { timeout: 15_000 }).toBe(1)
    await expect.poll(() => otherPage.getByText(FIRST_QUESTION, { exact: true }).count(), { timeout: 15_000 }).toBe(1)
    expect(await otherPage.getByText(MIDDLE_QUESTION, { exact: true }).count()).toBe(0)
    expect(await otherPage.getByText(MIDDLE_ANSWER, { exact: true }).count()).toBe(0)
    expect(await otherPage.getByText(LATER_QUESTION, { exact: true }).count()).toBe(0)
    expect(await otherPage.getByText(LATER_ANSWER, { exact: true }).count()).toBe(0)
    // The reload keeps the unsent local draft and never submits it against the rewrite.
    await expect.poll(() => otherComposer.textContent(), { timeout: 15_000 }).toContain(STALE_DRAFT)
    expect(otherPrompts).toEqual([])
    expect(otherTripwire.pageErrors).toEqual([])
    otherPage.off('request', trackOtherPrompt)
    await otherPage.close()

    // The same Session row, title, and workspace position remain; nothing forked or created.
    expect(requests).toEqual(['/api/session/edit'])
    expect(await page.locator('[role="treeitem"]').count()).toBe(rowsBefore)
    expect(await sessionRow.count()).toBe(1)
    expect(await sessionRow.getAttribute('aria-selected')).toBe('true')
    expect(await sessionRow.textContent()).toContain('Original title')

    // Only the retained first Turn and the corrected Turn remain, each rendered once.
    await expect.poll(() => page.getByText(CORRECTED_QUESTION, { exact: true }).count(), { timeout: 15_000 }).toBe(1)
    await expect.poll(() => page.getByText(CORRECTED_ANSWER, { exact: true }).count(), { timeout: 15_000 }).toBe(1)
    await expect.poll(() => page.getByText(FIRST_QUESTION, { exact: true }).count(), { timeout: 15_000 }).toBe(1)
    expect(await page.getByText(MIDDLE_QUESTION, { exact: true }).count()).toBe(0)
    expect(await page.getByText(MIDDLE_ANSWER, { exact: true }).count()).toBe(0)
    expect(await page.getByText(LATER_QUESTION, { exact: true }).count()).toBe(0)
    expect(await page.getByText(LATER_ANSWER, { exact: true }).count()).toBe(0)

    // The stored log carries one corrected user message and one replacement Turn.
    const stored = await scaffold.ctx.sessionQuery.readSession(SEED_ID)
    const userTexts = stored.events.flatMap((event) => {
      if (event.type !== 'user/message' || event.surfaceOp !== 'append' || event.data.source.kind !== 'user') return []
      return event.data.content.map(block => block.type === 'text' ? block.text : '')
    })
    expect(userTexts).toEqual([FIRST_QUESTION, CORRECTED_QUESTION])
    expect(stored.events.flatMap(event => event.type === 'turn/start' ? [event.data.turn] : [])).toEqual([1, 2])
    const assistantTexts = stored.events.flatMap((event) => {
      if (event.type !== 'assistant/message') return []
      return event.data.message.content.flatMap(block => block.type === 'text' ? [block.text] : [])
    })
    expect(assistantTexts).toEqual(['FIRST ANSWER', CORRECTED_ANSWER])
    // The discarded text left the search index while the corrected text is searchable.
    await expect.poll(() => searchSessions(LATER_QUESTION), { timeout: 15_000 }).not.toContain(SEED_ID)
    await expect.poll(() => searchSessions(MIDDLE_QUESTION), { timeout: 15_000 }).not.toContain(SEED_ID)
    await expect.poll(() => searchSessions(CORRECTED_QUESTION), { timeout: 15_000 }).toContain(SEED_ID)
    expect(tripwire.pageErrors).toEqual([])
  }, 90_000)
})
