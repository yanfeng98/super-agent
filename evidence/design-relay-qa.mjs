// Drive one phase of the real design-session Q&A over the Superagent panel: phase a types `设计：...` in the
// orchestration Session and answers three questions, leaving the fourth open; phase b answers it after a host restart,
// waits for the next question, abandons the Ticket and checks that nothing asks again. The instance, model key and state
// directory are supplied from outside; no credential is read or written here.
// Usage: node evidence/design-relay-qa.mjs <web-url?token=...> <a|b> <outDir> <state.json>
import playwright from '../node_modules/.pnpm/playwright@1.61.1/node_modules/playwright/index.js'
import { readFileSync, writeFileSync } from 'node:fs'
const { chromium } = playwright
const [url, phase, out, stateFile] = process.argv.slice(2)
if (!url || !phase || !out || !stateFile) throw new Error('usage: node drelay-phase.mjs <url> <a|b> <outDir> <stateFile>')
const state = phase === 'b' ? JSON.parse(readFileSync(stateFile, 'utf8')) : {}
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
  for (let i = 0; i < 8; i += 1) {
    const cont = page.getByRole('button', { name: /^(Continue|继续)$/ }).first()
    if (!await cont.count() || !await cont.isEnabled().catch(() => false)) break
    await cont.click(); await wait(500)
  }
  for (let i = 0; i < 3; i += 1) { await page.keyboard.press('Escape'); await wait(400) }
  const close = page.locator('[role="dialog"] button[aria-label="Close"], [role="dialog"] button[aria-label="关闭"]')
  if (await close.count()) await close.first().click()
  await wait(1500)
}
async function openMain() {
  await dismiss()
  await page.getByText('Superagent', { exact: true }).first().click()
  await wait(1500)
  const open = page.getByRole('button', { name: /Open main Session|打开主 Session/ }).first()
  if (await open.count()) { await open.click(); await wait(3000) }
  let composer = page.locator('[data-composer-input]').last()
  await composer.waitFor({ timeout: 30_000 })
  // An isolated instance opens the main Session before its workspace is selected; name the workspace as a person would.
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
async function designTicket() {
  const { body } = await api('tickets?state=open&limit=50')
  const item = (body.items ?? []).find(t => t.design)
  return item?.id
}
async function detail(id) { const { body } = await api(`tickets/${id}`); return body }
async function waitOpenQuestion(id, timeoutMs = 240_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const d = await detail(id)
    if (d.attention?.question && d.design?.phase === 'awaiting-answer') return d
    if (d.design?.phase === 'failed' || d.design?.phase === 'ended' || d.design?.phase === 'abandoned') throw new Error(`design session ${d.design.phase}: ${JSON.stringify(d.attention)}`)
    if (Date.now() > deadline) throw new Error('timed out waiting for a design question')
    await wait(3000)
  }
}
async function waitAnswered(id, previous, timeoutMs = 240_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const d = await detail(id)
    if (!d.attention || d.attention.question !== previous) return d
    if (d.design?.phase === 'failed') throw new Error(`design session failed after answer: ${JSON.stringify(d.attention)}`)
    if (Date.now() > deadline) throw new Error('timed out waiting for the answer to be taken up')
    await wait(3000)
  }
}
try {
  log('phase', phase, 'opening', url.replace(/token=.*/, 'token=<redacted>'))
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await wait(4000)
  const composer = await openMain()
  const answers = [
    '只覆盖本地 Markdown 文档，先不做 PDF 和网页。',
    '索引在后台增量更新，也允许用户手动重建。',
    '第一版只做命令行查询，不做界面；范围按第一轮说的只到 Markdown。',
    '按推荐：命名用 offline-search，文档放在 docs/specs/offline-search/。',
    '按推荐即可。'
  ]
  if (phase === 'a') {
    await send('设计：把离线搜索做成可用')
    log('design request sent')
    let id
    for (let i = 0; i < 60; i += 1) { id = await designTicket(); if (id) break; await wait(2000) }
    if (!id) throw new Error('no design Ticket opened')
    state.ticketId = id
    state.rounds = []
    log('design Ticket', id)
    for (let round = 0; round < 3; round += 1) {
      const asked = await waitOpenQuestion(id)
      const question = asked.attention.question
      log(`Q${round + 1}:`, question.replace(/\s+/g, ' ').slice(0, 300))
      await send(answers[round])
      log(`A${round + 1} sent`)
      await waitAnswered(id, question)
      state.rounds.push({ question, answer: answers[round] })
      await page.screenshot({ path: `${out}/after-design-qa-main-round${round + 1}.png`, fullPage: false })
    }
    const next = await waitOpenQuestion(id)
    state.openQuestion = next.attention.question
    log('Q4 (left open for the restart):', state.openQuestion.replace(/\s+/g, ' ').slice(0, 300))
    const detailNow = await detail(id)
    state.assignments = detailNow.assignments?.total ?? detailNow.assignments?.items?.length
    state.workerSession = detailNow.sessionId
    await page.screenshot({ path: `${out}/after-design-qa-main.png`, fullPage: true })
    writeFileSync(stateFile, JSON.stringify(state, null, 2))
    log('phase a done', JSON.stringify({ ticketId: id, rounds: state.rounds.length, workerSession: state.workerSession }))
  } else {
    const id = state.ticketId
    const before = await detail(id)
    if (!before.attention) throw new Error('no question waited after the restart')
    log('resumed with open question:', before.attention.question.replace(/\s+/g, ' ').slice(0, 300))
    await send(`接着回答刚才的设计问题：按推荐选 A，搜索根目录用命令参数指定，默认当前目录。`)
    log('A4 sent after restart')
    await waitAnswered(id, before.attention.question)
    const next = await waitOpenQuestion(id)
    log('Q5 after restart:', next.attention.question.replace(/\s+/g, ' ').slice(0, 300))
    state.resumedQuestion = next.attention.question
    await page.screenshot({ path: `${out}/after-design-qa-resumed.png`, fullPage: true })
    // Abandon the design Ticket while its question is open; no further question may arrive.
    const stopped = await page.evaluate(async id => {
      const response = await fetch(`/orchestrator/api/tickets/${id}/stop`, { method: 'POST',
        headers: { 'x-orchestrator-request': '1', 'content-type': 'application/json' }, body: JSON.stringify({ reason: '方向不对，先停' }) })
      return response.json()
    }, id)
    log('abandoned', JSON.stringify(stopped))
    await wait(12_000)
    const after = await detail(id)
    log('after abandon', JSON.stringify({ phase: after.design?.phase, attention: after.attention, ended: after.ended, abandoned: after.design?.abandoned }))
    state.afterAbandon = { phase: after.design?.phase, attention: after.attention ?? null, ended: after.ended, abandoned: after.design?.abandoned }
    await page.screenshot({ path: `${out}/after-design-qa-abandoned.png`, fullPage: true })
    writeFileSync(stateFile, JSON.stringify(state, null, 2))
    log('phase b done')
  }
} finally {
  await browser.close()
}
