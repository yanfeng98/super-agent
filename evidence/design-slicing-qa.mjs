// Drive the design-slicing evidence over the Superagent panel: one design interview reaches the confirmed spec, the
// design session proposes slices, the person asks for a different granularity, the design session revises the proposal,
// and only the confirmed proposal becomes docs/specs/<feature>/superagent.yml. The state file keeps every question, every
// answer, every checkpoint where the worktree had no manifest, and the final manifest text.
// Usage: node evidence/design-slicing-qa.mjs <web-url?token=...> <outDir> <stateFile> <workRoot>
import playwright from '../node_modules/.pnpm/playwright@1.61.1/node_modules/playwright/index.js'
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
const { chromium } = playwright
const [url, out, stateFile, workRoot] = process.argv.slice(2)
if (!url || !out || !stateFile || !workRoot) throw new Error('usage: node evidence/design-slicing-qa.mjs <url> <outDir> <stateFile> <workRoot>')
/** With ABANDON=1 the person stops the Ticket at the first slice proposal instead of confirming it. */
const abandon = process.env.ABANDON === '1'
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
async function waitDesignTicket(timeoutMs = 180_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const item = (await designTickets()).at(0)
    if (item) return item
    if (Date.now() > deadline) throw new Error('timed out waiting for a design Ticket')
    await wait(2000)
  }
}
async function waitOpenQuestion(id, timeoutMs = 1_200_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const d = await detail(id)
    if (d.attention?.question) return d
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
/** The manifest paths a worktree currently holds under docs/specs. */
function manifests(worktree) {
  try {
    return readdirSync(`${worktree}/docs/specs`, { recursive: true })
      .map(name => String(name)).filter(name => name.endsWith('superagent.yml'))
      .map(name => `${worktree}/docs/specs/${name}`)
  } catch { return [] }
}
/** The spec paths a worktree currently holds under docs/specs. */
function specs(worktree) {
  try {
    return readdirSync(`${worktree}/docs/specs`, { recursive: true })
      .map(name => String(name)).filter(name => name.endsWith('spec.md'))
      .map(name => `${worktree}/docs/specs/${name}`)
  } catch { return [] }
}
/** Whether a question is the slicing proposal rather than an interview question. */
const isSlicingProposal = (question, worktree) =>
  /superagent\.yml|切片|slices?|depends_on|acceptance/i.test(question) && specs(worktree).length > 0
let state
try {
  log('opening', url.replace(/token=.*/, 'token=<redacted>'))
  await page.goto(url, { waitUntil: 'domcontentloaded' }); await wait(4000)
  await openMain()
  const request = '设计：给这个仓库加一个本地 Markdown 链接检查命令。'
  await send(request)
  log('design request sent:', request)
  const ticket = await waitDesignTicket()
  const worktree = `${workRoot}/design-${ticket.id.slice(0, 12)}`
  log('design Ticket', ticket.id, ticket.title, 'worktree', worktree)
  // The person's complete decision set, restated in every interview answer so each round can settle every open point.
  const ANSWER = [
    '1) 形态：一个 `md-links [PATH ...]` 命令行；PATH 默认当前目录；只在终端运行，不做交互界面、网页或图形界面。',
    '2) 检查范围：只检查 Git 跟踪的 `.md` 文件里的相对链接和相对路径；忽略 `http://`、`https://`、`mailto:` 和纯锚点 `#...`；不检查图片以外的非 Markdown 目标，也不访问网络。',
    '3) 解析与报告：每个相对目标按所在 Markdown 文件的目录解析，写成 `path:line -> target` 输出到 stdout；链接目标不存在即算断链；错误写 stderr；干净退出 0，有断链退出 1，任何错误退出 2。',
    '4) 实现：仓库根下的单文件 Python 3，只用标准库；无第三方依赖、无构建步骤、无安装步骤。',
    '5) 测试：命令行边界黑盒测试，用真实临时目录和真实 Markdown 文件；只断言 stdout、stderr、退出码和可见文件；覆盖有效链接、缺失目标、外部链接与锚点被忽略、非 Markdown 文件不被检查。',
    '6) 规格与停点：feature slug 用 `markdown-link-check`，规格写 `docs/specs/markdown-link-check/spec.md`，用 eng-to-spec 七段；访谈问完先写规格；然后给出切片建议（每条带阻塞边与验收要点）并等我确认粒度，我确认前不要写 `superagent.yml` 清单。',
  ].join('\n')
  // Later rounds add the details the design session asked for and a round marker, so the same decision set is not read as
  // a client retry of an earlier message.
  const SUPPLEMENT = '补充：只检查 Markdown 文档和图片目标，其他后缀跳过；命令放 `scripts/md-links.py`，用 `python3 scripts/md-links.py` 运行；'
    + '支持行内链接、图片和引用式定义，目标含 `#fragment` 或 `?query` 时先截掉再查文件是否存在，忽略 HTML `<a>` 与裸 URL；'
    + 'PATH 默认当前目录，可为文件或目录，只取其下 Git 跟踪的 `.md`，仓库外或不存在算错误退出 2；stdout 按仓库根相对路径和行号排序；'
    + '这个功能没有难以回退、带真实取舍的决定，不需要 ADR，也不要写 ADR；规格用 eng-to-spec 七段；'
    + '规格写完后先给切片建议并等我确认粒度，确认前不要写 `superagent.yml`。'
  const answerFor = round => [`第 ${round} 轮回答（不是重复发送，按这一轮的补充和保留决定）：`, ANSWER, SUPPLEMENT].join('\n')
  state = { startedAt: new Date().toISOString(), ticketId: ticket.id, title: ticket.title, request, answer: ANSWER, supplement: SUPPLEMENT,
    worktree, rounds: [], proposals: [], manifestChecks: [] }
  /** Records that the worktree holds no manifest at this checkpoint. */
  const checkNoManifest = where => {
    const found = manifests(worktree)
    state.manifestChecks.push({ at: new Date().toISOString(), where, manifests: found })
    if (found.length) throw new Error(`a manifest existed ${where}: ${found.join(', ')}`)
  }
  for (let round = 0; round < 10; round += 1) {
    const asked = await waitOpenQuestion(ticket.id)
    if (!asked.attention?.question) break
    const question = asked.attention.question
    if (isSlicingProposal(question, worktree)) {
      checkNoManifest('at the first slice proposal, before the person confirms')
      state.proposals.push({ index: state.proposals.length + 1, at: asked.attention.asked_at ?? new Date().toISOString(),
        question, beforeWrite: manifests(worktree) })
      log(`proposal ${state.proposals.length}:`, question.replace(/\s+/g, ' ').slice(0, 300))
      if (abandon && state.proposals.length === 1) {
        // The person stops at the proposal: no manifest may exist, and the proposal they were given stays in the record.
        state.suggestion = question
        state.specPath = specs(worktree)[0]
        state.spec = state.specPath ? readFileSync(state.specPath, 'utf8') : null
        state.beforeStop = (await detail(ticket.id)).design?.phase
        const stopped = await page.evaluate(async id => {
          const response = await fetch(`/orchestrator/api/tickets/${id}/stop`, { method: 'POST',
            headers: { 'x-orchestrator-request': '1', 'content-type': 'application/json' }, body: JSON.stringify({ reason: '先停在这里，保留已产出的建议' }) })
          return response.json()
        }, ticket.id)
        state.stop = stopped
        await wait(8000)
        const afterStop = await detail(ticket.id)
        state.phase = afterStop.design?.phase
        state.ended = afterStop.ended ?? null
        state.abandoned = afterStop.design?.abandoned ?? null
        state.attention = afterStop.attention ?? null
        checkNoManifest('after the person stopped before confirming')
        state.finishedAt = new Date().toISOString()
        writeFileSync(stateFile, JSON.stringify(state, null, 2))
        await page.screenshot({ path: `${out}/after-design-slicing-abandoned.png`, fullPage: true })
        log('abandoned', stateFile, JSON.stringify({ phase: state.phase, ended: state.ended }))
        process.exit(0)
      }
      if (state.proposals.length === 1) {
        // The person changes the granularity, so the manifest must follow a revised proposal instead of this one.
        const adjustment = '粒度过细：请合并成两片——第一片做链接解析与缺失检测，第二片做命令行入口、输出与退出码，第二片依赖第一片；其余按原建议。改完把修改后的完整建议再给我确认，确认前不要写清单。'
        await send(adjustment)
        state.adjustment = adjustment
        const after = await waitAnswered(ticket.id, question)
        state.phaseAfterAdjustment = after.design?.phase
        checkNoManifest('after the person asked to change the granularity')
        await page.screenshot({ path: `${out}/after-design-slicing-adjustment.png` })
        state.expectRevisedProposal = true
        continue
      }
      if (question === state.proposals[0]?.question) throw new Error('the design session repeated the unrevised proposal after the adjustment')
      // The person confirms the revised proposal; the design session may now write the manifest.
      const confirmation = '确认，就按这份修改后的建议写清单；两片，第二片依赖第一片，验收要点按这份建议。'
      await send(confirmation)
      state.confirmation = confirmation
      state.confirmedProposal = question
      const after = await waitAnswered(ticket.id, question)
      state.phaseAfterConfirmation = after.design?.phase
      break
    }
    if (state.expectRevisedProposal && !isSlicingProposal(question, worktree)) {
      // The adjustment asked for a revised proposal; do not let another interview question replace it.
      const nudge = '请按刚才的粒度调整给出修改后的完整切片建议：两片，第二片依赖第一片，每条带阻塞边与验收要点；确认前不要写清单。'
      await send(nudge)
      state.nudges = [...state.nudges ?? [], nudge]
      await waitAnswered(ticket.id, question)
      continue
    }
    // An interview question: restate the complete decision set.
    log(`Q${round + 1}:`, question.replace(/\s+/g, ' ').slice(0, 240))
    const answer = answerFor(round + 1)
    await send(answer)
    const after = await waitAnswered(ticket.id, question)
    state.rounds.push({ index: round + 1, at: asked.attention.asked_at ?? new Date().toISOString(), question, answer,
      phaseAfter: after.design?.phase })
    await page.screenshot({ path: `${out}/after-design-slicing-round${state.rounds.length}.png` })
    if (after.design?.phase === 'review' || after.design?.phase === 'ended') break
  }
  // A design session may still ask something after the confirmation; answer it once and keep waiting for the manifest.
  for (let asked = 0; asked < 2; asked += 1) {
    const current = await detail(ticket.id)
    if (!current.attention?.question) break
    await send('按刚才确认的切片写清单并报告 ready；不要再问。')
    state.afterConfirmationQuestions = [...state.afterConfirmationQuestions ?? [], current.attention.question]
    await waitAnswered(ticket.id, current.attention.question)
  }
  const ready = await waitReview(ticket.id)
  state.phase = ready.design?.phase
  // The design session's loaded engineering skills, as the panel and the Ticket report read them.
  state.skillLoads = ready.design?.skillLoads ?? []
  state.ended = ready.ended ?? null
  state.review = ready.review ? { branch: ready.review.branch, head: ready.review.head } : null
  state.assignments = ready.assignments?.map(({ state: assignmentState, report }) => ({ state: assignmentState, report: report?.state, summary: report?.summary })) ?? []
  const found = manifests(worktree)
  if (found.length !== 1) throw new Error(`expected one manifest after the confirmation, found ${found.length}: ${found.join(', ')}`)
  state.manifestPath = found[0]
  state.manifest = readFileSync(found[0], 'utf8')
  state.specPath = specs(worktree)[0]
  state.spec = state.specPath ? readFileSync(state.specPath, 'utf8') : null
  try {
    state.commits = execFileSync('git', ['-C', worktree, 'log', '--oneline', '-6'], { encoding: 'utf8' }).trim().split('\n').map(line => line.trim())
    state.gitStatus = execFileSync('git', ['-C', worktree, 'status', '--porcelain'], { encoding: 'utf8' }).trim()
    state.manifestDiff = execFileSync('git', ['-C', worktree, 'show', '--stat', '--oneline', 'HEAD'], { encoding: 'utf8' }).trim()
  } catch (error) {
    state.gitError = String(error)
  }
  state.finishedAt = new Date().toISOString()
  writeFileSync(stateFile, JSON.stringify(state, null, 2))
  await page.screenshot({ path: `${out}/after-design-slicing-completed.png`, fullPage: true })
  log('done', stateFile, JSON.stringify({ phase: state.phase, proposals: state.proposals.length, manifest: state.manifestPath }))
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
