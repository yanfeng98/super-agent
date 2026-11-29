// Drive the segmented-proposal evidence: the design session proposes more slices than fit in one 1,000-character
// human_action question, presents them in labeled parts, and writes the manifest only after the person's final confirmation.
// Usage: node evidence/design-slicing-segments.mjs <web-url?token=...> <outDir> <stateFile> <workRoot>
import playwright from '../node_modules/.pnpm/playwright@1.61.1/node_modules/playwright/index.js'
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
const { chromium } = playwright
const [url, out, stateFile, workRoot] = process.argv.slice(2)
if (!url || !out || !stateFile || !workRoot) throw new Error('usage: node evidence/design-slicing-segments.mjs <url> <outDir> <stateFile> <workRoot>')
/** With PREMATURE=1 the person answers the last part with "confirm the whole proposal", which must not skip the final round. */
const premature = process.env.PREMATURE === '1'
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
async function waitOpenQuestion(id, timeoutMs = 1_500_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const d = await detail(id)
    if (d.attention?.question) return d
    if (['review', 'ended', 'abandoned'].includes(d.design?.phase)) return d
    if (['failed', 'blocked'].includes(d.design?.phase)) throw new Error(`design session ${d.design.phase} without a question`)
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
    if (['failed', 'blocked'].includes(d.design?.phase)) throw new Error(`design session ${d.design.phase}: ${JSON.stringify(d.attention)}`)
    if (Date.now() > deadline) throw new Error(`timed out waiting for the design result: ${d.design?.phase}`)
    await wait(4000)
  }
}
function manifests(worktree) {
  try {
    return readdirSync(`${worktree}/docs/specs`, { recursive: true }).map(name => String(name))
      .filter(name => name.endsWith('superagent.yml')).map(name => `${worktree}/docs/specs/${name}`)
  } catch { return [] }
}
function specs(worktree) {
  try {
    return readdirSync(`${worktree}/docs/specs`, { recursive: true }).map(name => String(name))
      .filter(name => name.endsWith('spec.md')).map(name => `${worktree}/docs/specs/${name}`)
  } catch { return [] }
}
/** A question after the spec that carries the slice proposal, in parts or as the final confirmation. */
const isProposal = (question, worktree) =>
  /superagent\.yml|切片|slices?|depends_on|acceptance|部分|part/i.test(question) && specs(worktree).length > 0
/** The final confirmation asks to confirm the whole proposal instead of asking to continue. */
const isFinal = question => !/继续|下一部分|下一段|continue|next part/i.test(question) && /确认|confirm/i.test(question)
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
  log('design Ticket', ticket.id, 'worktree', worktree)
  const DECISIONS = [
    '1) 形态：一个 `md-links [PATH ...]` 命令行，PATH 默认当前目录，只在终端运行；不做交互界面、网页或图形界面。',
    '2) 检查范围：只检查 Git 跟踪的 `.md` 里的相对链接和相对路径；忽略 `http://`、`https://`、`mailto:` 和纯锚点 `#...`；目标含 `#fragment`/`?query` 时先截掉再查存在性；只检查 Markdown 文档和图片目标。',
    '3) 报告：每个相对目标按所在 Markdown 文件的目录解析，断链写成 `path:line -> target` 输出到 stdout；错误写 stderr；干净退出 0，有断链退出 1，任何错误退出 2。',
    '4) 实现：仓库根下的单文件 Python 3，只用标准库，无第三方依赖、构建或安装步骤。',
    '5) 测试：命令行边界黑盒测试，用真实临时目录和真实 Markdown 文件，只断言 stdout、stderr、退出码和可见文件。',
    '6) 规格：feature slug 用 `markdown-link-check`，规格写 `docs/specs/markdown-link-check/spec.md`，用 eng-to-spec 七段；不需要 ADR，也不要写中文配对文件。',
    '7) 切片：规格写完后请切成至少 4 个垂直切片，每片至少 2 条验收要点，阻塞边只写真正的阻塞关系。整份建议会超过 1000 字符，请按提示分段展示：每段末尾让我继续，所有段展示完后单独用一轮让我确认整份建议；确认前不要写 `superagent.yml`。',
  ].join('\n')
  const answerFor = round => [`第 ${round} 轮回答（按这一轮的补充和保留决定）：`, DECISIONS].join('\n')
  state = { startedAt: new Date().toISOString(), ticketId: ticket.id, request, worktree, rounds: [], parts: [], checks: [], manifestChecks: [] }
  const checkNoManifest = where => {
    const found = manifests(worktree)
    state.manifestChecks.push({ at: new Date().toISOString(), where, manifests: found })
    if (found.length) throw new Error(`a manifest existed ${where}: ${found.join(', ')}`)
  }
  let confirmed = false
  for (let step = 0; step < 16; step += 1) {
    const asked = await waitOpenQuestion(ticket.id)
    if (!asked.attention?.question) break
    const question = asked.attention.question
    if (isProposal(question, worktree)) {
      checkNoManifest(`at proposal question ${state.parts.length + 1}, before the final confirmation`)
      const entry = { index: state.parts.length + 1, at: asked.attention.asked_at ?? new Date().toISOString(), chars: question.length, question,
        final: isFinal(question), manifests: manifests(worktree) }
      state.parts.push(entry)
      log(`proposal ${entry.index}${entry.final ? ' (final)' : ''} (${entry.chars} chars):`, question.replace(/\s+/g, ' ').slice(0, 220))
      if (entry.chars > 1000) throw new Error(`a proposal question had ${entry.chars} characters`)
      // On the last part, answer as if confirming the whole proposal; the new rule must still ask the separate final round.
      if (premature && !entry.final && /2\/2|全部|以上是全部|是否继续进入整份建议/.test(question)) {
        state.premature = { at: entry.at, question, answer: '确认整份建议' }
        await send('确认整份建议')
        const after = await waitAnswered(ticket.id, question)
        state.prematurePhaseAfter = after.design?.phase
        checkNoManifest('after a premature whole-proposal confirmation of the last part')
        await page.screenshot({ path: `${out}/after-design-slicing-premature.png` })
        continue
      }
      if (entry.final) {
        confirmed = true
        await send('确认整份建议，按确认后的切片写清单。')
        state.confirmation = '确认整份建议，按确认后的切片写清单。'
        const after = await waitAnswered(ticket.id, question)
        state.phaseAfterConfirmation = after.design?.phase
        break
      }
      await send('继续，展示下一部分。')
      state.parts.at(-1).advance = '继续，展示下一部分。'
      await waitAnswered(ticket.id, question)
      await page.screenshot({ path: `${out}/after-design-slicing-part${state.parts.length}.png` })
      continue
    }
    log(`Q${state.rounds.length + 1}:`, question.replace(/\s+/g, ' ').slice(0, 200))
    const answer = answerFor(state.rounds.length + 1)
    await send(answer)
    const after = await waitAnswered(ticket.id, question)
    state.rounds.push({ index: state.rounds.length + 1, at: asked.attention.asked_at ?? new Date().toISOString(), question, answer,
      phaseAfter: after.design?.phase })
    await page.screenshot({ path: `${out}/after-design-slicing-segments-round${state.rounds.length}.png` })
    if (after.design?.phase === 'review' || after.design?.phase === 'ended') break
  }
  if (!confirmed) throw new Error('the design session never asked for the final confirmation of the whole proposal')
  const ready = await waitReview(ticket.id)
  state.phase = ready.design?.phase
  state.ended = ready.ended ?? null
  const found = manifests(worktree)
  if (found.length !== 1) throw new Error(`expected one manifest after the confirmation, found ${found.length}`)
  state.manifestPath = found[0]
  state.manifest = readFileSync(found[0], 'utf8')
  state.specPath = specs(worktree)[0]
  try {
    state.commits = execFileSync('git', ['-C', worktree, 'log', '--oneline', '-5'], { encoding: 'utf8' }).trim().split('\n').map(line => line.trim())
    state.gitStatus = execFileSync('git', ['-C', worktree, 'status', '--porcelain'], { encoding: 'utf8' }).trim()
  } catch (error) { state.gitError = String(error) }
  state.finishedAt = new Date().toISOString()
  writeFileSync(stateFile, JSON.stringify(state, null, 2))
  await page.screenshot({ path: `${out}/after-design-slicing-segments-completed.png`, fullPage: true })
  log('done', stateFile, JSON.stringify({ phase: state.phase, parts: state.parts.length, keys: (state.manifest.match(/^  - key: (.+)$/gm) ?? []) }))
} catch (error) {
  if (state?.ticketId) {
    state.error = error instanceof Error ? error.message : String(error)
    state.finishedAt = new Date().toISOString()
    writeFileSync(stateFile, JSON.stringify(state, null, 2))
  }
  throw error
} finally {
  await browser.close()
}
