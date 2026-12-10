// Web e2e scenario: markdown tables in the message column, deepsuite-chat
// parity. Tables under four columns (and long-cell tables) fill the message
// column and wrap; four-or-more-column tables take their natural width up to
// the width the transcript offers, so a table whose cells can wrap stays
// inside the message column and every table's content starts at the same x.
// Only the cells' 100px readable floors can exceed that width — a
// many-column table like the fourteen-column one — and then the wrapper keeps
// its horizontal scroll.
//
// Only a real engine lays out CSS tables, so the fill/scroll relations, the
// column alignment, arrow-key scrolling, and the zoom/DPR arms are all
// measured in Chromium across viewport stops. The golden records relations
// and booleans, never pixels: absolute widths document the platform, not the
// behavior.
//
// Zero model calls: the transcript is a closed turn assembled through the
// Session API and seeded cold; a stray stream would fail loud with
// NO_ADAPTER.
import { fileURLToPath } from 'node:url'
import type { Browser, Page } from 'playwright'
import { chromium, webkit } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed, onTestFinished } from 'vitest'
import { createMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import {
  SESSION_FORMAT_VERSION,
} from '@deepseek-ai/dsh-session'
import { openSyntheticSession } from './synthetic-session.ts'
import type {} from '@deepseek-ai/dsh-session-title'
import {
  assertFixtureInventory,
  compareOrRefreshGolden,
  launchWebScaffold,
  seedSession,
  watchConsole,
  webSnapshotMode,
  type WebScaffold,
} from './scaffold.ts'
import { newEnglishPage, saveFailureShot } from './support.ts'

const SNAPSHOT_DIR = fileURLToPath(new URL('./expected/markdown-wide-table', import.meta.url))
const GEOMETRY_EXPECTED = fileURLToPath(
  new URL('./expected/markdown-wide-table/geometry.expected.md', import.meta.url),
)
const MODE = webSnapshotMode()
const SEED_ID = 'markdown-wide-table-web-e2e'
/** Painted into the final paragraph; the open barrier waits for it. */
const TAIL_MARKER = 'MWT_TABLES_DONE'

/**
 * First-header-cell markers identify each table without depending on CSS
 * module hashes or DOM order.
 */
const FILL_MARKER = 'MWT_FILL_C1'
const WIDE_MARKER = 'MWT_WIDE_C01'
const LONG_CELL_MARKER = 'MWT_LONGCELL_F1'
const PROSE_MARKER = 'MWT_PROSE_C1'
const SHORT_MARKER = 'MWT_SHORT_C1'
const MARKERS = [FILL_MARKER, WIDE_MARKER, LONG_CELL_MARKER, PROSE_MARKER]
/** Golden-facing names, in {@link MARKERS} order. */
const TABLE_NAMES = ['fill', 'wide', 'long-cell', 'prose']

/**
 * Viewport sweep. The wide stops leave the transcript far wider than the
 * message column, where a wrapping table has room to grow; the narrow stop
 * drops the transcript to the message column itself. The sidebar is collapsed
 * for the whole sweep (see beforeAll), so the transcript width follows the
 * viewport identically on overlay- and classic-scrollbar platforms.
 */
const WIDTHS = [1680, 1100, 640]

/** A sentence long enough that three of them cannot sit unwrapped in the message column. */
const SENTENCE = 'This cell carries one full sentence so the unwrapped table is far wider than the message column.'
/** Unbroken path-like token (no scheme, so GFM does not autolink it and no anchor joins the tab order). */
const LONG_TOKEN = 'workspace/deepseek-harness/packages/client/ui-primitives/src/markdown/render.tsx/'.repeat(3)
const CJK_SENTENCE = '这个单元格包含一段较长的中文说明，用来验证长内容在窄列宽下按最小可读宽度换行而不是把列压缩到无法阅读。'

/** The assistant markdown includes fitting, wrapping, and overflowing tables. */
function tablesMarkdown(): string {
  const wideHeader = [WIDE_MARKER, ...Array.from({ length: 13 }, (_, i) => `C${String(i + 2).padStart(2, '0')}`)]
  const wideRow = (row: number): string[] =>
    Array.from({ length: 14 }, (_, i) => `v${String(row)}${String(i + 1).padStart(2, '0')}`)
  return [
    'Markdown tables exercise the wide-table layout rules.',
    '',
    `| ${SHORT_MARKER} | C2 | C3 | C4 |`,
    '| --- | --- | --- | --- |',
    '| 1 | 2 | 3 | 4 |',
    '| 5 | 6 | 7 | 8 |',
    '',
    'The paragraph after the short table stays in place.',
    '',
    `| ${FILL_MARKER} | Current approach | Proposed approach |`,
    '| --- | --- | --- |',
    `| Rendering | ${SENTENCE} | ${SENTENCE} |`,
    `| Memory | ${SENTENCE} | ${SENTENCE} |`,
    '',
    `| ${wideHeader.join(' | ')} |`,
    `|${' --- |'.repeat(14)}`,
    `| ${wideRow(1).join(' | ')} |`,
    `| ${wideRow(2).join(' | ')} |`,
    '',
    // Four columns whose cells can wrap: the table must fit the message column
    // instead of keeping its natural width.
    `| ${PROSE_MARKER} | Problem | Location | Fix |`,
    '| --- | --- | --- | --- |',
    `| 1 | ${SENTENCE} | \`00015\` background section | ${SENTENCE} |`,
    `| 2 | ${CJK_SENTENCE} | logs/00009 §6 | ${SENTENCE} |`,
    '',
    `| ${LONG_CELL_MARKER} | Value |`,
    '| --- | --- |',
    `| path | ${LONG_TOKEN} |`,
    `| 说明 | ${CJK_SENTENCE} |`,
    '',
    TAIL_MARKER,
  ].join('\n')
}

/** Build one closed session fixture carrying the tables. */
async function wideTableFixture(): Promise<string> {
  await using fixture = await openSyntheticSession('markdown-wide-table-source')
  const { session } = fixture
  const eventTimeOrigin = new Date().setHours(12, 0, 0, 0)
  session.append('turn/start', { turn: 1 })
  const user = session.append('user/message', createUserMessage({
    content: [{ type: 'text', text: 'Show the wide-table layout scenarios.' }],
    source: { kind: 'user' },
  }), { surfaceOp: 'append' })
  session.append('session/title', {
    title: 'Markdown wide tables',
    messageSeqs: [user.seq],
    source: { kind: 'fallback' },
  })
  session.append('step/start', { turn: 1, step: 1 })
  session.append('assistant/message', {
    stream: [],
    turn: 1,
    step: 1,
    message: createMessage({
      role: 'assistant',
      content: [{ type: 'text', text: tablesMarkdown() }],
      source: { kind: 'model', provider: 'fixture', model: 'fixture' },
    }),
  }, { surfaceOp: 'append' })
  session.append('step/end', { turn: 1, step: 1 })
  session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
  const header = {
    type: 'session',
    version: SESSION_FORMAT_VERSION,
    id: '{{sessionId}}',
    createdAt: 0,
    cwd: '{{cwd}}',
    isSeeded: false,
    delegationDepth: 0,
  }
  return [
    JSON.stringify(header),
    // Spaced event times, as the sibling markdown fixtures pin them.
    ...session.snapshotEvents().map(event => JSON.stringify({
      ...event,
      time: eventTimeOrigin + event.seq * 1_000,
    })),
    '',
  ].join('\n')
}

/** One table's layout relations at the current viewport. */
interface TableReading {
  /** Identifying first-header-cell marker. */
  marker: string
  /** `scrollWidth - clientWidth` of the wrapper: the residual horizontal scroll. */
  overflow: number
  /** Wrapper content width. */
  clientWidth: number
  /** Rendered wrapper height; wrapping shows up as growth when the column narrows. */
  height: number
  /** Renderer marked the table with the `md-table-wide` hook. */
  wideHook: boolean
  /** The table's own left x, for the column-alignment relation. */
  tableLeft: number
}

/** Read all three tables' relations in one pass. */
function readTables(page: Page): Promise<TableReading[]> {
  return page.evaluate((markers) => {
    const wrappers = [...document.querySelectorAll<HTMLElement>('[class*="tableScroll"]')]
    return markers.map((marker) => {
      const wrapper = wrappers.find(candidate => candidate.textContent?.includes(marker) ?? false)
      if (wrapper === undefined) throw new Error(`table wrapper ${marker} not rendered`)
      const table = wrapper.querySelector('table')
      if (table === null) throw new Error(`table ${marker} not rendered`)
      return {
        marker,
        overflow: wrapper.scrollWidth - wrapper.clientWidth,
        clientWidth: wrapper.clientWidth,
        height: wrapper.getBoundingClientRect().height,
        wideHook: wrapper.classList.contains('md-table-wide'),
        tableLeft: table.getBoundingClientRect().left,
      }
    })
  }, MARKERS)
}

/** A sweep stop: the three tables' readings at one viewport width. */
interface TableStop {
  width: number
  tables: TableReading[]
}

/**
 * Wait for collapsed columns, completed grid transitions, and the
 * ConversationRoot ResizeObserver's width publication before measuring tables.
 * @param target - the page whose frame to read.
 */
async function awaitTableLayout(target: Page): Promise<void> {
  await target.evaluate(async () => { await document.fonts.ready })
  await target.waitForFunction(() => {
    const element = document.querySelector('[data-sidebar-collapsed][data-rightbar-collapsed]')
    if (element === null) return false
    const tracks = getComputedStyle(element).gridTemplateColumns.split(' ').map(Number.parseFloat)
    const body = element.querySelector<HTMLElement>('div[data-phase] [data-conversation-content]')
    // Desktop retains the rail; the mobile drawer leaves the whole width to the transcript.
    return tracks[0] === (element.hasAttribute('data-sidebar-drawer') ? 0 : 56) && tracks.at(-1) === 0
      && element.getAnimations().every(animation =>
        animation.playState === 'finished' || animation.playState === 'idle')
      && body !== null
      && body.style.getPropertyValue('--dsh-conversation-column-width') === `${String(body.offsetWidth)}px`
  }, undefined, { timeout: 10_000 })
}

/**
 * Render the golden body: relations only. `fills` is the claim that the table
 * needs no horizontal scroll (its cells wrap inside the column), and
 * `scrolls` the many-column fallback. The fill table is by construction
 * exactly the message column's width, which the alignment relation compares
 * every other table against.
 * @param stops - the measured stops, in sweep order.
 * @param wrapTighter - per table name, whether the block grew taller at the
 * narrowest stop than at the widest (the proof wrapping engaged).
 * @returns the golden body, without a trailing newline.
 */
function renderGeometry(stops: TableStop[], wrapTighter: Map<string, boolean>): string {
  return [
    '# Markdown wide-table relations',
    '',
    '| viewport | table | fills the column | scrolls |',
    '| --- | --- | --- | --- |',
    ...stops.flatMap(stop => stop.tables.map((table, index) =>
      `| ${String(stop.width)}px | ${TABLE_NAMES[index]} | ${String(table.overflow <= 1)} `
      + `| ${String(table.overflow > 1)} |`,
    )),
    '',
    'Wrap-first engagement (taller at the narrowest stop than at the widest):',
    '',
    ...[...wrapTighter.entries()].map(([name, tighter]) => `- ${name}: ${String(tighter)}`),
  ].join('\n')
}

describe('web e2e: markdown tables wrap inside the column and scroll only when they cannot', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>

  beforeAll(async () => {
    scaffold = await launchWebScaffold({})
    await seedSession(scaffold, await wideTableFixture(), SEED_ID)
    // The geometry assertions include the space occupied by native scrollbars.
    browser = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] })
    page = await newEnglishPage(browser)
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    const groupRow = page.locator('[role="treeitem"]').first()
    await groupRow.waitFor({ timeout: 15_000 })
    await groupRow.click()
    const sessionRow = page.locator('[role="treeitem"]').nth(1)
    await sessionRow.waitFor({ timeout: 10_000 })
    await sessionRow.click()
    await page.getByText(TAIL_MARKER, { exact: true }).waitFor({ timeout: 15_000 })
    // Collapse the sidebar and keep the right column at its rail for the whole
    // sweep: classic-scrollbar platforms (Linux CI) lose ~15px of layout
    // width, which shifts how much of a narrow viewport the panes leave the
    // transcript and lands the narrow stop's readings far from the macOS
    // ones — and an expanded right column moves the message column's width
    // axis, which the alignment relation reads. With both out of the equation
    // the transcript follows the viewport identically on every platform,
    // which is what keeps one committed golden true for all lanes.
    await page.getByRole('button', { name: 'Collapse sidebar', exact: true }).click()
    await awaitTableLayout(page)
  }, 180_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
  })

  /**
   * Resize to a viewport and read the tables once layout settles (the frame
   * eases its column tracks, so a read straight after a resize can catch a
   * mid-transition width).
   * @param width - viewport width to settle at.
   * @returns the three tables' readings at that width.
   */
  const settleAt = async (width: number): Promise<TableReading[]> => {
    await page.setViewportSize({ width, height: 900 })
    await awaitTableLayout(page)
    return readTables(page)
  }

  /** Sweep once; every assertion reads the same measurement. */
  let swept: Promise<TableStop[]> | undefined
  const sweep = (): Promise<TableStop[]> => {
    swept ??= (async () => {
      const stops: TableStop[] = []
      for (const width of WIDTHS) stops.push({ width, tables: await settleAt(width) })
      return stops
    })()
    return swept
  }

  it('wraps tables inside the message column, scrolling only the ones whose columns cannot fit', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-markdown-wide-table'))
    const stops = await sweep()
    for (const stop of stops) {
      const [fill, wide, longCell, prose] = stop.tables
      // #520: an ordinary wide table fills the message column and wraps…
      expect(fill!.overflow, `fill viewport ${String(stop.width)}`).toBeLessThanOrEqual(1)
      // …a long unbroken token and long CJK prose wrap instead of forcing a scroll…
      expect(longCell!.overflow, `long-cell viewport ${String(stop.width)}`).toBeLessThanOrEqual(1)
      // …a four-column table whose cells can wrap does the same instead of
      // keeping its natural width and running past the column…
      expect(prose!.overflow, `prose viewport ${String(stop.width)}`).toBeLessThanOrEqual(1)
      // …and only a many-column table, whose 100px readable floors add up to
      // more than the column, keeps the horizontal scroll fallback.
      expect(wide!.overflow, `wide viewport ${String(stop.width)}`).toBeGreaterThan(1)
      // The hook is column-count static, present at every stop.
      expect(wide!.wideHook).toBe(true)
      expect(prose!.wideHook).toBe(true)
      expect(fill!.wideHook).toBe(false)
      expect(longCell!.wideHook).toBe(false)
      // Every table's content starts on the message column's left edge: no
      // table reaches the transcript edges on its own.
      for (const table of stop.tables) {
        expect(Math.abs(table.tableLeft - fill!.tableLeft), `${table.marker} alignment at ${String(stop.width)}`)
          .toBeLessThan(1.5)
      }
    }
    // Wrap-first engaged for real: the filling tables grow taller as the
    // column narrows (the wide table only scrolls, so it is exempt).
    const widest = stops[0]!
    const narrowest = stops[stops.length - 1]!
    expect(narrowest.tables[0]!.height).toBeGreaterThan(widest.tables[0]!.height)
    expect(narrowest.tables[2]!.height).toBeGreaterThan(widest.tables[2]!.height)
    expect(narrowest.tables[3]!.height).toBeGreaterThan(widest.tables[3]!.height)
    expect(tripwire.pageErrors).toEqual([])
  }, 120_000)

  it('keeps the wide table keyboard-scrollable', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-markdown-wide-table-keyboard'))
    await sweep()
    await settleAt(1680)
    const wide = page.locator('[class*="tableScroll"]', { hasText: WIDE_MARKER })
    // Chromium makes scrollable containers keyboard-focusable by default;
    // arrow keys then scroll the focused wrapper.
    await wide.focus()
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => wide.evaluate(element => element.scrollLeft), { timeout: 5_000 })
      .toBeGreaterThan(0)
    expect(tripwire.pageErrors).toEqual([])
  }, 120_000)

  it.each(['chromium', 'webkit'] as const)('keeps wide tables horizontally scrollable without hover in %s', async (engine) => {
    const touchBrowser = await ({ chromium, webkit })[engine].launch()
    onTestFinished(() => touchBrowser.close())
    // Mobile WebKit has no wheel driver; touch emulation also disables hover in its desktop viewport.
    const context = await touchBrowser.newContext({
      viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: engine === 'chromium', locale: 'en-US',
    })
    const touchPage = await context.newPage()
    const touchConsole = watchConsole(touchPage)
    onTestFailed(() => saveFailureShot(touchPage, `markdown-wide-table-touch-${engine}`))
    await touchPage.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    const group = touchPage.getByRole('treeitem').first()
    await touchPage.getByRole('button', { name: 'Open sidebar', exact: true }).first().click()
    await group.click()
    await touchPage.getByRole('treeitem').filter({ hasText: 'Markdown wide tables' }).click()
    await touchPage.getByText(TAIL_MARKER, { exact: true }).waitFor()
    expect(await touchPage.evaluate(() => matchMedia('(hover: hover)').matches)).toBe(false)
    const wide = touchPage.locator('[class*="tableScroll"]', { hasText: WIDE_MARKER })
    await wide.scrollIntoViewIfNeeded()
    expect(await wide.evaluate(element => ({
      overflow: getComputedStyle(element).overflowX,
      overflowing: element.scrollWidth > element.clientWidth,
      focused: element.matches(':focus-visible'),
    }))).toEqual({ overflow: 'auto', overflowing: true, focused: false })
    const box = await wide.boundingBox()
    if (box === null) throw new Error('Wide table is not visible')
    // A wheel input must scroll the native overflow container without hover or focus.
    // Assigning scrollLeft would also work with overflow:hidden and miss this regression.
    await touchPage.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await touchPage.mouse.wheel(5_000, 0)
    await expect.poll(() => wide.evaluate(element => element.scrollLeft)).toBeGreaterThan(0)
    await expect.poll(() => wide.evaluate((element) => {
      const last = element.querySelector('thead th:last-child')!
      return last.getBoundingClientRect().right <= element.getBoundingClientRect().right + 1
    })).toBe(true)
    expect(touchConsole.pageErrors).toEqual([])
  })

  it('reveals the wide table scrollbar on hover only', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-markdown-wide-table-scrollbar'))
    await sweep()
    await settleAt(1680)
    const wide = page.locator('[class*="tableScroll"]', { hasText: WIDE_MARKER })
    // Chromium never repaints state-conditioned scrollbar STYLES, so the
    // hover reveal toggles overflow-x itself; the resting padding matches
    // the bar height so the swap does not move anything below. Both are
    // ordinary properties whose computed values follow :hover.
    const overflowState = () => wide.evaluate(element => [
      getComputedStyle(element).overflowX,
      getComputedStyle(element).paddingBottom,
    ].join(' '))
    // Park the pointer away and drop focus: the keyboard case above leaves
    // the wrapper focused, and focus-visible also reveals the bar.
    await page.mouse.move(4, 4)
    await wide.evaluate((element) => { element.blur() })
    await expect.poll(overflowState, { timeout: 5_000 }).toBe('hidden 5px')
    // Resting hidden overflow keeps the scroll position reachable and intact.
    expect(await wide.evaluate(element => element.scrollLeft)).toBeGreaterThanOrEqual(0)
    await wide.hover()
    await expect.poll(overflowState, { timeout: 5_000 }).toBe('scroll 0px')
    // Pointer leaves: the bar rests hidden again.
    await page.mouse.move(4, 4)
    await expect.poll(overflowState, { timeout: 5_000 }).toBe('hidden 5px')
    expect(tripwire.pageErrors).toEqual([])
  }, 120_000)

  it('keeps a fitting wide table and its following paragraph stationary during interaction', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-markdown-short-table-height'))
    await settleAt(1680)
    const short = page.locator('[class*="tableScroll"]', { hasText: SHORT_MARKER })
    await short.evaluate((element) => { element.scrollIntoView({ block: 'center', behavior: 'instant' }) })
    await page.mouse.move(4, 4)
    await short.evaluate((element) => { element.blur() })
    expect(await short.evaluate(element => element.classList.contains('md-table-wide'))).toBe(true)
    expect(await short.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
    const position = () => short.evaluate((element) => {
      const following = element.nextElementSibling
      if (following === null) throw new Error('short table has no following paragraph')
      return {
        height: element.getBoundingClientRect().height,
        followingTop: following.getBoundingClientRect().top,
      }
    })
    const resting = await position()
    await short.hover()
    await expect.poll(position).toEqual(resting)
    await page.mouse.move(4, 4)
    await short.focus()
    expect(await short.evaluate(element => document.activeElement === element)).toBe(true)
    await expect.poll(position).toEqual(resting)
    await short.evaluate((element) => { element.blur() })
    await expect.poll(position).toEqual(resting)
    expect(tripwire.pageErrors).toEqual([])
  }, 120_000)

  it('keeps the transcript gutter free of table content', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-markdown-width-handle-hit'))
    await settleAt(1680)
    const hitAtHandle = async (marker: string) => {
      const wrapper = page.locator('[class*="tableScroll"]', { hasText: marker })
      await wrapper.evaluate((element) => { element.scrollIntoView({ block: 'center', behavior: 'instant' }) })
      return await page.evaluate((tableMarker) => {
        const handle = document.querySelector<HTMLElement>('[data-width-handle="right"]')
        const wrapper = [...document.querySelectorAll<HTMLElement>('[class*="tableScroll"]')]
          .find(candidate => candidate.textContent?.includes(tableMarker) ?? false)
        const table = wrapper?.querySelector('table') ?? null
        if (handle === null || table === null) throw new Error(`missing hit-test geometry for ${tableMarker}`)
        const handleRect = handle.getBoundingClientRect()
        const tableRect = table.getBoundingClientRect()
        const x = handleRect.left + handleRect.width / 2
        const y = tableRect.top + tableRect.height / 2
        const hit = document.elementFromPoint(x, y)
        return {
          hitTable: hit !== null && table.contains(hit),
          hitHandle: hit !== null && handle.contains(hit),
        }
      }, marker)
    }

    // No table reaches the resize strip beside the message column — a
    // many-column table clips inside its own wrapper — so the handle stays the
    // pointer target next to every table.
    expect(await hitAtHandle(WIDE_MARKER)).toEqual({ hitTable: false, hitHandle: true })
    expect(await hitAtHandle(SHORT_MARKER)).toEqual({ hitTable: false, hitHandle: true })
    expect(tripwire.pageErrors).toEqual([])
  }, 120_000)

  it('keeps the fill/scroll relations under page zoom', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-markdown-wide-table-zoom'))
    await sweep()
    await settleAt(1100)
    try {
      await page.evaluate(() => { document.documentElement.style.zoom = '1.25' })
      await expect.poll(async () => {
        const [fill, wide, longCell, prose] = await readTables(page)
        return fill!.overflow <= 1 && longCell!.overflow <= 1 && prose!.overflow <= 1 && wide!.overflow > 1
      }, { timeout: 10_000 }).toBe(true)
    } finally {
      await page.evaluate(() => { document.documentElement.style.zoom = '' })
    }
    expect(tripwire.pageErrors).toEqual([])
  }, 120_000)

  it('reports the same relations on a high-DPI page', async () => {
    const hidpiPage = await browser.newPage({
      viewport: { width: 1100, height: 900 },
      deviceScaleFactor: 2,
      locale: 'en-US',
    })
    const hidpiTripwire = watchConsole(hidpiPage)
    try {
      onTestFailed(() => saveFailureShot(hidpiPage, 'web-e2e-markdown-wide-table-hidpi'))
      await hidpiPage.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
      await hidpiPage.waitForSelector('[class*="frame"]', { timeout: 30_000 })
      const groupRow = hidpiPage.locator('[role="treeitem"]').first()
      await groupRow.waitFor({ timeout: 15_000 })
      await groupRow.click()
      const sessionRow = hidpiPage.locator('[role="treeitem"]').nth(1)
      await sessionRow.waitFor({ timeout: 10_000 })
      await sessionRow.click()
      await hidpiPage.getByText(TAIL_MARKER, { exact: true }).waitFor({ timeout: 15_000 })
      await hidpiPage.getByRole('button', { name: 'Collapse sidebar', exact: true }).click()
      await awaitTableLayout(hidpiPage)
      const readings = await readTables(hidpiPage)
      const baseline = (await sweep()).find(stop => stop.width === 1100)!
      const relations = (tables: TableReading[]) => tables.map(table => ({
        marker: table.marker,
        fills: table.overflow <= 1,
        aligned: Math.abs(table.tableLeft - tables[0]!.tableLeft) < 1.5,
        wideHook: table.wideHook,
      }))
      expect(relations(readings)).toEqual(relations(baseline.tables))
      expect(hidpiTripwire.pageErrors).toEqual([])
    } finally {
      await hidpiPage.close()
    }
  }, 120_000)

  it('matches the committed geometry golden', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-markdown-wide-table-golden'))
    const stops = await sweep()
    const widest = stops[0]!
    const narrowest = stops[stops.length - 1]!
    const wrapTighter = new Map<string, boolean>([
      ['fill', narrowest.tables[0]!.height > widest.tables[0]!.height],
      ['long-cell', narrowest.tables[2]!.height > widest.tables[2]!.height],
      ['prose', narrowest.tables[3]!.height > widest.tables[3]!.height],
    ])
    await compareOrRefreshGolden(GEOMETRY_EXPECTED, renderGeometry(stops, wrapTighter), MODE)
    expect(tripwire.pageErrors).toEqual([])
  }, 120_000)

  it('commits exactly the fixtures it reads', async () => {
    // No model calls, so no replay log: the golden is the whole inventory.
    await assertFixtureInventory(SNAPSHOT_DIR, ['geometry.expected.md'])
  })

  it.skipIf(MODE === 'record')('issued zero model calls and stayed clean', () => {
    expect(tripwire.warnings).toEqual([])
    expect(tripwire.pageErrors).toEqual([])
  })
})
