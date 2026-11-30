// Drive the design-host-writes evidence over an isolated Superagent panel: the design session submits structured content,
// the host validates, writes and commits the spec, glossary, ADR and manifest, the host gives one line with the slice
// count and frontier, a decoy reply imports nothing, the exact `合并` lands the documents, and the exact `按清单做`
// imports the manifest. Usage:
// node evidence/design-host-writes-qa.mjs <url?token=…> <outDir> <stateFile> <repository> <workRoot> <storeFile>
import playwright from '../node_modules/.pnpm/playwright@1.61.1/node_modules/playwright/index.js'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
const { chromium } = playwright
const [url, out, stateFile, repo, workRoot, storeFile] = process.argv.slice(2)
if (!url || !out || !stateFile || !repo || !workRoot || !storeFile) {
  throw new Error('usage: node design-host-writes-qa.mjs <url> <out> <state> <repo> <workRoot> <storeFile>')
}
// The panel's management HTTP routes are not mounted in this isolated profile, so the driver reads the local store the
// running instance owns. The store is the same record the panel reads; no write happens here.
const db = new DatabaseSync(storeFile, { readOnly: true })
const ticketRows = () => db.prepare('select value from ticket').all().map(row => JSON.parse(row.value))
const phaseOf = ticket => ticket.design
  ? ticket.design.abandoned || ticket.ended?.outcome === 'stopped' ? 'abandoned'
    : ticket.ended ? 'ended' : ticket.attention ? 'awaiting-answer' : 'interviewing'
  : undefined
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const log = (...args) => console.log(new Date().toISOString(), ...args)
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
async function dismiss() {
  // This isolated home has no account dialog: dismiss any transient overlay and leave the open main Session in place.
  for (let i = 0; i < 4; i += 1) { await page.keyboard.press('Escape'); await wait(400) }
  await wait(1000)
}
async function openMain() {
  await dismiss()
  // The app restores the last Session a person opened, which may be the design session; open the main Session explicitly.
  await page.getByText('Superagent', { exact: true }).first().click(); await wait(1500)
  const open = page.getByRole('button', { name: /Open main Session|打开主 Session/ }).first()
  if (await open.count()) { await open.click(); await wait(3000) }
  const composer = page.locator('[data-composer-input]').last()
  await composer.waitFor({ timeout: 30_000 })
  if ((await composer.getAttribute('data-placeholder')) === 'Choose a workspace to start') {
    await composer.click(); await wait(800)
    const item = page.getByRole('menuitem', { name: 'superagent', exact: true })
    if (await item.count()) { await item.click(); await wait(2500) }
  }
  return page.locator('[data-composer-input]').last()
}
async function send(text) {
  const composer = page.locator('[data-composer-input]').last()
  // The first Enter after the page loads can go to the onboarding overlay instead of the composer; retry while it is unsent.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await composer.click(); await composer.fill(text)
    await page.keyboard.press('Enter'); await wait(2000)
    const pending = await composer.inputValue().catch(() => '')
    if (!pending.trim()) return
  }
  throw new Error('the message stayed in the composer')
}
const detail = async id => ticketRows().find(ticket => ticket.id === id)
const designTickets = async () => ticketRows().filter(ticket => ticket.design && !ticket.ended)
const totalTickets = async () => ticketRows().length
async function waitDesignTicket(timeoutMs = 180_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const item = (await designTickets()).at(0)
    if (item) return item
    if (Date.now() > deadline) throw new Error('timed out waiting for a design Ticket')
    await wait(2000)
  }
}
async function waitOpenQuestion(id, timeoutMs = 1_800_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const d = await detail(id)
    if (d.attention?.question) return d
    if (d.ended) return d
    if (['failed', 'blocked'].includes(d.assignments?.at(-1)?.report?.state)) throw new Error(`design session ${d.assignments.at(-1).report.state}: ${JSON.stringify(d.attention)}`)
    if (Date.now() > deadline) throw new Error('timed out waiting for a design question')
    await wait(3000)
  }
}
async function waitAnswered(id, previous, timeoutMs = 900_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const d = await detail(id)
    if (d.attention?.question !== previous) return d
    if (d.ended || ['failed', 'blocked'].includes(d.assignments?.at(-1)?.report?.state)) return d
    if (Date.now() > deadline) throw new Error('timed out waiting for the answer to be taken up')
    await wait(3000)
  }
}
async function waitFor(read, what, timeoutMs = 300_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = await read()
    if (value) return value
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`)
    await wait(2000)
  }
}
const manifests = worktree => { try { return readdirSync(`${worktree}/docs/specs`, { recursive: true }).map(String)
  .filter(name => name.endsWith('superagent.yml')).map(name => `${worktree}/docs/specs/${name}`) } catch { return [] } }
const specs = worktree => { try { return readdirSync(`${worktree}/docs/specs`, { recursive: true }).map(String)
  .filter(name => name.endsWith('spec.md')).map(name => `${worktree}/docs/specs/${name}`) } catch { return [] } }
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim()
let state
try {
  log('opening', url.replace(/token=.*/, 'token=<redacted>'))
  await page.goto(url, { waitUntil: 'domcontentloaded' }); await wait(4000)
  await openMain()
  const request = '设计：给这个仓库做一个离线搜索，只搜仓库里的 Markdown 文档。'
  // A retry of this driver attaches to the design Ticket the earlier attempt already opened instead of opening another.
  const opened = (await designTickets()).at(0)
  if (!opened) await send(request)
  const ticket = opened ?? await waitDesignTicket()
  const worktree = `${workRoot}/design-${ticket.id.slice(0, 12)}`
  const ANSWER = [
    '1) 形态：一条命令行的 `md-search KEYWORD [KEYWORD ...]`；至少一个关键词；在 Git 工作区内运行；只做终端，不做交互界面、网页或图形界面。',
    '2) 查询：关键词按空白分隔；一行包含全部关键词才命中（行级 AND）；忽略大小写；按字面字符串匹配，不支持正则或其他查询语法。',
    '3) 范围：搜 Git 跟踪的 `.md`，加上工作区新增但未被 `.gitignore` 忽略的 `.md`；被忽略目录不搜；非 `.md` 文件不搜；不做 PDF、网页、外部服务或源码搜索。',
    '4) 索引存储：索引用仓库外缓存目录里的单个 SQLite 文件；索引是派生数据，删除安全，可随时重建；不提交索引，不把索引写进工作树；不做常驻服务或后台进程。',
    '5) 索引刷新：每次搜索前按文件 mtime 和大小增量刷新；新文件或改动文件重新解析替换，删除或改名离开范围的文件从索引移除；缺少缓存目录或数据库时自动创建。',
    '6) 输出：每条命中输出 `path:line:content`；路径相对仓库根目录；行号 1-based；内容去掉行尾换行；按路径再按行号排序；命中写 stdout，错误写 stderr；有命中退出 0，无命中退出 1，任何错误退出 2。',
    '7) 实现：单文件 Python 3，仅标准库；无第三方依赖、无构建步骤、无安装步骤（除 Python 3）。',
    '8) 测试：命令行边界黑盒测试，用真实临时 Git 工作树和真实 Markdown 文档；只断言 stdout、stderr、退出码和工作树中可见的文件。',
    '9) 文档：术语首次出现时只写定义，不写行为规则、要求或实现细节；外部派生 SQLite 索引是难以回退、带真实取舍的决定，用一个 ADR 记录（英文 `.md`、中文 `.zh.md`、`.i18n.yaml` 三件套），不要写已废弃的 `docs/adr/`。',
    '10) 规格与停点：feature slug 用 `offline-markdown-search`，规格写 `docs/specs/offline-markdown-search/spec.md`，用 eng-to-spec 七段；用 `orchestrator_design_submit` 提交结构化内容，由宿主写入并提交，不要尝试自己写文件或运行 git；访谈问完先提交术语、ADR 与规格；然后给两片切片建议（第一片索引与查询，第二片命令行、输出与退出码，第二片依赖第一片，每条带阻塞边与验收要点）并等我确认粒度，确认前不要提交 `superagent.yml` 清单。',
  ].join('\n')
  state = { startedAt: new Date().toISOString(), ticketId: ticket.id, title: ticket.title, request, answer: ANSWER, worktree, rounds: [], proposals: [] }
  state = { startedAt: new Date().toISOString(), ticketId: ticket.id, title: ticket.title, request, answer: ANSWER, worktree, rounds: [], proposals: [] }
  // A slice proposal names real slices and their blocking edges after the spec exists; an interview round offers
  // lettered choices, even when it repeats the person's words about slicing.
  const isProposal = async question => manifests(worktree).length === 0 && specs(worktree).length > 0
    && !/\bA\)|\bB\)/.test(question)
    && /(确认|confirm).*(粒度|清单|granularity)|切片建议|slice proposal|depends_on/i.test(question)
    && /(验收|acceptance|第\s*1\s*片|slice)/i.test(question)
  for (let round = 0; round < 8; round += 1) {
    const asked = await waitOpenQuestion(ticket.id)
    if (!asked.attention?.question) break
    const question = asked.attention.question
    if (await isProposal(question)) {
      state.proposals.push({ at: asked.attention.asked_at ?? new Date().toISOString(), question, manifestsBefore: manifests(worktree) })
      log('proposal', question.replace(/\s+/g, ' ').slice(0, 240))
      if (state.proposals.length === 1) {
        await send('确认，就按这份两片建议提交清单：第一片索引与查询，第二片命令行、输出与退出码，第二片依赖第一片，验收要点按这份建议；确认前不要提交清单。')
      } else {
        await send('确认，就按这份修改后的建议提交清单；验收要点按这份建议。')
      }
      state.confirmation = '确认，就按这份建议提交清单'
      const after = await waitAnswered(ticket.id, question)
      if (after.ended) break
      continue
    }
    log(`Q${round + 1}`, question.replace(/\s+/g, ' ').slice(0, 240))
    const SUPPLEMENT = '补充：入口用仓库根下的单个 `md-search.py`，运行 `python3 md-search.py KEYWORD [KEYWORD ...]`；收录 Git 跟踪的 `.md` 加上未跟踪且未被忽略的 `.md`；'
      + '输出按仓库根相对路径、行号排序；外部派生 SQLite 索引用一个 ADR 记录；'
      + '规格用 eng-to-spec 七段；规格写完后先给两片切片建议（索引与查询，命令行、输出与退出码，第二片依赖第一片）并等我确认粒度，确认前不要提交清单。'
    const answer = `第 ${round + 1} 轮回答（不是重复发送，按这一轮的补充和保留决定）：\n${ANSWER}\n${SUPPLEMENT}`
    await send(answer)
    const after = await waitAnswered(ticket.id, question)
    state.rounds.push({ at: asked.attention.asked_at ?? new Date().toISOString(), question, answer, phaseAfter: after.design?.phase })
    if (after.ended) break
  }
  const completed = await waitFor(async () => { const d = await detail(ticket.id); return d.design?.handoff ? d : undefined }, 'the design handoff', 600_000)
  state.phase = phaseOf(completed)
  state.ended = completed.ended ?? null
  state.conclusion = completed.design.handoff.conclusion
  state.handoff = completed.design.handoff
  state.manifestPath = manifests(worktree)[0]
  state.specPath = specs(worktree)[0]
  state.adrFiles = (() => { try { return readdirSync(`${worktree}/.agents/notes/implemented/process`).map(String) } catch { return [] } })()
  state.glossary = (() => { try { return readFileSync(`${worktree}/GLOSSARY.md`, 'utf8') } catch { return null } })()
  state.designCommits = git('log', '--format=%h %an <%ae> %s', 'main..HEAD').split('\n').filter(Boolean)
  state.worktreeStatus = git('status', '--porcelain')
  // The design session's request declares its tools, and its tool calls show what it actually used. Both come from the
  // Session log DSH persisted under the isolated home.
  try {
    const home = resolve(dirname(storeFile), '../..')
    const sessionFile = readdirSync(join(home, 'sessions'), { recursive: true }).map(String)
      .find(name => name.includes(`worker-${ticket.id}`) && /session\.v4\.jsonl(?:\.zstd)?$/.test(name))
    const text = sessionFile === undefined ? '' : sessionFile.endsWith('.zstd')
      ? execFileSync('zstd', ['-dc', join(home, 'sessions', sessionFile)], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
      : readFileSync(join(home, 'sessions', sessionFile), 'utf8')
    const events = text.split('\n').filter(Boolean).map(line => JSON.parse(line))
    const header = events.find(event => event.type === 'request/header')
    state.designTools = header ? header.data.header.tools.map(tool => tool.name).sort() : null
    const calls = new Map()
    for (const event of events) if (event.type === 'tool/call') calls.set(event.data.name, (calls.get(event.data.name) ?? 0) + 1)
    state.designToolCalls = Object.fromEntries([...calls].sort())
  } catch (error) {
    state.designTools = null
    state.designToolCallsError = error instanceof Error ? error.message : String(error)
  }
  state.manifest = state.manifestPath ? readFileSync(state.manifestPath, 'utf8') : null
  state.spec = (() => { try { return readFileSync(`${worktree}/docs/specs/offline-markdown-search/spec.md`, 'utf8') } catch { return null } })()
  state.detail = completed
  await wait(3000)
  await page.screenshot({ path: `${out}/after-design-host-writes-conclusion.png` })
  log('conclusion', state.conclusion)
  // A decoy reply imports nothing.
  await send('那就开始吧')
  await wait(8000)
  const decoy = await detail(ticket.id)
  state.decoy = { text: '那就开始吧', imported: decoy.design?.handoff?.imported ?? null, tickets: await totalTickets() }
  // The exact import reply before the artifacts are in main is refused with the reply that lands them first.
  await send('按清单做')
  await wait(8000)
  const beforeMerge = await detail(ticket.id)
  state.importBeforeMerge = { imported: beforeMerge.design?.handoff?.imported ?? null, tickets: await totalTickets() }
  await page.screenshot({ path: `${out}/after-design-host-writes-import-before-merge.png` })
  // The exact merge reply lands the design documents and records who merged and which files.
  await send('合并')
  const merged = await waitFor(async () => { const d = await detail(ticket.id); return d.design?.handoff?.merged }, 'the design-artifact merge')
  state.merged = merged
  state.mergeCommits = git('log', '--oneline', '-4')
  state.mergedFiles = merged.head ? git('diff', '--name-only', `${merged.head}~1..${merged.head}`).split('\n').filter(Boolean) : []
  await page.screenshot({ path: `${out}/after-design-host-writes-merged.png` })
  // The exact confirmation imports the landed manifest and creates the Tickets the conclusion promised.
  await send('按清单做')
  const imported = await waitFor(async () => { const d = await detail(ticket.id); return d.design?.handoff?.imported }, 'the manifest import')
  state.imported = imported
  const afterImport = await detail(ticket.id)
  state.afterImport = afterImport.design?.handoff ?? null
  state.tickets = ticketRows().map(t => ({ id: t.id, title: t.title, ended: t.ended?.outcome ?? null,
    handoff: t.handoff ? { feature: t.handoff.feature, key: t.handoff.key } : null,
    started: t.assignments?.some(assignment => assignment.startedAt) ?? false, start_after: t.startAfter ?? [] }))
  await wait(4000)
  await page.screenshot({ path: `${out}/after-design-host-writes-imported.png` })
  state.finishedAt = new Date().toISOString()
  writeFileSync(stateFile, JSON.stringify(state, null, 2))
  log('done', JSON.stringify({ conclusion: state.conclusion, mergedFiles: merged.files, imported: imported.tickets }))
} catch (error) {
  if (state) { state.error = error instanceof Error ? error.message : String(error); state.finishedAt = new Date().toISOString(); writeFileSync(stateFile, JSON.stringify(state, null, 2)) }
  throw error
} finally {
  await browser.close()
}
