// Drive the completed side of the design-artifact evidence over the Superagent panel: one design interview whose person
// restates the complete confirmed decision set in every answer, so the recorded questions and answers account for the
// spec's clauses. The state file keeps every question and answer; the run ends at the confirmed spec with no slicing.
// Usage: node evidence/design-artifacts-qa.mjs <web-url?token=...> <outDir> <stateFile> <workRoot>
import playwright from '../node_modules/.pnpm/playwright@1.61.1/node_modules/playwright/index.js'
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
const { chromium } = playwright
const [url, out, stateFile, workRoot] = process.argv.slice(2)
if (!url || !out || !stateFile || !workRoot) throw new Error('usage: node evidence/design-artifacts-qa.mjs <url> <outDir> <stateFile> <workRoot>')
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
async function waitDesignTicket(timeoutMs = 180_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const item = (await designTickets()).at(0)
    if (item) return item
    if (Date.now() > deadline) throw new Error('timed out waiting for a design Ticket')
    await wait(2000)
  }
}
async function detail(id) { const { body } = await api(`tickets/${id}`); return body }
async function waitOpenQuestion(id, timeoutMs = 1_200_000) {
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
async function waitAnswered(id, previous, timeoutMs = 600_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const d = await detail(id)
    if (d.attention?.question !== previous) return d
    if (['failed', 'blocked', 'ended', 'abandoned'].includes(d.design?.phase)) return d
    if (Date.now() > deadline) throw new Error('timed out waiting for the answer to be taken up')
    await wait(3000)
  }
}
async function waitReview(id, timeoutMs = 1_800_000) {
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
  const request = '设计：给这个仓库做一个离线搜索，只搜仓库里的 Markdown 文档。'
  await send(request)
  log('design request sent:', request)
  const ticket = await waitDesignTicket()
  log('completed design Ticket', ticket.id, ticket.title)
  const worktree = `${workRoot}/design-${ticket.id.slice(0, 12)}`
  // The person's complete decision set. Every answer below is the same message, so the recorded questions and the
  // answers account for each spec decision; the design session is free to ask about any of them.
  const ANSWER = [
    '1) 形态：一条命令行的 `md-search KEYWORD [KEYWORD ...]`；至少一个关键词；在 Git 工作区内运行；只做终端，不做交互界面、网页或图形界面。',
    '2) 查询：关键词按空白分隔；一行包含全部关键词才命中（行级 AND）；忽略大小写；按字面字符串匹配，不支持正则或其他查询语法。',
    '3) 范围：搜 Git 跟踪的 `.md`，加上工作区新增但未被 `.gitignore` 忽略的 `.md`；被忽略目录不搜；非 `.md` 文件不搜；不做 PDF、网页、外部服务或源码搜索。',
    '4) 索引存储：索引用仓库外缓存目录里的单个 SQLite 文件；索引是派生数据，删除安全，可随时重建；不提交索引，不把索引写进工作树；不做常驻服务或后台进程。',
    '5) 索引刷新：每次搜索前按文件 mtime 和大小增量刷新；新文件或改动文件重新解析替换，删除或改名离开范围的文件从索引移除；缺少缓存目录或数据库时自动创建。',
    '6) 索引内容：每条可搜索文档记录仓库相对路径、mtime、大小，以及带行号的文本行，保证按行输出且不必重读未变文档。',
    '7) 输出契约：每条命中输出 `path:line:content`；路径相对仓库根目录；行号是 1-based；内容去掉行尾换行；按路径再按行号排序；命中写 stdout，错误写 stderr；有命中退出 0，无命中退出 1，任何错误退出 2（例如不在 Git 工作区内或 Git 调用失败）。',
    '8) 运行时：单文件 Python 3，仅标准库；无第三方依赖、无构建步骤、无安装步骤（除 Python 3）。',
    '9) 测试：在命令行边界做黑盒测试，只断言 stdout、stderr、退出码和工作树中可见的文件；不导入或调用内部函数、不检查 SQLite 表结构；用真实临时 Git 工作树和真实 Markdown 文档，覆盖 tracked、untracked 未忽略、忽略目录、非 Markdown 文件、增加/修改/删除文档；删除索引后再搜索仍正确；本仓库没有既有测试先例。',
    '10) 文档与语言：中文和英文文档用同一套字面匹配规则；术语首次出现时只写定义，不写行为规则、要求或实现细节，规则留在 spec；ADR 用英文 `.md`、中文 `.zh.md` 和 `.i18n.yaml` 三件套，两侧标题后加语言切换行，遵循 `.agents/notes/README.md` 和配对契约；不要写已废弃的 `docs/adr/`。',
    '11) 规格与停点：feature slug 用 `offline-markdown-search`，规格写 `docs/specs/offline-markdown-search/spec.md`；用 eng-to-spec 七段；写完规格就停下来等评审，不要切片成实现条目。',
  ].join('\n')
  const state = { startedAt: new Date().toISOString(), ticketId: ticket.id, title: ticket.title, request, answer: ANSWER,
    worktree, rounds: [], supplementary: [] }
  for (let round = 0; round < 8; round += 1) {
    const asked = await waitOpenQuestion(ticket.id)
    if (!asked.attention?.question) break
    const question = asked.attention.question
    const askedAt = asked.attention.asked_at ?? new Date().toISOString()
    log(`Q${round + 1}:`, question.replace(/\s+/g, ' ').slice(0, 240))
    await send(ANSWER)
    const after = await waitAnswered(ticket.id, question)
    state.rounds.push({ index: round + 1, at: askedAt, question, answer: ANSWER, phaseAfter: after.design?.phase })
    writeFileSync(stateFile, JSON.stringify(state, null, 2))
    await page.screenshot({ path: `${out}/after-design-artifacts-round${round + 1}.png` })
    if (after.design?.phase === 'review' || after.design?.phase === 'ended') break
  }
  const ready = await waitReview(ticket.id)
  state.phase = ready.design?.phase
  state.ended = ready.ended ?? null
  state.review = ready.review ? { branch: ready.review.branch, head: ready.review.head } : null
  state.assignments = ready.assignments?.map(({ state: assignmentState, report }) => ({ state: assignmentState, report: report?.state, summary: report?.summary })) ?? []
  try {
    state.commits = execFileSync('git', ['-C', worktree, 'log', '--oneline', '-5'], { encoding: 'utf8' }).trim().split('\n').map(line => line.trim())
    state.gitStatus = execFileSync('git', ['-C', worktree, 'status', '--porcelain'], { encoding: 'utf8' }).trim()
  } catch (error) {
    state.gitError = String(error)
  }
  state.finishedAt = new Date().toISOString()
  writeFileSync(stateFile, JSON.stringify(state, null, 2))
  await page.screenshot({ path: `${out}/after-design-artifacts-completed.png`, fullPage: true })
  log('done', stateFile, JSON.stringify({ phase: state.phase, rounds: state.rounds.length, commits: state.commits }))
} catch (error) {
  try {
    if (typeof state !== 'undefined' && state.ticketId) {
      state.error = error instanceof Error ? error.message : String(error)
      state.finishedAt = new Date().toISOString()
      writeFileSync(stateFile, JSON.stringify(state, null, 2))
    }
  } finally { /* the original failure is rethrown below */ }
  throw error
} finally {
  await browser.close()
}
