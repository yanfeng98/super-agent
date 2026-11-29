// Drive a real design interview over the Superagent panel so its artifacts land in the design Ticket's worktree: one
// completed interview (GLOSSARY.md, an ADR and docs/specs/<feature>/spec.md), then one abandoned after the first round to
// show the partial work surviving. The instance, model key and state directory are supplied from outside; no credential
// is read or written here.
// Usage: node evidence/design-artifacts-qa.mjs <web-url?token=...> <outDir> <stateFile>
import playwright from '../node_modules/.pnpm/playwright@1.61.1/node_modules/playwright/index.js'
import { readFileSync, writeFileSync } from 'node:fs'
const { chromium } = playwright
const [url, out, stateFile] = process.argv.slice(2)
if (!url || !out || !stateFile) throw new Error('usage: node evidence/design-artifacts-qa.mjs <url> <outDir> <stateFile>')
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
async function waitDesignTicket(previous = [], timeoutMs = 180_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const item = (await designTickets()).find(t => !previous.includes(t.id))
    if (item) return item
    if (Date.now() > deadline) throw new Error('timed out waiting for a design Ticket')
    await wait(2000)
  }
}
async function detail(id) { const { body } = await api(`tickets/${id}`); return body }
async function waitOpenQuestion(id, timeoutMs = 360_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const d = await detail(id)
    if (d.attention?.question) return d
    // The interview may end after an answer: the session then writes the spec and reports ready without another question.
    if (['review', 'ended', 'abandoned'].includes(d.design?.phase)) return d
    if (['failed', 'blocked'].includes(d.design?.phase)) {
      throw new Error(`design session reached ${d.design.phase} without a question: ${JSON.stringify(d.attention)}`)
    }
    if (Date.now() > deadline) throw new Error('timed out waiting for a design question')
    await wait(3000)
  }
}
async function waitAnswered(id, previous, timeoutMs = 360_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const d = await detail(id)
    if (d.attention?.question !== previous) return d
    if (['failed', 'blocked', 'ended', 'abandoned'].includes(d.design?.phase)) {
      throw new Error(`design session ${d.design.phase} after an answer: ${JSON.stringify(d.attention)}`)
    }
    if (Date.now() > deadline) throw new Error('timed out waiting for the answer to be taken up')
    await wait(3000)
  }
}
async function waitReview(id, timeoutMs = 600_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const d = await detail(id)
    if (d.design?.phase === 'review' || d.design?.phase === 'ended') return d
    if (d.design?.phase === 'failed' || d.design?.phase === 'blocked') {
      throw new Error(`design session ${d.design.phase}: ${JSON.stringify(d.attention)}`)
    }
    if (Date.now() > deadline) throw new Error(`timed out waiting for the design result: ${d.design?.phase}`)
    await wait(4000)
  }
}
try {
  log('opening', url.replace(/token=.*/, 'token=<redacted>'))
  await page.goto(url, { waitUntil: 'domcontentloaded' }); await wait(4000)
  await openMain()
  const state = { startedAt: new Date().toISOString(), completed: {}, abandoned: {} }

  // 1. A completed interview: scope, storage decision (the ADR candidate), interface, testing, naming and spec path.
  const request = '设计：给这个仓库做一个离线搜索，只搜仓库里的 Markdown 文档。'
  await send(request)
  log('design request sent:', request)
  const ticket = await waitDesignTicket()
  state.completed.ticketId = ticket.id
  state.completed.title = ticket.title
  log('completed design Ticket', ticket.id, ticket.title)
  // The person restates every confirmed decision in each answer, so a batch question loses no item and a follow-up
  // finds the decision already on record.
  const ANSWER = [
    '1) 形态选 CLI：一条命令加关键词，输出「文件:行号:内容」，可管道可脚本化，不做界面。',
    '2) 查询按推荐：一个或多个关键词 AND、忽略大小写、字面匹配，不做正则。',
    '3) 范围只搜 Git 跟踪的 .md，加上工作区新增但未被 .gitignore 忽略的 .md，被忽略目录不搜；不做 PDF、网页和外部服务。',
    '4) 索引用仓库外缓存目录里的单个 SQLite 文件，不做常驻服务；这个存储选择以后很难换，取舍写进 ADR。',
    '5) 测试用真实 Markdown 文件集验证索引和查询，只测外部行为，不测内部实现。',
    '6) 术语叫“离线索引”；feature slug 用 offline-markdown-search；规格写在 docs/specs/offline-markdown-search/spec.md，写完规格就停，不要切片。',
    '7) AND 粒度选行级：一行包含全部关键词才命中。',
    '8) 索引更新选每次搜索前按 mtime/大小增量刷新，缺失时自动建库。',
    '9) 运行时用单文件 Python 3，仅标准库。',
    '10) 输出契约：路径相对仓库根目录，按路径和行号排序；有命中退出 0、无命中 1、出错 2。',
  ].join('\n')
  state.completed.rounds = []
  for (let round = 0; round < 8; round += 1) {
    const asked = await waitOpenQuestion(ticket.id)
    if (!asked.attention?.question) break
    const answer = ANSWER
    log(`Q${round + 1}:`, asked.attention.question.replace(/\s+/g, ' ').slice(0, 240))
    log(`A${round + 1}:`, answer)
    await send(answer)
    const after = await waitAnswered(ticket.id, asked.attention.question)
    state.completed.rounds.push({ question: asked.attention.question, answer, phaseAfter: after.design?.phase })
    await page.screenshot({ path: `${out}/after-design-artifacts-round${round + 1}.png` })
    if (after.design?.phase === 'review' || after.design?.phase === 'ended') break
  }
  const ready = await waitReview(ticket.id)
  state.completed.phase = ready.design?.phase
  state.completed.ended = ready.ended ?? null
  log('completed design Ticket phase:', ready.design?.phase, JSON.stringify(ready.ended ?? null))
  await page.screenshot({ path: `${out}/after-design-artifacts-completed.png`, fullPage: true })

  // 2. An abandoned interview: one confirmed term and a decision, then the person stops it; the worktree keeps them.
  const secondRequest = '设计：给这个仓库的导出功能加一个范围设置。'
  await send(secondRequest)
  log('second design request sent:', secondRequest)
  const abandoned = await waitDesignTicket([ticket.id])
  state.abandoned.ticketId = abandoned.id
  state.abandoned.title = abandoned.title
  log('abandoned design Ticket', abandoned.id, abandoned.title)
  const first = await waitOpenQuestion(abandoned.id)
  log('Q1:', first.attention.question.replace(/\s+/g, ' ').slice(0, 240))
  await send('范围只按 Markdown 文件导出；术语叫“导出范围”，先写进 GLOSSARY.md，规格可以后面再写。')
  const afterFirst = await waitAnswered(abandoned.id, first.attention.question)
  state.abandoned.firstQuestion = first.attention.question
  state.abandoned.phaseAfterFirstAnswer = afterFirst.design?.phase
  // Let the design session act on the confirmed term before the stop.
  await wait(20_000)
  const stopped = await page.evaluate(async id => {
    const response = await fetch(`/orchestrator/api/tickets/${id}/stop`, { method: 'POST',
      headers: { 'x-orchestrator-request': '1', 'content-type': 'application/json' }, body: JSON.stringify({ reason: '先停在这里，保留已产出' }) })
    return response.json()
  }, abandoned.id)
  state.abandoned.stop = stopped
  await wait(12_000)
  const afterStop = await detail(abandoned.id)
  state.abandoned.phase = afterStop.design?.phase
  state.abandoned.attention = afterStop.attention ?? null
  state.abandoned.ended = afterStop.ended ?? null
  state.abandoned.abandoned = afterStop.design?.abandoned ?? null
  log('abandoned phase:', JSON.stringify({ phase: state.abandoned.phase, attention: state.abandoned.attention, ended: state.abandoned.ended }))
  await page.screenshot({ path: `${out}/after-design-artifacts-abandoned.png`, fullPage: true })

  state.finishedAt = new Date().toISOString()
  writeFileSync(stateFile, JSON.stringify(state, null, 2))
  log('done', stateFile)
} finally {
  await browser.close()
}
