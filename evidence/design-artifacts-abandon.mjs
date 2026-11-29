// Drive the abandoned side of the design-artifact evidence: one confirmed term written before the person stops the
// design Ticket, so the worktree keeps a partial artifact. The instance and state directory are supplied from outside.
// Usage: node evidence/design-artifacts-abandon.mjs <web-url?token=...> <outDir> <stateFile>
import playwright from '../node_modules/.pnpm/playwright@1.61.1/node_modules/playwright/index.js'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
const { chromium } = playwright
const [url, out, stateFile, workRoot, previousText] = process.argv.slice(2)
if (!url || !out || !stateFile || !workRoot) throw new Error('usage: node evidence/design-artifacts-abandon.mjs <url> <outDir> <stateFile> <workRoot> [previousIdsJson]')
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const log = (...args) => console.log(new Date().toISOString(), ...args)
const api = async path => page.evaluate(async p => {
  const response = await fetch(`/orchestrator/api/${p}`, { headers: { 'x-orchestrator-request': '1' } })
  return { status: response.status, body: await response.json() }
}, path)
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
async function dismiss() {
  const add = page.getByRole('button', { name: /Add API Key|添加 API Key/ })
  if (await add.count()) { await add.click(); await wait(700) }
  const later = page.getByRole('button', { name: /Configure later|稍后配置/ })
  if (await later.count()) { await later.click(); await wait(1200) }
  for (let i = 0; i < 8; i += 1) { if (!(await page.locator('body').innerText()).includes('Skip ▸')) break; await page.keyboard.press('Space'); await wait(800) }
  for (let i = 0; i < 8; i += 1) { const cont = page.getByRole('button', { name: /^(Continue|继续)$/ }).first(); if (!await cont.count() || !await cont.isEnabled().catch(() => false)) break; await cont.click(); await wait(500) }
  for (let i = 0; i < 3; i += 1) { await page.keyboard.press('Escape'); await wait(400) }
  await wait(1000)
}
async function openMain() {
  await dismiss()
  await page.getByText('Superagent', { exact: true }).first().click(); await wait(1500)
  const open = page.getByRole('button', { name: /Open main Session|打开主 Session/ }).first()
  if (await open.count()) { await open.click(); await wait(3000) }
  let composer = page.locator('[data-composer-input]').last()
  await composer.waitFor({ timeout: 30_000 })
  if (await composer.getAttribute('data-placeholder') === 'Choose a workspace to start') {
    await composer.click(); await wait(800)
    const item = page.getByRole('menuitem', { name: 'superagent', exact: true })
    if (await item.count()) { await item.click(); await wait(2500) }
  }
  composer = page.locator('[data-composer-input]').last()
  return composer
}
async function send(text) {
  const composer = page.locator('[data-composer-input]').last()
  await composer.click(); await composer.fill(text)
  await page.keyboard.press('Enter')
}
async function designTickets() {
  const { body } = await api('tickets?state=open&limit=50')
  return (body.items ?? []).filter(t => t.design)
}
async function detail(id) { const { body } = await api(`tickets/${id}`); return body }
async function waitDesignTicket(previous = [], timeoutMs = 180_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const item = (await designTickets()).find(t => !previous.includes(t.id))
    if (item) return item
    if (Date.now() > deadline) throw new Error('timed out waiting for a design Ticket')
    await wait(2000)
  }
}
async function waitOpenQuestion(id, timeoutMs = 360_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const d = await detail(id)
    if (d.attention?.question) return d
    if (['review', 'ended', 'abandoned'].includes(d.design?.phase)) return d
    if (['failed', 'blocked'].includes(d.design?.phase)) throw new Error(`design session ${d.design.phase}`)
    if (Date.now() > deadline) throw new Error('timed out waiting for a design question')
    await wait(3000)
  }
}
async function waitAnswered(id, previous, timeoutMs = 360_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const d = await detail(id)
    if (d.attention?.question !== previous) return d
    if (['failed', 'blocked', 'ended', 'abandoned'].includes(d.design?.phase)) return d
    if (Date.now() > deadline) throw new Error('timed out waiting for the answer to be taken up')
    await wait(3000)
  }
}
try {
  const previous = JSON.parse(previousText ?? '[]')
  const state = { startedAt: new Date().toISOString() }
  log('opening', url.replace(/token=.*/, 'token=<redacted>'))
  await page.goto(url, { waitUntil: 'domcontentloaded' }); await wait(4000)
  await openMain()
  const request = '设计：给这个仓库的导出功能加一个范围设置。'
  await send(request)
  log('design request sent:', request)
  const ticket = await waitDesignTicket(previous)
  state.ticketId = ticket.id
  state.title = ticket.title
  log('abandoned design Ticket', ticket.id, ticket.title)
  const asked = await waitOpenQuestion(ticket.id)
  if (!asked.attention?.question) throw new Error('the design session ended before asking')
  state.firstQuestion = asked.attention.question
  log('Q1:', asked.attention.question.replace(/\s+/g, ' ').slice(0, 240))
  const answer = '按 A：在这里新设计一个导出功能；范围只按 Markdown 文件；术语叫“导出范围”，只写定义，不写行为规则或实现细节，先写进 GLOSSARY.md；规格可以后面再写。'
  // The worktree is a linked worktree of the seeded repository; take its glossary before the answer as the baseline.
  const worktree = `${workRoot}/design-${ticket.id.slice(0, 12)}`
  let seedGlossary = ''
  try { seedGlossary = readFileSync(`${worktree}/GLOSSARY.md`, 'utf8') } catch { /* the worktree may still be preparing */ }
  await send(answer)
  state.answer = answer
  const afterAnswer = await waitAnswered(ticket.id, asked.attention.question)
  state.phaseAfterAnswer = afterAnswer.design?.phase
  // Give the design session a turn to write the confirmed term, then stop it and keep whatever the worktree holds.
  // Poll the worktree itself: a report that mentions GLOSSARY.md is not the artifact.
  const written = () => {
    try {
      if (readFileSync(`${worktree}/GLOSSARY.md`, 'utf8') !== seedGlossary) return true
      for (const dir of [`${worktree}/docs/specs`, `${worktree}/.agents/notes/implemented`]) {
        if (readdirSync(dir, { recursive: true }).length > 0) return true
      }
    } catch { /* the directory or file may not exist yet */ }
    return false
  }
  const deadline = Date.now() + 240_000
  while (!written() && Date.now() < deadline) await wait(4000)
  state.partialArtifact = written()
  state.worktree = worktree
  state.beforeStop = (await detail(ticket.id)).design?.phase
  const stopped = await page.evaluate(async id => {
    const response = await fetch(`/orchestrator/api/tickets/${id}/stop`, { method: 'POST',
      headers: { 'x-orchestrator-request': '1', 'content-type': 'application/json' }, body: JSON.stringify({ reason: '先停在这里，保留已产出' }) })
    return response.json()
  }, ticket.id)
  state.stop = stopped
  await wait(12_000)
  const afterStop = await detail(ticket.id)
  state.phase = afterStop.design?.phase
  state.attention = afterStop.attention ?? null
  state.ended = afterStop.ended ?? null
  state.abandoned = afterStop.design?.abandoned ?? null
  log('abandoned phase:', JSON.stringify({ phase: state.phase, attention: state.attention, ended: state.ended }))
  await page.screenshot({ path: `${out}/after-design-artifacts-abandoned.png`, fullPage: true })
  state.finishedAt = new Date().toISOString()
  writeFileSync(stateFile, JSON.stringify(state, null, 2))
  log('done', stateFile)
} finally {
  await browser.close()
}
