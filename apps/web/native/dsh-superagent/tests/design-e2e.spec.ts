/**
 * Dogfood of the design flow documented in `docs/006-deployment.md` ("How to trigger work" and "Local tickets"), run in
 * an isolated copy of this repository and a temporary state directory: `设计：<question>` → design Ticket → interview
 * rounds forwarded through the orchestration Session and the Ticket's panel reply box → host-written glossary, ADR
 * triplet and spec → slice proposal shown in labeled parts with a separate final confirmation → handoff manifest from
 * `feature` and `tickets` → the one-line conclusion → the requester's exact `合并` and `按清单做` → imported Tickets,
 * dependency gates and a started frontier. It also runs the chain's refusals: a message without the prefix, wording the
 * document does not use, another person's identical reply, an import before the merge, incomplete content, and a design
 * session that tries to write or run git.
 *
 * The repository copy is a real `git clone --shared` of this checkout, so the host writes into this repository's own
 * `GLOSSARY.md`, `.agents/notes/implemented/process/` and `docs/specs/` layout; the state directory is the Host
 * fixture's temporary one and every Ticket gets a linked worktree outside this checkout. The design session's
 * submissions are scripted stand-ins for the model turns, so the run needs no API key: the intake, prompt, tool surface,
 * host writer, question forwarding, exact handoff replies, merge and import are production code. Set
 * `DSH_DESIGN_E2E_OUT` to a repository-relative directory to write the reviewable record.
 */
import { execFileSync, spawn as spawnChild } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { createScope } from '@deepseek-ai/dsh-scope'
import ToolRuntime, { type ToolDefinition } from '@deepseek-ai/dsh-tools'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import { designHandoffAction, designSessionPhase, latestReport, type DesignHandoff, type Ticket } from '../src/core/index.ts'
import { designToolNames } from '../src/app/sessions.ts'
import { parseHandoffManifest } from '../src/app/handoff.ts'
import type { DesignManifestTicketInput, DesignSubmission } from '../src/app/design-artifacts.ts'
import type { HandoffDispatchView } from '../src/app/dispatch.ts'
import { realSubprocess } from './fixtures/real-subprocess.ts'
import { gitEnv } from './fixtures/git.ts'
import { designHandoffCommand } from '../src/sources/feishu-im.ts'
import { feishu, feishuEvent, loadDesignPhases, startRuntime, type Host } from './fixtures/host.ts'

const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url))
const FEATURE = 'markdown-link-check'
const SPEC = `docs/specs/${FEATURE}/spec.md`
const MANIFEST_PATH = `docs/specs/${FEATURE}/superagent.yml`
const QUESTION = '设计：给这个仓库加一个本地 Markdown 链接检查命令，只检查仓库里的 Markdown 文件。'

/** The confirmed spec sections, each one physical line so the repository's Markdown prose rule holds. */
const SPEC_SECTIONS = {
  problem_statement: 'Nothing reports a relative Markdown link whose target is missing.',
  solution: 'Add a command that reads Git-tracked Markdown files and reports relative link targets that do not exist.',
  user_stories: 'As a contributor I run one command and see every broken relative link with its file and line.',
  implementation_decisions: 'Resolve link targets relative to the linking file and skip external URLs, mailto targets and pure anchors.',
  testing_decisions: 'Run black-box command tests over a temporary Git repository with real Markdown files.',
  out_of_scope: 'External URLs, Markdown rendering, automatic fixes and non-Markdown files.',
  further_notes: 'The command reports only; it never edits a file.',
}
const GLOSSARY_ENTRY = { term: 'Link hit', term_zh: '链接命中', definition: 'A reported relative link whose target is missing.',
  definition_zh: '被报告的、目标任务缺失的相对链接。' }
const ADR = {
  title: 'Check relative targets literally', title_zh: '按字面检查相对目标',
  problem: 'A check must explain why a link is reported, and a resolved path hides the target the author wrote.',
  problem_zh: '检查必须说明链接为何被报告，而解析后的路径会隐藏作者写出的目标。',
  decision: 'Compare the authored relative target against the repository path directly.',
  decision_zh: '把作者写出的相对目标直接与仓库路径比较。',
  alternatives: '**Resolve first.** It hides the authored target from the report.',
  alternatives_zh: '**先解析。** 报告里会隐藏作者写出的目标。',
  consequences: 'The report names the authored target and no resolution step can silently change it.',
  consequences_zh: '报告指出作者写出的目标，解析步骤无法悄悄改变它。',
}
/** The five slices the interview confirmed, in proposal order. */
const SLICES: DesignManifestTicketInput[] = [
  { key: 'link-scan', title: 'Scan Markdown files and collect link targets', worktree_name: 'link-scan', depends_on: [],
    acceptance: ['Git-tracked Markdown files are read in repository order.',
      'Each inline link, image and reference definition yields its file, line and raw target.',
      'A Markdown file that Git does not track is reported as out of scope, not scanned.'] },
  { key: 'link-target-check', title: 'Resolve targets and report missing files', worktree_name: 'link-target-check',
    depends_on: ['link-scan'],
    acceptance: ['A relative target that names no repository file is reported with its file and line.',
      'External URLs, mailto links, pure anchors, query and fragment suffixes are ignored.',
      'A target that exists but names a directory rather than a file is reported as a broken link.'] },
  { key: 'link-ignore-rules', title: 'Apply the link ignore rules', worktree_name: 'link-ignore-rules',
    depends_on: ['link-target-check'],
    acceptance: ['External URLs, mailto links, pure anchors and HTML comments are ignored.',
      'A query or fragment suffix is removed before the target file is checked, and a target naming a directory is reported.'] },
  { key: 'link-cli', title: 'Add the link-check command line', worktree_name: 'link-cli', depends_on: ['link-target-check'],
    acceptance: ['A single command checks the current repository with no arguments.',
      'Hits print as path:line -> target, sorted by path and line.',
      'The same target repeated in one file is reported once for each link occurrence.'] },
  { key: 'link-exit-codes', title: 'Report the result through exit codes', worktree_name: 'link-exit-codes',
    depends_on: ['link-cli'],
    acceptance: ['Exit 0 when every relative target exists, 1 when any is missing, 2 on a usage or Git error.',
      'The reason for exit 2 is written to stderr.'] },
]
/** A minimal eng-pr body for the design report; design documents are the change, so no UI comparison applies. */
const PR_BODY = '## Summary\n\nThe design documents for the Markdown link check.\n\n### Smallest view\n\n'
  + '- The spec, its glossary terms, one ADR triplet and the handoff manifest.\n\n'
  + '## Evidence\n\n**Not applicable:** the design Ticket changes no UI.\n\n## Merge Danger\n\n**Door:** two-way\n\n'
  + '**Blast Radius:** design documents only.\n'

/** A second, minimal design for the Feishu actor check: one feature, one spec, one slice. */
const FEISHU_FEATURE = 'header-check'
const FEISHU_SECTIONS = {
  problem_statement: 'Nothing reports a source file without the required header.',
  solution: 'Add a command that checks the first line of each source file.',
  user_stories: 'As a contributor I see every file whose first line is not the header.',
  implementation_decisions: 'Read Git-tracked source files and compare their first line.',
  testing_decisions: 'Run black-box command tests over a temporary Git repository.',
  out_of_scope: 'Editing files, other headers and non-source files.',
  further_notes: 'The command reports only.',
}
const FEISHU_MANIFEST_TICKETS: DesignManifestTicketInput[] = [
  { key: 'header-scan', title: 'Scan the source headers', worktree_name: 'header-scan', depends_on: [],
    acceptance: ['A file whose first line is not the header is reported.'] },
  { key: 'header-report', title: 'Report the header findings', worktree_name: 'header-report', depends_on: [],
    acceptance: ['The findings are printed with their file and line.'] },
]

/** Runs git in `cwd` with an explicit identity and the test environment, returning its trimmed stdout. */
const git = (cwd: string, ...args: string[]): string => execFileSync('git',
  ['-c', 'user.name=Design Drill', '-c', 'user.email=design-drill@example.com', ...args],
  { cwd, encoding: 'utf8', env: gitEnv(), stdio: ['ignore', 'pipe', 'pipe'] }).trim()

/** Waits for a value a background listener records, then returns it. */
async function waitFor<T>(read: () => T | undefined, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = read()
    if (value !== undefined) return value
    if (Date.now() > deadline) throw new Error('The design drill waited for a state that did not arrive')
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}

/** The record of the drill: one Markdown section per stage, in the order the stages were first named. */
class DrillRecord {
  private readonly header: string[]
  private readonly order: string[] = []
  private readonly sections = new Map<string, string[]>()
  private current: string[] = []
  constructor(readonly repo: string, readonly state: string) {
    this.header = ['# Design chain dogfood against docs/006-deployment.md', '', `Run at: ${new Date().toISOString()}`, '',
      `Isolated repository (a clone of this checkout): \`${repo}\``,
      `Temporary state directory: \`${state}\``, '',
      'This record walks the design flow described in `apps/web/native/dsh-superagent/docs/006-deployment.md` ("How to trigger '
      + 'work" and "Local tickets") in an isolated repository copy and a temporary state directory. Every started Ticket in '
      + 'this run had its own linked worktree under the temporary state directory. The design session\'s submissions are '
      + 'scripted stand-ins for the model turns, so the run needs no API key; the intake, design prompt and tool surface, host '
      + 'writer, question forwarding, exact handoff replies, one-line conclusion, design-artifact merge and manifest import '
      + 'are the production code path. The interview answers use both forwarding paths the document names: the orchestration '
      + 'Session relay and the design Ticket\'s panel reply box. `合并` and `按清单做` are typed as whole messages into the '
      + 'orchestration Session chat, the conversation that asked for the design. Nothing ran in the shared checkout, and this '
      + 'temporary repository and state directory are removed when the test ends.', '',
      '## Document 006 requirement map', '',
      '- `设计：<question>` opens a design Ticket and not an implementation one — stages 1–2 and the prefix-variants test.',
      '- The interview writes complete glossary, ADR and spec content — stages 3–6.',
      '- A long slice proposal is shown in parts, and a separate final confirmation is required; no manifest exists before it — stage 7.',
      '- The confirmed granularity produces `docs/specs/<feature>/superagent.yml` from `feature` and `tickets`, with the host '
      + 'deriving `spec`, and every field accepted by the importer — stage 7.',
      '- `合并` lands the host-written artifacts on `main` and records who merged them and which files — stages 8–9.',
      '- `按清单做` imports the landed manifest, records each `depends_on` as a start gate and a merge gate, and starts only '
      + 'the frontier, one entry at a time — stage 11 and the two-independent-roots case in stage 12.',
      '- Wording the document does not use (`开始吧`, `合入`, `开工吧`), and `按清单做` before `合并`, change nothing — stage 9.', '']
  }
  stage(title: string): void {
    if (!this.sections.has(title)) { this.sections.set(title, []); this.order.push(title) }
    this.current = this.sections.get(title)!
  }
  step(text: string): void { this.current.push(`- ${text}`) }
  code(text: string): void { this.current.push('', '```text', text.trimEnd(), '```', '') }
  /** Writes the record and the machine-readable facts where `DSH_DESIGN_E2E_OUT` points, when it is set. */
  write(facts: Record<string, unknown>): string | undefined {
    const out = process.env.DSH_DESIGN_E2E_OUT?.trim()
    if (!out) return undefined
    const file = resolve(REPO_ROOT, out, 'design-e2e.md')
    mkdirSync(dirname(file), { recursive: true })
    const lines = [...this.header]
    for (const title of this.order) lines.push(`## ${title}`, '', ...this.sections.get(title)!)
    writeFileSync(file, `${lines.join('\n').trimEnd()}\n`)
    writeFileSync(resolve(dirname(file), 'state.json'), `${JSON.stringify(facts, null, 2)}\n`)
    return file
  }
}

// The drill drives real linked worktrees with POSIX paths; it stays off Windows rather than claim coverage it did not verify.
describe.skipIf(process.platform === 'win32')('design chain end-to-end drill', () => {
  let host: Host
  let root: string
  let repo: string
  let record: DrillRecord
  let sharedHeadBefore: string
  let sharedStatusBefore: string
  const roots: string[] = []
  const facts: Record<string, unknown> = {}

  beforeEach(async () => {
    sharedHeadBefore = git(REPO_ROOT, 'rev-parse', 'HEAD')
    // `-uall` names each file of a new record directory; the default reports that directory as one untracked path.
    sharedStatusBefore = git(REPO_ROOT, 'status', '--porcelain', '-uall')
    root = mkdtempSync(join(tmpdir(), 'design-e2e-'))
    roots.push(root)
    repo = join(root, 'super-agent')
    // A real copy of this checkout: its own refs and index, so a merge in it cannot move the shared repository.
    git(dirname(repo), 'clone', '--quiet', '--shared', '--branch', 'main', '--single-branch', REPO_ROOT, repo)
    host = await startRuntime(undefined, { local: true })
    host.subprocess.spawn = realSubprocess(host.subprocess as never).spawn as never
    const settings = host.runtime.store.settings()
    host.runtime.store.saveSettings({ ...settings, executor: { ...settings.executor, repository: repo,
      prepare: `git -C ${repo} worktree add "$DSH_SUPERAGENT_DIR" -b "agent/$DSH_SUPERAGENT_NAME" main` } })
    record = new DrillRecord(repo, host.directory)
  })

  afterEach(async () => {
    await host.stop()
    for (const path of roots.splice(0)) rmSync(path, { recursive: true, force: true })
  })

  const designTickets = (): Ticket[] => host.runtime.store.tickets.list().filter(ticket => ticket.design !== undefined)
  const ticket = (id: string): Ticket => host.runtime.store.tickets.get(id)!
  /** The design Ticket's persistent Executor Session and its directory. */
  const workerOf = (design: Ticket): string => `worker-${design.id}`
  const directoryOf = (design: Ticket): string => ticket(design.id).execution!.directory!
  /** The inputs a person's answers produced on the Ticket, in order. */
  const answerTexts = (design: Ticket): string[] => ticket(design.id).inputs.flatMap(input => input.kind === 'trigger' && (input.human || input.unverified)
    ? [host.runtime.store.triggers.get(input.triggerId)?.text ?? ''] : [])
  /** Runs one of the main Session's tools, the same path a real orchestration Session uses. */
  const master = async <T>(name: string, args: unknown): Promise<T> => await host.runTool(host.runtime.masterId, name, args) as T
  /** The design session reports one question through the ordinary Attention path and the orchestration Session forwards the answer. */
  const ask = async (design: Ticket, question: string): Promise<void> => {
    const asked = await host.runTool(workerOf(design), 'orchestrator_report', { state: 'progress',
      summary: `需要你决定：${question}`, human_action: question, question_for_trigger_id: design.origin.triggerId }) as {
      attention?: { question: string } }
    expect(asked.attention).toMatchObject({ question })
    await host.runtime.idle()
    expect(ticket(design.id).attention).toMatchObject({ question })
    expect(designSessionPhase(ticket(design.id))).toBe('awaiting-answer')
    expect(host.relays(host.runtime.masterId).some(item => item.kind === 'worker_attention'
      && (item.ticket as { ticket_id: string }).ticket_id === design.id)).toBe(true)
  }
  const answer = async (design: Ticket, text: string): Promise<void> => {
    host.userMessage(text)
    await master('orchestrator_answer', { ticket_id: design.id, text })
    await host.runtime.idle()
    expect(ticket(design.id).attention).toBeUndefined()
    expect(host.deliveries.mock.calls.some(([call]) => call.sessionId === workerOf(design) && call.text.includes(text))).toBe(true)
  }
  const submit = async (design: Ticket, input: DesignSubmission): Promise<Record<string, unknown>> =>
    await host.runTool(workerOf(design), 'orchestrator_design_submit', input)
  /** The design Ticket's state as the panel, cards and API read it. */
  const snapshot = (design: Ticket): Record<string, unknown> => {
    const current = ticket(design.id)
    const report = latestReport(current)
    return { phase: designSessionPhase(current), stage: current.attention ? 'awaiting-answer' : current.ended ? 'ended' : 'working',
      attention: current.attention?.question, assignments: current.assignments.length, report: report?.state,
      spec: current.design?.spec?.path, glossary: current.design?.glossary?.flatMap(item => item.terms),
      adrs: current.design?.adrs?.map(item => item.path), manifest: current.design?.manifest?.path,
      handoff: current.design?.handoff ? { slices: current.design.handoff.slices, frontier: current.design.handoff.frontier,
        conclusion: current.design.handoff.conclusion, merged: !!current.design.handoff.merged,
        imported: current.design.handoff.imported ? { created: current.design.handoff.imported.created,
          keys: current.design.handoff.imported.tickets.map(item => item.key) } : undefined } : undefined,
      ended: current.ended?.outcome }
  }
  /** A proposal question: each part stays under the 1,000-character question limit and asks the person to continue. */
  const partQuestion = (title: string, slices: readonly (typeof SLICES)[number][]): string => {
    const lines = slices.map((slice, index) => `${index + 1}. \`${slice.key}\`（${slice.depends_on.length
      ? `依赖 \`${slice.depends_on.join('`、`')}\`` : '无阻塞'}）：${slice.acceptance.join(' ')}`)
    return `${title}\n${lines.join('\n')}\n这一部分只是一段建议，回答它不会确认整份粒度；回复「继续」看下一段。`
  }

  it('runs the whole design chain in an isolated repository copy', async () => {
    const sharedHead = sharedHeadBefore
    record.stage('0. Isolation')
    record.step(`The drill cloned this checkout into \`${repo}\` and used \`${host.directory}\` as its state directory.`)
    record.step('The clone has its own refs and index; every started Ticket\'s worktree is a linked worktree under the temporary state directory.')
    expect(repo).not.toBe(REPO_ROOT)
    expect(host.directory.startsWith(join(tmpdir()))).toBe(true)
    expect(existsSync(join(repo, 'GLOSSARY.md'))).toBe(true)
    expect(existsSync(join(repo, 'docs/i18n/README.md'))).toBe(true)
    expect(existsSync(join(repo, '.agents/notes/implemented/process'))).toBe(true)
    record.code(`$ git clone --quiet --shared --branch main --single-branch ${REPO_ROOT} ${repo}\n`
      + `$ git -C ${repo} rev-parse --abbrev-ref HEAD  # ${git(repo, 'rev-parse', '--abbrev-ref', 'HEAD')}\n`
      + `$ git -C ${repo} log -1 --format=%s           # ${git(repo, 'log', '-1', '--format=%s')}\n`
      + `$ git -C ${repo} status --porcelain           # ${git(repo, 'status', '--porcelain') || '(clean)'}`)

    // Stage 1: only a person's message that opens with the prefix starts a design Ticket.
    record.stage('1. Intake: only the exact 设计： prefix opens a design Ticket')
    for (const text of ['这个按钮点不动，修一下', '修完以后请设计：一个离线模式', '帮我设计：一个离线模式', '设计：']) {
      host.userMessage(text)
    }
    await host.runtime.idle()
    expect(designTickets()).toHaveLength(0)
    expect(host.runtime.store.tickets.list()).toHaveLength(0)
    record.step('Four messages that are not a `设计：<question>` request opened no Ticket: a bug report, the prefix after '
      + 'other words, a `设计：` inside a sentence, and a prefix with no question after it.')
    record.code('design tickets: 0\ntickets: 0')

    // Stage 2: the request opens a marked design Ticket with the design session and its read-only tool surface.
    record.stage('2. A 设计： request opens a design Ticket')
    host.userMessage(QUESTION)
    const opened = await waitFor(() => designTickets().at(0))
    const worker = workerOf(opened)
    await waitFor(() => host.tools.get(worker)?.get('orchestrator_design_submit'))
    await host.runtime.idle()
    const started = ticket(opened.id)
    expect(started.title).toBe(QUESTION.slice('设计：'.length))
    expect(started.design).toEqual({ question: QUESTION.slice('设计：'.length), at: expect.any(String) })
    expect(started.mandate).toMatchObject({ strength: 'explicit', basis: { via: 'design' } })
    expect(started.attention).toBeUndefined()
    expect(designSessionPhase(started)).toBe('interviewing')
    expect(started.execution?.assignment).toContain('design Ticket')
    expect(started.execution?.assignment).toContain('do not implement product code')
    expect(host.candidates()).toHaveLength(0)
    const prompt = host.prompt(worker)!
    expect(prompt).toContain('You are the design session of a design Ticket.')
    expect(prompt).toContain('A question holds at most 1,000 characters')
    expect(prompt).toContain('An answer to a part never confirms the whole proposal')
    expect(prompt).toContain('ask a separate final question')
    const toolNames = [...(host.tools.get(worker)?.keys() ?? [])]
    expect(toolNames).toEqual(expect.arrayContaining(['orchestrator_design_clone', 'orchestrator_design_submit',
      'orchestrator_report', 'orchestrator_read']))
    for (const absent of ['write', 'edit', 'bash', 'pwsh', 'subagent', 'job_output']) expect(toolNames).not.toContain(absent)
    record.step(`The host opened design Ticket \`${opened.id}\` ("${started.title}") through the design intake, with no `
      + 'candidate card for the orchestration Session to assess, and launched its design session.')
    record.code(`design.question: ${started.design!.question}\nmandate: ${JSON.stringify(started.mandate)}\n`
      + `design.phase: ${designSessionPhase(started)}\nassignment brief: ${started.execution?.assignment}\n`
      + `tools: ${toolNames.join(', ')}`)
    record.step('The design session read the design prompt: it submits structured content, writes no file and runs no git '
      + 'command itself, the host may clone a linked repository read-only for it, and the slice proposal must be shown in parts '
      + 'with a separate final confirmation when it exceeds one question.')

    // Stage 2b: the design session loads the engineering skills by phase, from the shipped catalog.
    record.stage('2b. The design session loads each phase\'s engineering skills')
    const interviewSkills = await host.runTool(worker, 'orchestrator_design_skill', { phase: 'interview' }) as {
      skills: { name: string; provider: string; source: string; content: string }[] }
    expect(interviewSkills.skills.map(skill => skill.name)).toEqual(['eng-grilling', 'eng-domain-modeling'])
    // The body is the shipped skill text, not a prompt paraphrase.
    expect(interviewSkills.skills[0]!.content).toContain('design tree')
    expect(interviewSkills.skills[0]!.provider).toBe('dsh-engineering')
    expect(interviewSkills.skills[0]!.source).toBe('bundled')
    expect(ticket(opened.id).design!.skillLoads).toMatchObject([
      { phase: 'interview', name: 'eng-grilling', provider: 'dsh-engineering', source: 'bundled' },
      { phase: 'interview', name: 'eng-domain-modeling', provider: 'dsh-engineering', source: 'bundled' }])
    // The host refuses a phase's work until that phase's skill loaded; a missing phase is not silently skipped.
    const phaseGate = await host.runTool(worker, 'orchestrator_design_submit',
      { kind: 'spec', feature: FEATURE, sections: SPEC_SECTIONS }).then(() => undefined, (error: unknown) => (error as Error).message)
    expect(phaseGate).toContain('Load the spec skill first')
    expect(ticket(opened.id).design?.spec).toBeUndefined()
    // The Ticket report reads the recorded loads, so a person or agent sees which skill governed the interview.
    const reportResource = JSON.stringify(await host.runTool(worker, 'orchestrator_read',
      { resource: `ticket/${opened.id}/result`, offset: 0 }))
    expect(reportResource).toContain('Loaded design skills')
    expect(reportResource).toContain('eng-grilling (dsh-engineering, bundled')
    record.step('The session loaded `eng-grilling` and `eng-domain-modeling` for the interview phase. The tool returned the '
      + 'shipped skill bodies (the grilling body starts from the design tree), and the host recorded both loads with their '
      + 'provider and bundled source on the Ticket; the Ticket report lists them by phase.')
    record.code(`interview skills: ${interviewSkills.skills.map(skill => `${skill.name} (${skill.provider}, ${skill.source})`).join(', ')}\n`
      + `recorded loads: ${JSON.stringify(ticket(opened.id).design!.skillLoads)}\n`
      + `spec before its skill: ${phaseGate}`)

    // Stage 3: interview rounds cross the orchestration Session into the same persistent design session.
    record.stage('3. Interview rounds forwarded through the orchestration Session')
    await ask(opened, '范围：只检查仓库里的 Markdown 文件，外部 URL、mailto 和纯锚点跳过，可以吗？')
    await answer(opened, '可以：只查仓库里的 Markdown 文件，跳过外部 URL、mailto 和纯锚点。')
    await ask(opened, '命令行只用一条命令、不带参数检查当前仓库，命中按 path:line -> target 输出，行不行？')
    await answer(opened, '行：一条命令检查当前仓库，按 path:line -> target 输出。')
    // The document also names the design Ticket's panel reply box as a verified local answer: it is the operator's own
    // authenticated message, so it arrives as a human follow-up rather than the main Session's unverified relay.
    await ask(opened, '报告里每一行给出什么？')
    const panelThread = ticket(opened.id).channels.find(channel => channel.source === 'local')!.thread
    const panelReply = await host.api('POST', 'local/followups', { thread: panelThread, text: '每行给出 path:line -> target。' })
    expect(panelReply.status).toBe(200)
    await host.runtime.idle()
    expect(ticket(opened.id).attention).toBeUndefined()
    const panelInput = ticket(opened.id).inputs.at(-1)
    expect(panelInput).toMatchObject({ kind: 'trigger', human: true })
    expect(host.deliveries.mock.calls.some(([call]) => call.sessionId === worker
      && call.text.includes('每行给出 path:line -> target。'))).toBe(true)
    const afterInterview = ticket(opened.id)
    expect(answerTexts(opened)).toEqual(['可以：只查仓库里的 Markdown 文件，跳过外部 URL、mailto 和纯锚点。',
      '行：一条命令检查当前仓库，按 path:line -> target 输出。', '每行给出 path:line -> target。'])
    expect(afterInterview.assignments).toHaveLength(1)
    expect(host.agents.has(worker)).toBe(true)
    record.step('Three questions reached the orchestration Session as `worker_attention` relays. Two answers were forwarded '
      + 'with `orchestrator_answer` as the documented unverified local relay; the third was the operator\'s own panel reply, '
      + 'received through `local/followups` as a `human` Input. Each answer cleared the open question and continued the same '
      + 'Assignment, so the interview context stayed in one place.')
    record.code(`answers in order:\n${answerTexts(opened).map(text => `  - ${text}`).join('\n')}\n`
      + `third answer route: panel reply (human=${String(panelInput && (panelInput as { human?: boolean }).human)})\n`
      + `assignments: ${afterInterview.assignments.length}\nworker session exists: ${host.agents.has(worker)}\n`
      + `attention: ${JSON.stringify(afterInterview.attention ?? null)}`)

    // Stage 4: the design session cannot write or run git; only the structured submit tool exists.
    record.stage('4. The design session cannot write a file or run git')
    const toolRefusals: string[] = []
    for (const tool of ['write', 'edit', 'bash', 'pwsh', 'subagent']) {
      const message = await host.runTool(worker, tool, {}).then(() => undefined, (error: unknown) => (error as Error).message)
      expect(message).toContain('not registered')
      toolRefusals.push(`${tool}: ${message}`)
    }
    // The same allow list through DSH's real tool registry: only the read-only tools survive the design restriction.
    const ctx = new Context()
    ctx.reflect.provide('systemPrompt', { tools: () => ({ definitions: [], knownNames: [] }) })
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(NativeToolRegistry)
    const define = (name: string): ToolDefinition => ({ name, description: name, parameters: { type: 'object', properties: {} },
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: String(value) }] },
      execute: async () => name })
    for (const name of ['read', 'write', 'edit', 'bash', 'pwsh', 'glob', 'grep', 'subagent', 'job_output', 'web_search', 'web_fetch']) {
      ctx.tools.register(define(name))
    }
    let scope: ReturnType<typeof createScope> | undefined
    const key = { id: 'worker-design-drill' as SessionId } as Agent
    await ctx.plugin(Object.assign((inner: Context) => { scope = createScope(inner, key) }, { inject: ['tools', 'systemPrompt'] }))
    scope!.ctx.tools.restrict({ allow: designToolNames(['read', 'write', 'edit', 'bash', 'pwsh', 'glob', 'grep', 'subagent', 'job_output',
      'web_search', 'web_fetch']) })
    for (const removed of ['write', 'edit', 'bash', 'pwsh', 'subagent', 'job_output']) expect(ctx.tools.get(removed, key)).toBeUndefined()
    expect(ctx.tools.get('read', key)).toBeDefined()
    // The design session has no shell; web_fetch stays for a single public file, and the host's clone tool is its git path.
    expect(ctx.tools.get('web_fetch', key)).toBeDefined()
    expect(ctx.tools.get('web_search', key)).toBeDefined()
    await ctx.fiber.dispose()
    record.step('The design Session had no `write`, `edit`, `bash`, `pwsh` or subagent tool: calling one is refused as not '
      + 'registered, and DSH\'s real tool registry drops each after `designToolNames` restricts the design view. Its only '
      + 'git access is the host\'s `orchestrator_design_clone`, which runs the read-only clone itself.')
    record.code(`${toolRefusals.join('\n')}\n` + `real registry keeps: read, web_search, web_fetch; `
      + `drops: write, edit, bash, pwsh, subagent, job_output\n`
      + `orchestrator_design_submit is the only writer: ${toolNames.includes('orchestrator_design_submit')}\n`
      + `host clone tool: ${toolNames.includes('orchestrator_design_clone')}`)

    // Stage 5: an incomplete or invalid submission is refused before anything reaches the branch.
    record.stage('5. Content incomplete or unsafe is refused and writes nothing')
    // The spec and slicing skills are loaded, so each refusal below is the content rule it names, not a missing skill.
    await loadDesignPhases(host, opened.id, 'spec', 'slicing')
    const directory = directoryOf(opened)
    /** The error a refused submission threw, asserted against the expected reason and kept for the record. */
    const failure = async (promise: Promise<unknown>, expected: string): Promise<string> => {
      const message = await promise.then(() => undefined, (error: unknown) => (error as Error).message)
      expect(message).toContain(expected)
      // A tool-schema refusal is a JSON issue list; the host refusal recorded next to it names the missing field.
      return message!.startsWith('[') ? `tool schema refused (${message!.length} characters of validation detail)` : message!
    }
    /** A refused path must have neither a file nor a commit on the design branch at this checkpoint. */
    const absent = (path: string): string => {
      expect(existsSync(join(directory, path))).toBe(false)
      expect(git(directory, 'log', '--format=%s', 'main..HEAD', '--', path)).toBe('')
      return `${path}: no file, no commit`
    }
    const refusals: string[] = []
    // The tool schema refuses a blank field before the host writer runs; the host writer refuses it too when called directly.
    refusals.push(await failure(submit(opened, { kind: 'spec', feature: FEATURE,
      sections: { ...SPEC_SECTIONS, further_notes: '  ' } }), 'too_small'))
    refusals.push(await failure(host.runtime.submitDesignArtifact(opened.id, { kind: 'spec', feature: FEATURE,
      sections: { ...SPEC_SECTIONS, further_notes: '  ' } }), 'spec.sections.further_notes must not be empty'))
    const absentSpec = absent(SPEC)
    // A feature slug shaped like a path would name `docs/escape/spec.md`; the host refuses the slug, so neither it nor a
    // commit exists. Later submissions create other paths, so this checkpoint is the evidence.
    refusals.push(await failure(submit(opened, { kind: 'spec', feature: '../escape', sections: SPEC_SECTIONS }),
      'kebab-case feature slug'))
    const absentEscape = absent('docs/escape/spec.md')
    refusals.push(await failure(submit(opened, { kind: 'manifest', feature: FEATURE, tickets: [...SLICES] }),
      'Submit the confirmed spec'))
    const absentManifest = absent(MANIFEST_PATH)
    refusals.push(await failure(submit(opened, { kind: 'adr', adr: { ...ADR, title_zh: '' } }), 'too_small'))
    refusals.push(await failure(host.runtime.submitDesignArtifact(opened.id, { kind: 'adr', adr: { ...ADR, title_zh: '' } }),
      'adr.title_zh must not be empty'))
    const adrStem = `.agents/notes/implemented/process/${new Date().toISOString().slice(0, 10)}-check-relative-targets-literally`
    const absentAdr = ['.md', '.zh.md', '.i18n.yaml'].map(suffix => absent(`${adrStem}${suffix}`))
    refusals.push(await failure(submit(opened, { kind: 'glossary', entries: [{ ...GLOSSARY_ENTRY, definition_zh: '' }] }),
      'too_small'))
    refusals.push(await failure(host.runtime.submitDesignArtifact(opened.id, { kind: 'glossary',
      entries: [{ ...GLOSSARY_ENTRY, definition_zh: '' }] }), 'glossary.definition_zh must not be empty'))
    expect(readFileSync(join(directory, 'GLOSSARY.md'), 'utf8')).not.toContain('**Link hit**')
    expect(git(directory, 'log', '--format=%s', 'main..HEAD', '--', 'GLOSSARY.md')).toBe('')
    expect(ticket(opened.id).design?.spec).toBeUndefined()
    // No refusal left a file, an untracked file or a commit on the design branch.
    const refusalStatus = git(directory, 'status', '--porcelain')
    expect(refusalStatus).toBe('')
    expect(git(directory, 'log', '--format=%s', 'main..HEAD')).toBe('')
    record.step('An empty spec section, a path-shaped feature slug, a manifest before the spec, a one-language ADR and a '
      + 'glossary entry missing a field were each refused. At that checkpoint the worktree was clean and the branch held '
      + 'no commit: the refused specs, manifest, ADR triplet and glossary change had neither a file nor a commit, and the '
      + 'path-shaped slug did not create `docs/escape/spec.md`. The session supplies content only; the host owns every path.')
    record.code(`refusals:\n  ${refusals.join('\n  ')}\n\n`
      + `checkpoint (before any successful submission):\n  worktree status: ${refusalStatus || '(clean)'}\n`
      + `  commits on main..HEAD: none\n  ${absentSpec}\n  ${absentEscape}\n  ${absentManifest}\n  ${absentAdr.join('\n  ')}\n`
      + `  GLOSSARY.md: no term, no commit`)

    // Stage 6: the host writes and commits the glossary, ADR triplet and spec on the design branch.
    record.stage('6. The host writes and commits the interview artifacts')
    const glossary = await submit(opened, { kind: 'glossary', entries: [GLOSSARY_ENTRY] })
    expect(glossary).toMatchObject({ kind: 'glossary', terms: ['Link hit'] })
    expect(readFileSync(join(directory, 'GLOSSARY.md'), 'utf8')).toContain('**Link hit** (链接命中)')
    expect(readFileSync(join(directory, 'GLOSSARY.md'), 'utf8')).toContain('**Design session**')
    const adr = await submit(opened, { kind: 'adr', adr: ADR })
    expect(adr).toMatchObject({ kind: 'adr', slug: 'check-relative-targets-literally' })
    const spec = await submit(opened, { kind: 'spec', feature: FEATURE, title: 'Local Markdown link check', sections: SPEC_SECTIONS })
    expect(spec).toMatchObject({ kind: 'spec', feature: FEATURE, files: [SPEC] })
    expect(readFileSync(join(directory, SPEC), 'utf8')).toContain('## Problem Statement')
    const artifactCommits = git(directory, 'log', '--format=%s', 'main..HEAD').split('\n')
    expect(artifactCommits.some(line => line.includes('docs: add design glossary terms (Link hit)'))).toBe(true)
    expect(artifactCommits.some(line => line.includes('docs: record Check relative targets literally'))).toBe(true)
    expect(artifactCommits.some(line => line.includes(`docs: specify ${FEATURE}`))).toBe(true)
    const adrPath = ticket(opened.id).design!.adrs![0]!.path
    const adrFiles = [adrPath, adrPath.replace(/\.md$/u, '.zh.md'), adrPath.replace(/\.md$/u, '.i18n.yaml')]
    for (const file of adrFiles) expect(existsSync(join(directory, file))).toBe(true)
    record.step('The host appended one definition-only glossary term to the repository glossary, wrote the complete ADR '
      + 'triplet under `.agents/notes/implemented/process/`, and wrote the seven-section spec at its fixed path. Each '
      + 'artifact is one commit on the design Ticket branch, authored by the host.')
    record.code(`$ git log --format='%s' main..HEAD\n${artifactCommits.map(line => `  ${line}`).join('\n')}\n\n`
      + `glossary: ${ticket(opened.id).design!.glossary!.flatMap(item => item.terms).join(', ')}\n`
      + `adr triplet: ${adrFiles.join(', ')}\nspec: ${SPEC}`)

    // Stage 8: the long slice proposal is shown in parts, no part confirms it, and only the final round authorizes the manifest.
    record.stage('7. Slice proposal in labeled parts, then one separate final confirmation')
    // The slicing skill loaded before this stage; the host records the phases in load order.
    expect(ticket(opened.id).design!.skillLoads?.map(load => load.phase)).toEqual(['interview', 'interview', 'spec', 'slicing'])
    const checkpoint = (label: string): void => {
      const current = ticket(opened.id)
      expect(current.design?.manifest).toBeUndefined()
      expect(existsSync(join(directory, MANIFEST_PATH))).toBe(false)
      record.step(`Checkpoint "${label}": no manifest record and no manifest file on the branch.`)
    }
    const wholeProposal = `${SLICES.map(slice => `\`${slice.key}\`（${slice.depends_on.length
      ? `依赖 \`${slice.depends_on.join('`、`')}\`` : '无阻塞'}）：${slice.acceptance.join(' ')}`).join('\n')}`
    expect(wholeProposal.length).toBeGreaterThan(1000)
    const partOne = partQuestion('第一段：先看前两组切片（整份建议共 2 段，共 5 个切片）。', SLICES.slice(0, 2))
    expect(partOne.length).toBeLessThanOrEqual(1000)
    await ask(opened, partOne)
    checkpoint('after part 1 is shown')
    await answer(opened, '继续')
    const partTwo = partQuestion('第二段：看后三组切片（这是最后一段）。', SLICES.slice(2))
    expect(partTwo.length).toBeLessThanOrEqual(1000)
    await ask(opened, partTwo)
    checkpoint('after part 2 is shown')
    // The person answers the last part with a confirmation; the prompt says a part's answer is never the whole confirmation.
    await answer(opened, '确认整份建议')
    checkpoint('after the last part was answered with 确认整份建议')
    const finalQuestion = `整份建议共 5 个切片：${SLICES.map(slice => `\`${slice.key}\`（${slice.depends_on.length
      ? `依赖 \`${slice.depends_on.join('`、`')}\`` : '无阻塞'}）`).join('、')}。请确认或调整整份粒度。`
    expect(finalQuestion.length).toBeLessThanOrEqual(1000)
    await ask(opened, finalQuestion)
    checkpoint('after the separate final question is shown')
    await answer(opened, '确认，按这个粒度做')
    // The session supplies only the feature and the slices; a `spec` field of its own is not part of the submission. The
    // tool schema refuses it, so the person reads the spec path the host derived rather than one the model chose.
    const chosenSpec = await host.runTool(worker, 'orchestrator_design_submit', { kind: 'manifest', feature: FEATURE,
      tickets: [...SLICES], spec: 'docs/specs/elsewhere/spec.md' })
      .then(() => undefined, (error: unknown) => (error as Error).message)
    expect(chosenSpec).toContain('spec')
    expect(ticket(opened.id).design?.manifest).toBeUndefined()
    expect(existsSync(join(directory, MANIFEST_PATH))).toBe(false)
    const manifest = await submit(opened, { kind: 'manifest', feature: FEATURE, tickets: [...SLICES] })
    expect(manifest).toMatchObject({ kind: 'manifest', feature: FEATURE, tickets: SLICES.map(slice => slice.key),
      files: [MANIFEST_PATH] })
    const committedManifest = readFileSync(join(directory, MANIFEST_PATH), 'utf8')
    // The committed file is the importer's exact contract: every submitted field, and the spec path the host derived.
    expect(parseHandoffManifest(committedManifest)).toEqual({
      feature: FEATURE, spec: SPEC, source: 'spec',
      tickets: SLICES.map(slice => ({ key: slice.key, title: slice.title, worktreeName: slice.worktree_name,
        dependsOn: [...slice.depends_on], acceptance: [...slice.acceptance] })),
    })
    expect(committedManifest).toContain(`spec: ${SPEC}\n`)
    expect(ticket(opened.id).design?.manifest?.tickets.map(entry => entry.key)).toEqual(SLICES.map(slice => slice.key))
    record.step(`The five-slice proposal (${wholeProposal.length} characters) arrived in two labeled parts (${partOne.length} and ${partTwo.length} characters), `
      + `then the person answered the last part with "确认整份建议" and still no manifest existed. The design session asked a `
      + `separate whole-proposal question (${finalQuestion.length} characters); only its confirmation was followed by the `
      + '`kind: manifest` submission. A submission that tried to choose its own `spec` path was refused before anything was '
      + 'written. The accepted submission carried exactly `feature` and `tickets`; the host derived the `spec` path, parsed '
      + 'the rendered YAML with the importer, wrote and committed it.')
    record.code(`session-supplied spec refused: ${chosenSpec}\nderived manifest spec: ${SPEC}\n`
      + `importer fields: feature, spec, source, tickets[key, title, worktree_name, depends_on, acceptance]\n`)
    record.code(`whole proposal (${wholeProposal.length} chars, too long for one 1,000-character question):\n${wholeProposal}\n\npart 1 (${partOne.length} chars):\n${partOne}\n\npart 2 (${partTwo.length} chars):\n${partTwo}\n\n`
      + `final question (${finalQuestion.length} chars):\n${finalQuestion}\n\n`
      + `manifest commit: ${git(directory, 'log', '--format=%s', '-1')}\nmanifest:\n${committedManifest}`)
    facts.proposal = { wholeLength: wholeProposal.length, parts: [partOne, partTwo], finalQuestion, prematureAnswer: '确认整份建议', confirmed: '确认，按这个粒度做' }

    // Stage 9: a ready report states the manifest's own conclusion; the design Ticket waits for the requester's exact replies.
    record.stage('8. One-line conclusion and a completed design Ticket')
    const ready = await host.runTool(worker, 'orchestrator_report',
      { state: 'ready', summary: 'design finished', pr: { body: PR_BODY, ui: false } }) as {
      design_handoff?: DesignHandoff }
    const handoff = ticket(opened.id).design!.handoff!
    expect(ready.design_handoff).toMatchObject({ frontier: 'link-scan', slices: SLICES.map(slice => slice.key) })
    expect(handoff.conclusion).toBe(`设计完成：共 5 个切片，最先能做的是 \`link-scan\`；回复「合并」把设计产物并入 main，再回复「按清单做」开始。`)
    expect(ticket(opened.id).ended).toMatchObject({ outcome: 'completed' })
    await host.runtime.idle()
    const relayed = host.relays(host.runtime.masterId).find(item => item.kind === 'worker_report'
      && (item.ticket as { ticket_id: string }).ticket_id === opened.id)
    const body = String(relayed?.summary)
    expect(body).toContain('design finished')
    expect(body).toContain(SPEC)
    expect(body).toContain('Slices in dependency order:')
    expect(body).toContain('Frontier: `link-scan`')
    expect(body).toContain(handoff.conclusion)
    expect(body).toContain('回复「合并」')
    expect(body).toContain('回复「按清单做」')
    expect(host.runtime.pendingMerges().waiting.map(item => item.title)).not.toContain(ticket(opened.id).title)
    record.step('The host derived the conclusion from the manifest it wrote, not from the report text, and stated it in '
      + 'the orchestration Session. The design Ticket ended `completed` and is not on the ordinary merge worklist.')
    record.code(`conclusion: ${handoff.conclusion}\nended: ${JSON.stringify(ticket(opened.id).ended)}\n`
      + `design.phase: ${designSessionPhase(ticket(opened.id))}\nslices: ${handoff.slices.join(', ')}\nfrontier: ${handoff.frontier}`)
    facts.conclusion = handoff.conclusion
    facts.designTicket = snapshot(opened)

    // Stage 10: only the requester's exact replies move the handoff, and only after the merge.
    record.stage('9. The exact handoff replies, and everyone else')
    const ordinaryMerge = await host.runTool(host.runtime.masterId, 'orchestrator_ticket_merge', { ticket_id: opened.id })
      .then(() => undefined, (error: unknown) => (error as Error).message)
    expect(ordinaryMerge).toContain('exact 合并')
    expect(ticket(opened.id).merged).toBeUndefined()
    record.step('The ordinary merge tool refused the design Ticket even though it ended completed: only the requester\'s '
      + 'exact `合并` merges design artifacts. The ordinary import path also refuses the design manifest below.')
    record.code(`ordinary merge refusal: ${ordinaryMerge}`)
    // Wording the document does not use is ordinary conversation: none of it merges, imports or opens a Ticket.
    const decoys = ['开始吧', '合入', '开工吧']
    for (const decoy of decoys) {
      host.userMessage(decoy)
      await host.runtime.idle()
      expect(ticket(opened.id).design!.handoff!.imported).toBeUndefined()
      expect(ticket(opened.id).design!.handoff!.merged).toBeUndefined()
      expect(host.runtime.store.tickets.list()).toHaveLength(1)
    }
    host.userMessage('按清单做')
    const mergeFirstAnswer = await waitFor(() => {
      const text = host.lastInjected(host.runtime.masterId)
      return text?.includes('设计产物还没进 main') ? text : undefined
    })
    expect(ticket(opened.id).design!.handoff!.imported).toBeUndefined()
    expect(host.runtime.store.tickets.list()).toHaveLength(1)
    record.step('Three decoys the document does not use — `开始吧`, `合入` and `开工吧` — merged nothing, imported nothing and '
      + 'opened no Ticket. `按清单做` before the merge created no Ticket and answered that `合并` comes first.')
    // Another person's identical words do not act; the requester is the local operator here.
    const stranger = await host.runtime.designHandoffCommand('merge', { source: 'feishu', id: 'ou_bob' })
    expect(stranger).toBeUndefined()
    expect(ticket(opened.id).design!.handoff!.merged).toBeUndefined()
    record.code(`decoys ${decoys.map(decoy => `\`${decoy}\``).join(', ')}: imported=${JSON.stringify(ticket(opened.id).design!.handoff!.imported ?? null)}; merged=${String(!!ticket(opened.id).design!.handoff!.merged)}; tickets=${host.runtime.store.tickets.list().length}\n`
      + `按清单做 before 合并: imported=${JSON.stringify(ticket(opened.id).design!.handoff!.imported ?? null)}; tickets=${host.runtime.store.tickets.list().length}\n`
      + `  answer: ${mergeFirstAnswer}\n`
      + `合并 from feishu:ou_bob: ${String(stranger)}; merged=${String(!!ticket(opened.id).design!.handoff!.merged)}`)
    record.step('The same `合并` from another person (`feishu:ou_bob`) found no handoff to act on: only the design '
      + 'request\'s requester moves the artifacts.')
    // The exact 合并, through the orchestration Session's design intake, lands the host-written documents.
    host.userMessage('合并')
    const merged = await waitFor(() => ticket(opened.id).design!.handoff!.merged)
    expect(merged.by).toEqual({ source: 'local', id: 'operator' })
    expect(merged.target).toBe('main')
    for (const path of ['GLOSSARY.md', SPEC, MANIFEST_PATH, ...adrFiles, `.dsh-superagent/pr/${opened.id}.md`]) {
      expect(merged.files).toContain(path)
      expect(git(repo, 'cat-file', '-e', `main:${path}`)).toBe('')
    }
    expect(git(repo, 'show', `main:${MANIFEST_PATH}`)).toBe(committedManifest.trim())
    // The merge is a readable record, not only in-memory state: the local archive receives the lifecycle section the
    // panel reads, with the target branch, commit and person.
    const archivePath = ticket(opened.id).channels.find(channel => channel.source === 'local')!.address.file!
    // The merge record is written right after the Ticket's merge flag, so wait for the archive rather than race it.
    const archive = await waitFor(() => {
      const text = readFileSync(archivePath, 'utf8')
      return text.includes('已合并 / Merged') ? text : undefined
    })
    expect(archive).toContain('已合并 / Merged')
    expect(archive).toContain('- status: merged')
    expect(archive).toContain('- target: main')
    expect(archive).toContain('- by: operator')
    record.step('The requester\'s exact `合并` fast-forwarded the design branch into `main` of the clone; every '
      + 'host-written file, including the committed PR body, is on `main`. The local archive records the merge with its '
      + 'target, commit and the person who asked, so the landing is queryable after the run.')
    record.code(`$ git -C ${repo} log -1 --format=%s main\n${git(repo, 'log', '-1', '--format=%s', 'main')}\n\n`
      + `merged.by: ${JSON.stringify(merged.by)}\nmerged.target: ${merged.target}\nmerged.branch: ${merged.branch}\n`
      + `files:\n${merged.files.map(file => `  ${file}`).join('\n')}\n\n`
      + `archive record:\n${archive.split('\n').filter(line => line.includes('Merged') || line.startsWith('- ')).slice(-6).join('\n')}`)
    facts.merge = { by: merged.by, target: merged.target, branch: merged.branch, files: merged.files }

    // Stage 10.5: repository checks on the landed documents.
    record.stage('10. Repository checks on the landed documents')
    const tsx = join(REPO_ROOT, 'node_modules/.bin/tsx')
    const gate = (paths: readonly string[]): { ok: boolean; output: string } => {
      try {
        return { ok: true, output: execFileSync(tsx, [join(repo, 'scripts/verify-translation-pairing.ts'), ...paths],
          { cwd: repo, encoding: 'utf8', env: gitEnv(), stdio: ['ignore', 'pipe', 'pipe'] }).trim() }
      } catch (error) {
        const failure = error as { stdout?: string; stderr?: string }
        return { ok: false, output: `${failure.stdout ?? ''}${failure.stderr ?? ''}`.trim() }
      }
    }
    // The clone needs this checkout's installed modules to run its scripts; that is a tool aid, not part of the artifact.
    execFileSync('ln', ['-sfn', join(REPO_ROOT, 'node_modules'), join(repo, 'node_modules')])
    const adrGate = gate([adrPath])
    expect(adrGate.ok, adrGate.output).toBe(true)
    const specGate = gate([SPEC])
    if (!specGate.ok) {
      record.step('The landed ADR triplet passes the repository pairing gate. The single-language spec does not: the '
        + 'repository requires `docs/**` documents to merge as a bilingual pair, while a design submission carries one '
        + 'language. This is recorded as an unfixed item owned by the design-language contract and the documentation owner; '
        + 'the drill does not bypass the gate or invent a translation.')
      record.code(`$ pnpm run verify-translation-pairing ${adrPath}\n${adrGate.output || '(ok)'}\n\n`
        + `$ pnpm run verify-translation-pairing ${SPEC}\n${specGate.output}`)
    }
    facts.documentGates = { adr: adrGate, spec: specGate }

    // Stage 11: the ordinary import still refuses the design manifest; the requester's exact reply imports it and starts the frontier.
    record.stage('11. 按清单做 imports the landed manifest and starts the frontier')
    const ordinaryImport = await master('orchestrator_handoff_import', { path: MANIFEST_PATH })
      .then(() => undefined, (error: unknown) => (error as Error).message)
    expect(ordinaryImport).toContain('belongs to design Ticket')
    host.userMessage('按清单做')
    const imported = await waitFor(() => ticket(opened.id).design!.handoff!.imported)
    await host.runtime.idle()
    expect(imported).toMatchObject({ feature: FEATURE, created: 5, reused: 0 })
    expect(imported.tickets.map(entry => entry.key)).toEqual(SLICES.map(slice => slice.key))
    const created = imported.tickets.map(entry => ticket(entry.ticket_id))
    for (const [index, entry] of created.entries()) expect(entry.handoff).toMatchObject({ feature: FEATURE, key: SLICES[index]!.key })
    const importView = await host.runtime.importHandoff({ path: MANIFEST_PATH }).then(() => undefined, (error: unknown) => (error as Error).message)
    expect(importView).toContain('belongs to design Ticket')
    await waitFor(() => created[0]!.assignments.some(assignment => assignment.startedAt) || undefined)
    expect(ticket(created[0]!.id).handoff?.key).toBe('link-scan')
    expect(created[1]!.assignments.some(assignment => assignment.startedAt)).toBe(false)
    // Every depends_on is both a start gate and a merge gate, and the dispatch starts one entry at a time.
    const ids = new Map(created.map(item => [item.handoff!.key, item.id]))
    for (const [index, slice] of SLICES.entries()) {
      // An empty gate list is stored as absent, so the frontier has neither a start nor a merge gate.
      const expected = slice.depends_on.length ? slice.depends_on.map(key => ids.get(key)) : undefined
      expect(created[index]!.startAfter).toEqual(expected)
      expect(created[index]!.blockedBy).toEqual(expected)
    }
    expect(created.filter(item => item.assignments.some(assignment => assignment.startedAt))).toHaveLength(1)
    const dispatch = host.runtime.handoffDispatches(FEATURE)[0] as HandoffDispatchView
    expect(dispatch.parallel).toBe(1)
    expect(dispatch.current?.ticket_id).toBe(created[0]!.id)
    expect(dispatch.started.map(view => created.find(item => item.id === view.ticket_id)!.handoff!.key)).toContain('link-scan')
    // Only started Tickets hold a prepared worktree. An imported Ticket has an execution directory path at creation, so
    // the check looks for the linked checkout itself, not the path.
    const prepared = host.runtime.store.tickets.list().filter(item => item.execution?.directory
      && existsSync(join(item.execution.directory, '.git')))
    // The design Ticket's exact `合并` removed its checkout with the merge, so the frontier is the one worktree left.
    expect(prepared.map(item => item.id)).toEqual([created[0]!.id])
    expect(ticket(opened.id).cleaned).toBeDefined()
    const launchedKeys = prepared.map(item => item.design ? 'design Ticket' : item.handoff?.key ?? item.id)
    const unstartedKeys = created.slice(1).map(item => item.handoff!.key)
    record.step('The ordinary import refused the design manifest with the design-Ticket reason; the exact `按清单做` '
      + `created ${imported.created} Tickets from the landed manifest in dependency order and started the frontier \`link-scan\`. The `
      + 'next slice kept both its `startAfter` start gate and its `blockedBy` merge gate, so it waits for the first to '
      + 'merge; exactly one imported Ticket started. The design Ticket\'s merge removed its own checkout, so `link-scan` had '
      + 'the only prepared worktree and the unstarted Tickets had none.')
    record.code(`worktrees: ${launchedKeys.join(', ')}\nnot started, no worktree: ${unstartedKeys.join(', ')}`)
    record.code(`ordinary import refusal: ${ordinaryImport}\nimport: ${JSON.stringify(imported.tickets)}\n`
      + `started: ${created.filter(item => item.assignments.some(assignment => assignment.startedAt)).map(item => item.handoff!.key).join(', ')}\n`
      + `start gates / merge gates: ${created.map(item => `${item.handoff!.key} -> start [${(item.startAfter ?? []).join(', ')}], merge [${(item.blockedBy ?? []).join(', ')}]`).join('\n                     ')}\n`
      + `started count: ${created.filter(item => item.assignments.some(assignment => assignment.startedAt)).length}\n`
      + `dispatch: ${JSON.stringify({ state: dispatch.state, parallel: dispatch.parallel, current: dispatch.current?.ticket_id,
        frontier: dispatch.frontier.length, started: dispatch.started.length })}`)
    facts.import = imported
    facts.dispatch = { state: dispatch.state, frontier: dispatch.frontier.map(view => view.ticket_id),
      current: dispatch.current?.ticket_id }

    // Stage 12: another person's real Feishu reply does not act on a Feishu design Ticket; the requester's does.
    record.stage('12. Another person over real Feishu messages')
    host.runtime.receive(feishu('950', '设计：给这个仓库加一个文件头检查。'))
    const feishuTicket = await waitFor(() => designTickets().find(item => item.id !== opened.id))
    const feishuWorker = workerOf(feishuTicket)
    await waitFor(() => host.tools.get(feishuWorker)?.get('orchestrator_design_submit'))
    await loadDesignPhases(host, feishuTicket.id, 'interview', 'spec', 'slicing')
    await host.runTool(feishuWorker, 'orchestrator_design_submit',
      { kind: 'spec', feature: FEISHU_FEATURE, title: 'Source header check', sections: FEISHU_SECTIONS })
    await host.runTool(feishuWorker, 'orchestrator_design_submit',
      { kind: 'manifest', feature: FEISHU_FEATURE, tickets: FEISHU_MANIFEST_TICKETS })
    await host.runTool(feishuWorker, 'orchestrator_report', { state: 'ready', summary: 'design finished' })
    await waitFor(() => ticket(feishuTicket.id).design?.handoff)
    // The exact reply is parsed by the Source's own function from a real Feishu event; Bob's identity is not the requester.
    const bobEvent = feishuEvent('951', '@_user_1 合并', { root_id: 'om_950', sender_id: 'ou_bob' })
    expect(designHandoffAction(bobEvent.text)).toBe('merge')
    const bobAction = designHandoffCommand(bobEvent)
    expect(bobAction).toBe('merge')
    const bobOutcome = await host.runtime.designHandoffOnThread(
      feishu('951', '@_user_1 合并', { root_id: 'om_950', sender_id: 'ou_bob' }), bobAction!)
    expect(bobOutcome).toBeUndefined()
    expect(ticket(feishuTicket.id).design!.handoff!.merged).toBeUndefined()
    // The requester's identical message in the same Topic does land it.
    const aliceEvent = feishuEvent('952', '@_user_1 合并', { root_id: 'om_950' })
    expect(designHandoffAction(aliceEvent.text)).toBe('merge')
    const aliceAction = designHandoffCommand(aliceEvent)
    expect(aliceAction).toBe('merge')
    const answered = await host.runtime.designHandoffOnThread(feishu('952', '@_user_1 合并', { root_id: 'om_950' }), aliceAction!)
    expect(answered?.text).toContain('设计产物并入 main')
    const feishuMerged = await waitFor(() => ticket(feishuTicket.id).design!.handoff!.merged)
    expect(feishuMerged.by).toEqual({ source: 'feishu', id: 'ou_alice' })
    // Two independent entries: the frontier has two starts available, but the dispatch starts exactly one at a time.
    const aliceImportAction = designHandoffCommand(feishuEvent('953', '@_user_1 按清单做', { root_id: 'om_950' }))
    expect(aliceImportAction).toBe('import')
    const importAnswer = await host.runtime.designHandoffOnThread(
      feishu('953', '@_user_1 按清单做', { root_id: 'om_950' }), aliceImportAction!)
    expect(importAnswer?.text).toContain('已按清单创建')
    const feishuImported = await waitFor(() => ticket(feishuTicket.id).design!.handoff!.imported)
    await host.runtime.idle()
    const feishuCreated = feishuImported.tickets.map(entry => ticket(entry.ticket_id))
    await waitFor(() => feishuCreated.some(item => item.assignments.some(assignment => assignment.startedAt)) || undefined)
    const feishuStarted = feishuCreated.filter(item => item.assignments.some(assignment => assignment.startedAt))
    const feishuDispatch = host.runtime.handoffDispatches(FEISHU_FEATURE)[0] as HandoffDispatchView
    expect(feishuImported.created).toBe(2)
    expect(feishuCreated.map(item => item.handoff!.dependsOn)).toEqual([[], []])
    expect(feishuStarted).toHaveLength(1)
    expect(feishuDispatch.parallel).toBe(1)
    expect(feishuDispatch.started).toHaveLength(1)
    expect(feishuDispatch.frontier).toHaveLength(1)
    record.step('A Feishu design Ticket was completed in the same temporary clone, then Bob sent the exact `合并` in its '
      + 'Topic. The Source parsed the action from his real event and the host left the handoff untouched because he is '
      + 'not the requester; Alice\'s identical message in the same Topic merged it. Her `按清单做` then imported two '
      + 'independent entries: both had an empty `depends_on`, the frontier offered both, and exactly one started because '
      + 'the dispatch runs with `parallel` 1.')
    record.code(`Bob's event: 951, sender ou_bob, text "@_user_1 合并", designHandoffAction: merge, parsed action: ${bobAction}\n`
      + `  host outcome: ${String(bobOutcome)}; merged: false\n`
      + `Alice's event: 952, sender ou_alice, text "@_user_1 合并", designHandoffAction: merge, parsed action: ${aliceAction}\n`
      + `  answer: ${answered?.text}\n  merged by: ${JSON.stringify(feishuMerged.by)}\n`
      + `Alice's 按清单做: ${aliceImportAction}; answer: ${importAnswer?.text}\n`
      + `independent entries: ${feishuCreated.map(item => `${item.handoff!.key} start [${(item.startAfter ?? []).join(', ')}]`).join(', ')}\n`
      + `started: ${feishuStarted.map(item => item.handoff!.key).join(', ')}\n`
      + `dispatch: ${JSON.stringify({ parallel: feishuDispatch.parallel, started: feishuDispatch.started.length,
        frontier: feishuDispatch.frontier.length })}`)
    facts.feishuHandoff = { ticket: feishuTicket.id, bobAction, bobMoved: !!bobOutcome, aliceMergedBy: feishuMerged.by,
      independentStarted: feishuStarted.map(item => item.handoff!.key), dispatchParallel: feishuDispatch.parallel }

    // Stage 13: the drill stayed isolated, and the findings that remain have an owner.
    record.stage('13. Isolation and findings')
    const sharedHeadAfter = git(REPO_ROOT, 'rev-parse', 'HEAD')
    expect(sharedHeadAfter).toBe(sharedHead)
    // Before the record is written, the isolated run has left the shared checkout exactly as it started.
    expect(git(REPO_ROOT, 'status', '--porcelain', '-uall')).toBe(sharedStatusBefore)
    record.step('The isolated run left the shared checkout on the same HEAD with its working-tree status byte-identical '
      + 'to the status sampled before the run. The record is then written into the checkout, so the check after the write '
      + 'names the record files as the only paths it adds; all commits, merges, worktrees and state stayed in the clone and '
      + 'the temporary state directory, which the drill removes afterwards.')
    record.code(`$ git -C ${REPO_ROOT} rev-parse --abbrev-ref HEAD  # ${git(REPO_ROOT, 'rev-parse', '--abbrev-ref', 'HEAD')} (before, after the run and after the record write)\n`
      + `$ git -C ${REPO_ROOT} status --porcelain -uall    # before the run and before the record write: ${sharedStatusBefore || '(clean)'}\n`
      + `$ git -C ${repo} log -1 --format=%s main           # ${git(repo, 'log', '-1', '--format=%s', 'main')}`)
    record.step('Findings: every step of the design flow ran as written and no implementation deviation was found. The '
      + 'dogfood found documentation gaps and closed them on the document side. First, `docs/006-deployment.md` did not say '
      + 'where the two exact replies are typed; the drill shows a local design waits for them in the orchestration Session '
      + 'chat, while the design Ticket\'s own reply box answers its design session, and 006 now says so, names the Feishu '
      + 'Thread for a Feishu design, and narrows a panel reply to a verified answer rather than an authorization. Second, '
      + 'the host-written spec is single-language; `docs/003-execution.md` owns that content-only design-writer limit, so '
      + '006 links to it instead of restating it. The ADR triplet already satisfies the pairing gate, and its gate output '
      + 'is kept below.')
    record.step('Reproduce with `pnpm exec vitest run tests/design-e2e.spec.ts` from `apps/web/native/dsh-superagent`; set '
      + '`DSH_DESIGN_E2E_OUT` to a repository-relative directory to write this record again.')
    // Writing the record is the one deliberate write into the shared checkout. Sample status after it and prove that the
    // post-write status is exactly the pre-run status plus this record's two files; nothing else changed.
    const file = record.write(facts)
    const statusAfter = git(REPO_ROOT, 'status', '--porcelain', '-uall')
    const outputPaths = file
      ? [relative(REPO_ROOT, file), relative(REPO_ROOT, join(dirname(file), 'state.json'))]
        .filter(path => path !== '' && !path.startsWith('..'))
      : []
    // `git` trims its output, so the first status line loses its leading space; strip the status field instead.
    const changedPaths = (status: string): string[] => [...new Set(status.split('\n').filter(Boolean)
      .map(line => line.trim().replace(/^[!?A-Z]{1,2}\s+/u, '')))]
    expect(changedPaths(statusAfter).sort()).toEqual([...new Set([...changedPaths(sharedStatusBefore), ...outputPaths])].sort())
    record.step(`After the record write, the shared checkout\'s status holds exactly the paths from before the run plus `
      + `${outputPaths.length ? outputPaths.map(path => `\`${path}\``).join(' and ') : 'none'}; HEAD is unchanged.`)
    record.code(`$ git -C ${REPO_ROOT} status --porcelain -uall    # after the record write: ${statusAfter || '(clean)'}`)
    if (file) record.step(`Record written to \`${file}\` after the isolation checks.`)
    facts.isolation = { headUnchanged: sharedHeadAfter === sharedHead, statusBefore: sharedStatusBefore, statusAfter,
      outputPaths, stateDirectory: host.directory, repository: repo }
    record.write(facts)
  }, 180_000)
})

describe('design intake wording documented in docs/006-deployment.md', () => {
  let variants: Host | undefined
  afterEach(async () => { await variants?.stop(); variants = undefined })

  it('accepts both colon widths, leading whitespace, and a Feishu mention with no space', async () => {
    variants = await startRuntime(undefined, { local: true })
    const h = variants
    const design = () => h.runtime.store.tickets.list().filter(ticket => ticket.design !== undefined)
    h.userMessage('  设计: 半角冒号与前导空白')
    const half = await waitFor(() => design().at(0))
    expect(half.design?.question).toBe('半角冒号与前导空白')
    h.userMessage('\t设计：全角冒号与前导制表符')
    const full = await waitFor(() => design().find(ticket => ticket.id !== half.id))
    expect(full.design?.question).toBe('全角冒号与前导制表符')
    h.runtime.receive(feishu('970', '@_user_1设计：无空格提及', { mentions: [{ id: 'ou_bot', name: 'Some Bot' }] }))
    const mentioned = await waitFor(() => design().find(ticket => ticket.id !== half.id && ticket.id !== full.id))
    expect(mentioned.design?.question).toBe('无空格提及')
  }, 30_000)

  it('keeps a panel new-ticket request that begins with 设计： on the implementation path', async () => {
    variants = await startRuntime(undefined, { local: true })
    const h = variants
    const created = await h.api('POST', 'local/requests', { title: '设计：把搜索做成离线可用', text: '设计：把搜索做成离线可用' })
    expect(created.status).toBe(200)
    const trigger = h.runtime.store.triggers.get(String((created.body as { trigger: string }).trigger))!
    expect(trigger.meta.design).toBeUndefined()
    expect(trigger.meta.designQuestion).toBeUndefined()
    // The panel request is an ordinary implementation request: the main Session's own route accepts it as a Ticket,
    // and that Ticket carries no design session even though the text opens with 设计：.
    const routed = await h.route({ kind: 'accept', trigger_id: trigger.id, title: '设计：把搜索做成离线可用',
      worktree_name: 'design-prefix-impl', acknowledgement: '收到。' })
    const ticket = h.runtime.store.tickets.get((routed.ticket as { ticket_id: string }).ticket_id)!
    expect(ticket.design).toBeUndefined()
    expect(ticket.title).toBe('设计：把搜索做成离线可用')
    expect(ticket.mandate.basis.via).not.toBe('design')
  }, 30_000)
})
