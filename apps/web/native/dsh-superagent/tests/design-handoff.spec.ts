/**
 * A completed design Ticket's handoff: the host writes and commits the submitted documents, states the manifest's slice
 * count and frontier, only the requester's exact `合并` and `按清单做` replies move it forward, and the merge needs no
 * implementation review because every file came from the host's writer.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { createScope } from '@deepseek-ai/dsh-scope'
import ToolRuntime, { type ToolDefinition } from '@deepseek-ai/dsh-tools'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import { designHandoffAction, type Ticket } from '../src/core/index.ts'
import { designToolNames } from '../src/app/sessions.ts'
import type { DesignSubmission } from '../src/app/design-artifacts.ts'
import { realSubprocess } from './fixtures/real-subprocess.ts'
import { gitEnv } from './fixtures/git.ts'
import { designHandoffCommand } from '../src/sources/feishu-im.ts'
import { feishu, feishuEvent, loadDesignPhases, startRuntime, type Host } from './fixtures/host.ts'

const FEATURE = 'notes-cli'
const SPEC = `docs/specs/${FEATURE}/spec.md`
const MANIFEST_PATH = `docs/specs/${FEATURE}/superagent.yml`

let host: Host | undefined
let roots: string[] = []
let repo = ''

/** Wait for a value a background listener records, then return it. */
async function waitFor<T>(read: () => T | undefined, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = read()
    if (value !== undefined) return value
    if (Date.now() > deadline) throw new Error('timed out waiting for a design handoff')
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}

/** Runs git in `cwd` with an explicit identity and the test environment. */
const git = (cwd: string, ...args: string[]): string => execFileSync('git',
  ['-c', 'user.name=Design Worker', '-c', 'user.email=design@example.com', ...args],
  { cwd, encoding: 'utf8', env: gitEnv(), stdio: ['ignore', 'pipe', 'pipe'] }).trim()

const designTickets = (h: Host): Ticket[] => h.runtime.store.tickets.list().filter(ticket => ticket.design !== undefined)

/** A minimal eng-pr body for the design report; design artifacts are the change, so no UI comparison applies. */
const prBody = (): string => '## Summary\n\nThe design documents.\n\n### Smallest view\n\n- The spec and its handoff manifest.\n\n'
  + '## Evidence\n\n**Not applicable:** the design Ticket changes no UI.\n\n## Merge Danger\n\n**Door:** two-way\n\n'
  + '**Blast Radius:** design documents only.\n'

const SPEC_SECTIONS = {
  problem_statement: 'Nothing reports a broken relative link.', solution: 'Add a local Markdown link check.',
  user_stories: '- As a contributor I see the broken target.', implementation_decisions: 'Read Git-tracked Markdown files.',
  testing_decisions: 'Black-box command tests.', out_of_scope: 'External links.', further_notes: 'None.',
}
const GLOSSARY_ENTRY = { term: 'Hit', term_zh: '命中', definition: 'A reported line.', definition_zh: '被报告的一行。' }
const ADR = {
  title: 'Match targets literally', title_zh: '按字面匹配目标',
  problem: 'A check must be explainable.', problem_zh: '检查必须可解释。',
  decision: 'Compare the target as written.', decision_zh: '按写出的目标直接比较。',
  alternatives: '**Resolve first.** It hides the authored target.', alternatives_zh: '**先解析。** 会隐藏写出的目标。',
  consequences: 'The output names the authored target.', consequences_zh: '输出指出写出的目标。',
}
const TICKETS = [{ key: 'detect', title: 'Detect broken targets', worktree_name: 'notes-detect', depends_on: [],
  acceptance: ['A broken target is reported.'] },
{ key: 'cli', title: 'Add the command line', worktree_name: 'notes-cli-cli', depends_on: ['detect'],
  acceptance: ['The command exits 1 on a broken target.'] }]

/** Opens a design Ticket from the orchestration Session and submits the confirmed documents through the host writer. */
async function completedDesign(h: Host, question = '设计：给这个仓库加一个本地 Markdown 链接检查命令。'): Promise<Ticket> {
  h.userMessage(question)
  const ticket = await waitFor(() => designTickets(h).at(0))
  const worker = `worker-${ticket.id}`
  await waitFor(() => h.tools.get(worker)?.get('orchestrator_design_submit'))
  await loadDesignPhases(h, ticket.id, 'interview', 'spec', 'slicing')
  const submit = async (args: Record<string, unknown>) => await h.runTool(worker, 'orchestrator_design_submit', args)
  await submit({ kind: 'spec', feature: FEATURE, title: 'Local Markdown link check', sections: SPEC_SECTIONS })
  await submit({ kind: 'glossary', entries: [GLOSSARY_ENTRY] })
  await submit({ kind: 'adr', adr: ADR })
  await submit({ kind: 'manifest', feature: FEATURE, tickets: TICKETS })
  const stored = h.runtime.store.tickets.get(ticket.id)!
  expect(stored.design?.spec?.path).toBe(SPEC)
  expect(stored.design?.glossary?.[0]?.terms).toEqual(['Hit'])
  expect(stored.design?.adrs?.[0]?.path).toMatch(/^\.agents\/notes\/implemented\/process\/\d{4}-\d{2}-\d{2}-match-targets-literally\.md$/)
  expect(stored.design?.manifest?.tickets.map(entry => entry.key)).toEqual(['detect', 'cli'])
  // The host wrote and committed them; the design session never did.
  const directory = stored.execution!.directory!
  expect(readFileSync(join(directory, SPEC), 'utf8')).toContain('## Problem Statement')
  expect(readFileSync(join(directory, 'GLOSSARY.md'), 'utf8')).toContain('**Hit** (命中)')
  const subjects = git(directory, 'log', '--format=%s', 'main..HEAD').split('\n')
  expect(subjects).toEqual(expect.arrayContaining(['docs: specify notes-cli', 'docs: add design glossary terms (Hit)',
    'docs: record Match targets literally', 'docs: hand off notes-cli']))
  const report = await h.runTool(worker, 'orchestrator_report',
    { state: 'ready', summary: 'design finished', pr: { body: prBody(), ui: false } }) as {
      design_handoff?: { conclusion: string; frontier: string; slices: string[] } }
  expect(report.design_handoff).toMatchObject({ frontier: 'detect', slices: ['detect', 'cli'] })
  return h.runtime.store.tickets.get(ticket.id)!
}

beforeEach(async () => {
  const root = mkdtempSync(join(tmpdir(), 'design-handoff-'))
  roots.push(root)
  repo = join(root, 'notes')
  mkdirSync(repo)
  git(repo, 'init', '-q', '-b', 'main')
  writeFileSync(join(repo, 'README.md'), '# Pocket Notes\n')
  writeFileSync(join(repo, 'GLOSSARY.md'), '# Glossary\n\nThe shared vocabulary.\n\n## Terms\n\n**Note** (笔记):\nA record.\n一条记录。\n')
  mkdirSync(join(repo, '.agents/notes/implemented/process'), { recursive: true })
  writeFileSync(join(repo, '.agents/notes/README.md'), '# Agent Notes\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-q', '-m', 'base')
  host = await startRuntime(undefined, { local: true })
  host.subprocess.spawn = realSubprocess(host.subprocess as never).spawn as never
  const settings = host.runtime.store.settings()
  host.runtime.store.saveSettings({ ...settings, executor: { ...settings.executor, repository: repo,
    prepare: `git -C ${repo} worktree add "$DSH_SUPERAGENT_DIR" -b "agent/$DSH_SUPERAGENT_NAME" main` } })
})

afterEach(async () => {
  await host?.stop(); host = undefined
  for (const path of roots.splice(0)) rmSync(path, { recursive: true, force: true })
})

describe('design handoff', () => {
  it('gives a design session only read-only tools, never a file or shell tool', () => {
    // Web fetch stays on the read-only surface: a design session has no shell, so it reads a repository the request links
    // through the network tools instead.
    const allowed = designToolNames(['read', 'write', 'edit', 'bash', 'pwsh', 'glob', 'grep', 'subagent', 'job_output', 'read_image', 'skill',
      'web_search', 'web_fetch'])
    expect(allowed).toEqual(['read', 'read_image', 'glob', 'grep', 'web_search', 'web_fetch', 'skill'])
    expect(allowed).not.toContain('write')
    expect(allowed).not.toContain('bash')
    expect(allowed).not.toContain('subagent')
    expect(designToolNames(['game_studio_artifacts', 'game_studio_delegate', 'game_studio_checkpoint'])).toEqual(['game_studio_artifacts'])
  })

  it("removes write, edit, shell and subagent tools from a design session's installed tool view", async () => {
    // Apply the read-only allow list through DSH's real tool registry, not through a fixture stub, and read the view a
    // Session would see after installation.
    const ctx = new Context()
    // The registry only needs the prompt hook to expose its tools here; a real System prompt plugin needs the whole
    // Session projection service, which this focused check does not exercise.
    ctx.reflect.provide('systemPrompt', { tools: () => ({ definitions: [], knownNames: [] }) })
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(NativeToolRegistry)
    const define = (name: string): ToolDefinition => ({ name, description: name, parameters: { type: 'object', properties: {} },
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: String(value) }] },
      execute: async () => name })
    for (const name of ['read', 'write', 'edit', 'bash', 'pwsh', 'glob', 'grep', 'subagent', 'job_output']) ctx.tools.register(define(name))
    let scope: ReturnType<typeof createScope> | undefined
    const key = { id: 'worker-design' as SessionId } as Agent
    await ctx.plugin(Object.assign((inner: Context) => { scope = createScope(inner, key) }, { inject: ['tools', 'systemPrompt'] }))
    scope!.ctx.tools.restrict({ allow: designToolNames(['read', 'write', 'edit', 'bash', 'pwsh', 'glob', 'grep', 'subagent', 'job_output']) })
    for (const removed of ['write', 'edit', 'bash', 'pwsh', 'subagent', 'job_output']) expect(ctx.tools.get(removed, key)).toBeUndefined()
    expect(ctx.tools.get('read', key)).toBeDefined()
    await ctx.fiber.dispose()
  })

  it('recognizes only the two exact replies as design-handoff commands', () => {
    expect(designHandoffAction('合并')).toBe('merge')
    expect(designHandoffAction('  按清单做  ')).toBe('import')
    expect(designHandoffAction('@SomeBot 合并')).toBe('merge')
    expect(designHandoffAction('合并吧')).toBeUndefined()
    expect(designHandoffAction('按清单做，但先改一处')).toBeUndefined()
    expect(designHandoffAction('做吧')).toBeUndefined()
  })

  it('refuses a ready design report until the host has written the confirmed manifest', async () => {
    host!.userMessage('设计：给这个仓库加一个本地 Markdown 链接检查命令。')
    const ticket = await waitFor(() => designTickets(host!).at(0))
    const worker = `worker-${ticket.id}`
    await waitFor(() => host!.tools.get(worker)?.get('orchestrator_design_submit'))
    await loadDesignPhases(host!, ticket.id, 'interview', 'spec', 'slicing')
    await expect(host!.runTool(worker, 'orchestrator_report', { state: 'ready', summary: 'done' }))
      .rejects.toThrow('kind=manifest')
    expect(host!.runtime.store.tickets.get(ticket.id)!.ended).toBeUndefined()
  })

  it('stops a phase when its skill is missing or shadowed, and loads a copy only on the requester\'s exact answer', async () => {
    host!.userMessage('设计：给这个仓库加一个本地 Markdown 链接检查命令。')
    const ticket = await waitFor(() => designTickets(host!).at(0))
    const worker = `worker-${ticket.id}`
    const master = async (text: string) => {
      host!.userMessage(text)
      await host!.runTool(host!.runtime.masterId, 'orchestrator_answer', { ticket_id: ticket.id, text })
      await host!.runtime.idle()
    }
    await waitFor(() => host!.tools.get(worker)?.get('orchestrator_design_submit'))
    const shipped = host!.skills.get('eng-to-spec')!
    // A missing skill is reported by name, and the phase records no load.
    host!.skills.delete('eng-to-spec')
    await expect(host!.runTool(worker, 'orchestrator_design_skill', { phase: 'spec' }))
      .rejects.toThrow(/not in this Session's skill catalog/u)
    expect(host!.runtime.store.tickets.get(ticket.id)!.design!.skillLoads ?? []).toEqual([])
    // The interview loads; a spec before its own phase is still refused.
    await loadDesignPhases(host!, ticket.id, 'interview')
    await expect(host!.runTool(worker, 'orchestrator_design_submit',
      { kind: 'spec', feature: FEATURE, sections: SPEC_SECTIONS })).rejects.toThrow('Load the spec skill first')
    // A same-name personal copy wins the name and is reported with the exact question for the requester.
    const copy = { ...shipped, source: 'project-agents', provider: 'filesystem', path: '/repo/.agents/skills/eng-to-spec/SKILL.md' }
    host!.skills.set('eng-to-spec', copy)
    const phrase = '允许使用副本：eng-to-spec'
    const asked = await host!.runTool(worker, 'orchestrator_design_skill', { phase: 'spec' })
      .catch((error: unknown) => (error as Error).message) as string
    expect(asked).toContain('project-agents/filesystem')
    expect(asked).toContain(phrase)
    expect(host!.runtime.store.tickets.get(ticket.id)!.design!.skillPermissions)
      .toMatchObject([{ name: 'eng-to-spec', phrase, source: 'project-agents', provider: 'filesystem' }])
    // The tool schema still exposes no permission boolean, so a caller cannot self-authorize.
    await expect(host!.runTool(worker, 'orchestrator_design_skill', { phase: 'spec', allow_personal_copy: true }))
      .rejects.toThrow()
    // Another answer does not allow the copy, and the tool keeps refusing.
    await master('继续用内置技能，不要用副本。')
    await expect(host!.runTool(worker, 'orchestrator_design_skill', { phase: 'spec' })).rejects.toThrow(/project-agents/u)
    // The phrase inside a refusal or a quoted question is not the exact reply.
    await master('不允许使用副本：eng-to-spec')
    await expect(host!.runTool(worker, 'orchestrator_design_skill', { phase: 'spec' })).rejects.toThrow(/project-agents/u)
    await master(`Question was: reply 「${phrase}」`)
    await expect(host!.runTool(worker, 'orchestrator_design_skill', { phase: 'spec' })).rejects.toThrow(/project-agents/u)
    expect(host!.runtime.store.tickets.get(ticket.id)!.design!.skillLoads?.some(load => load.phase === 'spec')).toBe(false)
    // The requester's answer is relayed by the main Session: it is marked unverified, still allowed, and named as a local relay.
    await master(phrase)
    const relay = host!.runtime.store.tickets.get(ticket.id)!.inputs.find(input => input.kind === 'trigger'
      && host!.runtime.store.triggers.get(input.triggerId)?.text === phrase)
    expect(relay).toMatchObject({ kind: 'trigger', unverified: true })
    expect(relay).not.toHaveProperty('human')
    const relayTrigger = relay?.kind === 'trigger' ? host!.runtime.store.triggers.get(relay.triggerId) : undefined
    expect(relayTrigger).toMatchObject({ human: false, unverified: true })
    const loaded = await host!.runTool(worker, 'orchestrator_design_skill', { phase: 'spec' }) as {
      skills: { name: string; source: string; provider: string; personal?: true; allowed_by?: { source: string; id: string } }[] }
    expect(loaded.skills).toMatchObject([{ name: 'eng-to-spec', source: 'project-agents', provider: 'filesystem', personal: true,
      allowed_by: { source: 'local', id: 'operator' }, allowed_via: 'local-relay' }])
    const design = host!.runtime.store.tickets.get(ticket.id)!.design!
    expect(design.skillLoads).toContainEqual(expect.objectContaining({ phase: 'spec', name: 'eng-to-spec', personal: true,
      allowedBy: { source: 'local', id: 'operator' }, allowedVia: 'local-relay' }))
    expect(design.skillPermissions).toContainEqual(expect.objectContaining({ name: 'eng-to-spec', allowedAt: expect.any(String),
      by: { source: 'local', id: 'operator' } }))
    // The report names the relay and its limit, so no reader mistakes the main Session's relay for the person's own answer.
    expect(JSON.stringify(await host!.runTool(worker, 'orchestrator_read',
      { resource: `ticket/${ticket.id}/result`, offset: 0 })))
      .toContain('local relay: the host cannot prove the person typed it')
  }, 60_000)

  it('takes the personal-copy answer only from the design requester', async () => {
    host!.runtime.receive(feishu('960', '设计：给这个仓库加一个本地 Markdown 链接检查命令。'))
    const ticket = await waitFor(() => designTickets(host!).at(0))
    const worker = `worker-${ticket.id}`
    await waitFor(() => host!.tools.get(worker)?.get('orchestrator_design_submit'))
    const copy = { ...host!.skills.get('eng-to-spec')!, source: 'project-agents', provider: 'filesystem',
      path: '/repo/.agents/skills/eng-to-spec/SKILL.md' }
    host!.skills.set('eng-to-spec', copy)
    const phrase = '允许使用副本：eng-to-spec'
    const asked = await host!.runTool(worker, 'orchestrator_design_skill', { phase: 'spec' })
      .catch((error: unknown) => (error as Error).message) as string
    expect(asked).toContain(phrase)
    // Another person's identical words on the design Thread are not the requester's answer.
    host!.runtime.receive(feishu('961', phrase, { root_id: 'om_960', sender_id: 'ou_bob' }))
    await host!.runtime.idle()
    await expect(host!.runTool(worker, 'orchestrator_design_skill', { phase: 'spec' })).rejects.toThrow(/project-agents/u)
    // The requester's identical words in the same Topic, after a mention whose display name has a space, allow it:
    // the Source removes the mention key before the host compares the reply.
    host!.runtime.receive(feishu('962', `@_user_1${phrase}`, { root_id: 'om_960', mentions: [{ id: 'ou_bot', name: 'Some Bot' }] }))
    await host!.runtime.idle()
    const loaded = await host!.runTool(worker, 'orchestrator_design_skill', { phase: 'spec' }) as {
      skills: { personal?: true; allowed_by?: { source: string; id: string }; allowed_via?: string }[] }
    expect(loaded.skills).toMatchObject([{ personal: true, allowed_by: { source: 'feishu', id: 'ou_alice' },
      allowed_via: 'requester-channel' }])
  }, 60_000)

  it('refuses an incomplete submission and writes nothing', async () => {
    host!.userMessage('设计：给这个仓库加一个本地 Markdown 链接检查命令。')
    const ticket = await waitFor(() => designTickets(host!).at(0))
    const worker = `worker-${ticket.id}`
    await waitFor(() => host!.tools.get(worker)?.get('orchestrator_design_submit'))
    await loadDesignPhases(host!, ticket.id, 'interview', 'spec', 'slicing')
    const directory = host!.runtime.store.tickets.get(ticket.id)!.execution!.directory!
    await expect(host!.runTool(worker, 'orchestrator_design_submit',
      { kind: 'spec', feature: FEATURE, sections: { ...SPEC_SECTIONS, further_notes: '' } })).rejects.toThrow()
    expect(() => readFileSync(join(directory, SPEC), 'utf8')).toThrow()
    // A manifest before the confirmed spec is refused as well, and no directory is created for it.
    await expect(host!.runTool(worker, 'orchestrator_design_submit',
      { kind: 'manifest', feature: FEATURE, tickets: TICKETS })).rejects.toThrow('Submit the confirmed spec')
    expect(() => readFileSync(join(directory, MANIFEST_PATH), 'utf8')).toThrow()
  })

  it('refuses an ADR with one language, a glossary entry with a missing field and a manifest with empty acceptance', async () => {
    host!.userMessage('设计：给这个仓库加一个本地 Markdown 链接检查命令。')
    const ticket = await waitFor(() => designTickets(host!).at(0))
    const worker = `worker-${ticket.id}`
    await waitFor(() => host!.tools.get(worker)?.get('orchestrator_design_submit'))
    await loadDesignPhases(host!, ticket.id, 'interview', 'spec', 'slicing')
    const directory = host!.runtime.store.tickets.get(ticket.id)!.execution!.directory!
    const submit = async (input: DesignSubmission) => await host!.runtime.submitDesignArtifact(ticket.id, input)
    // An ADR needs both language versions; one side alone writes nothing.
    await expect(submit({ kind: 'adr', adr: { ...ADR, title_zh: '' } })).rejects.toThrow('adr.title_zh must not be empty')
    expect(() => readFileSync(join(directory, '.agents/notes/implemented/process'), 'utf8')).toThrow()
    // A glossary entry needs every field of its English/Chinese definition.
    await expect(submit({ kind: 'glossary', entries: [{ ...GLOSSARY_ENTRY, definition_zh: '' }] }))
      .rejects.toThrow('glossary.definition_zh must not be empty')
    expect(readFileSync(join(directory, 'GLOSSARY.md'), 'utf8')).not.toContain('**Hit**')
    // A manifest entry needs at least one verifiable acceptance outcome.
    await submit({ kind: 'spec', feature: FEATURE, sections: SPEC_SECTIONS })
    await expect(submit({ kind: 'manifest', feature: FEATURE,
      tickets: [{ ...TICKETS[0]!, acceptance: [] }] })).rejects.toThrow('acceptance must list at least one verifiable outcome')
    expect(() => readFileSync(join(directory, MANIFEST_PATH), 'utf8')).toThrow()
  }, 60_000)

  it('refuses a feature slug that would name a path, and keeps the host-written artifacts when the person abandons the design', async () => {
    host!.userMessage('设计：给这个仓库加一个本地 Markdown 链接检查命令。')
    const ticket = await waitFor(() => designTickets(host!).at(0))
    const worker = `worker-${ticket.id}`
    await waitFor(() => host!.tools.get(worker)?.get('orchestrator_design_submit'))
    await loadDesignPhases(host!, ticket.id, 'interview', 'spec', 'slicing')
    const directory = host!.runtime.store.tickets.get(ticket.id)!.execution!.directory!
    // The feature is a slug, never a path: the host chooses docs/specs/<feature>/ itself.
    await expect(host!.runTool(worker, 'orchestrator_design_submit',
      { kind: 'spec', feature: '../escape', sections: SPEC_SECTIONS })).rejects.toThrow('kebab-case feature slug')
    expect(() => readFileSync(join(directory, '..', 'spec.md'), 'utf8')).toThrow()
    await host!.runTool(worker, 'orchestrator_design_submit', { kind: 'glossary', entries: [GLOSSARY_ENTRY] })
    expect(readFileSync(join(directory, 'GLOSSARY.md'), 'utf8')).toContain('**Hit** (命中)')
    // Abandoning keeps the worktree and branch, so the documents the host already wrote survive.
    expect((await host!.api('POST', `tickets/${ticket.id}/stop`, { reason: '先停在这里' })).status).toBe(200)
    const stopped = host!.runtime.store.tickets.get(ticket.id)!
    expect(stopped.design?.abandoned).toMatchObject({ reason: '先停在这里' })
    expect(readFileSync(join(directory, 'GLOSSARY.md'), 'utf8')).toContain('**Hit** (命中)')
  }, 60_000)

  it('states the manifest slice count and frontier, and imports only on the exact confirmation after the artifacts merge', async () => {
    const ticket = await completedDesign(host!)
    const handoff = host!.runtime.store.tickets.get(ticket.id)!.design!.handoff!
    expect(handoff).toMatchObject({ feature: FEATURE, manifest: MANIFEST_PATH, slices: ['detect', 'cli'], frontier: 'detect' })
    expect(handoff.conclusion).toBe('设计完成：共 2 个切片，最先能做的是 `detect`；回复「合并」把设计产物并入 main，再回复「按清单做」开始。')
    await host!.runtime.idle()
    const relayed = host!.relays(host!.runtime.masterId).find(item => item.kind === 'worker_report'
      && (item.ticket as { ticket_id: string }).ticket_id === ticket.id)
    const body = String(relayed?.summary)
    expect(body).toContain('design finished')
    expect(body).toContain(SPEC)
    expect(body).toContain('Key points:')
    expect(body).toContain('- A broken target is reported.')
    expect(body).toContain('Slices in dependency order:')
    expect(body).toContain('1. detect — Detect broken targets')
    expect(body).toContain('2. cli — Add the command line')
    expect(body).toContain('Frontier: `detect`')
    expect(body).toContain(handoff.conclusion)
    expect(body).toContain('回复「合并」')
    expect(body).toContain('回复「按清单做」')

    // A different wording is ordinary conversation: it creates no implementation Ticket and imports nothing.
    host!.userMessage('做吧')
    await host!.runtime.idle()
    expect(host!.runtime.store.tickets.list()).toHaveLength(1)

    // The manifest is not in main yet, so the exact import reply guides the person to merge first.
    host!.userMessage('按清单做')
    await waitFor(() => host!.lastInjected(host!.runtime.masterId)?.includes('设计产物还没进 main'))
    expect(host!.runtime.store.tickets.get(ticket.id)!.design!.handoff!.imported).toBeUndefined()
    expect(host!.runtime.store.tickets.list()).toHaveLength(1)

    // 合并 lands the host-written documents, records who merged them and which files they were.
    host!.userMessage('合并')
    const merged = await waitFor(() => host!.runtime.store.tickets.get(ticket.id)!.design!.handoff!.merged)
    expect(merged.by).toEqual({ source: 'local', id: 'operator' })
    expect(merged.target).toBe('main')
    expect(merged.files).toEqual(expect.arrayContaining(['GLOSSARY.md', SPEC, MANIFEST_PATH,
      expect.stringMatching(/^\.agents\/notes\/implemented\/process\/\d{4}-\d{2}-\d{2}-match-targets-literally\.md$/),
      `.dsh-superagent/pr/${ticket.id}.md`]))
    expect(git(repo, 'show', `main:${MANIFEST_PATH}`)).toContain('feature: notes-cli')
    expect(git(repo, 'show', 'main:GLOSSARY.md')).toContain('**Hit**')
    const detail = await host!.api('GET', `tickets/${ticket.id}`)
    const audited = (detail.body as { design: { handoff: { merged: { by: string; files: string[]; head?: string } } } }).design.handoff
    expect(audited.merged).toMatchObject({ files: merged.files })
    expect(audited.merged.head).toBe(git(repo, 'rev-parse', 'main'))

    // The ordinary import tool cannot take the design manifest: only the requester's exact confirmation imports it and
    // records the import on the design Ticket.
    await expect(host!.runtime.importHandoff({ path: MANIFEST_PATH })).rejects.toThrow('belongs to design Ticket')
    expect(host!.runtime.store.tickets.list()).toHaveLength(1)

    // Now the exact confirmation imports the landed manifest and starts the frontier.
    host!.userMessage('按清单做')
    const imported = await waitFor(() => host!.runtime.store.tickets.get(ticket.id)!.design!.handoff!.imported)
    expect(imported).toMatchObject({ by: { source: 'local', id: 'operator' }, feature: FEATURE, created: 2, reused: 0 })
    expect(imported.tickets.map(entry => entry.key)).toEqual(['detect', 'cli'])
    expect(host!.runtime.store.tickets.list()).toHaveLength(3)
    const detect = host!.runtime.store.tickets.list().find(item => item.handoff?.key === 'detect')!
    const cli = host!.runtime.store.tickets.list().find(item => item.handoff?.key === 'cli')!
    await waitFor(() => host!.runtime.store.tickets.get(detect.id)!.assignments.some(assignment => assignment.startedAt) || undefined)
    expect(cli.startAfter).toEqual([detect.id])
    expect(host!.runtime.store.tickets.get(cli.id)!.assignments.some(assignment => assignment.startedAt)).toBe(false)
  }, 90_000)

  it('takes the exact replies from the Feishu Thread that asked for the design, and no one else', async () => {
    host!.runtime.receive(feishu('950', '设计：给这个仓库加一个本地 Markdown 链接检查命令。'))
    const ticket = await waitFor(() => designTickets(host!).at(0))
    await waitFor(() => host!.tools.get(`worker-${ticket.id}`)?.get('orchestrator_design_submit'))
    await loadDesignPhases(host!, ticket.id, 'interview', 'spec', 'slicing')
    // Complete the design through the same host writer, from the Feishu-origin session.
    const worker = `worker-${ticket.id}`
    await host!.runTool(worker, 'orchestrator_design_submit', { kind: 'spec', feature: FEATURE, sections: SPEC_SECTIONS })
    await host!.runTool(worker, 'orchestrator_design_submit', { kind: 'manifest', feature: FEATURE, tickets: TICKETS })
    await host!.runTool(worker, 'orchestrator_report', { state: 'ready', summary: 'design finished' })
    await waitFor(() => host!.runtime.store.tickets.get(ticket.id)!.design?.handoff)
    expect(designHandoffCommand(feishuEvent('951', '@_user_1 合并', { root_id: 'om_950' }))).toBe('merge')
    // Another person's identical words neither merge nor import the design artifacts.
    expect(await host!.runtime.designHandoffOnThread(feishu('952', '合并', { root_id: 'om_950', sender_id: 'ou_bob' }), 'merge'))
      .toBeUndefined()
    expect(host!.runtime.store.tickets.get(ticket.id)!.design!.handoff!.merged).toBeUndefined()
    // The requester's exact words in another Topic of the chat, or as a new standalone message, are ordinary
    // conversation: they answer that Topic's own work instead of landing this design.
    expect(await host!.runtime.designHandoffOnThread(feishu('954', '合并', { root_id: 'om_960' }), 'merge'))
      .toBeUndefined()
    expect(await host!.runtime.designHandoffOnThread(feishu('955', '合并'), 'merge')).toBeUndefined()
    expect(host!.runtime.store.tickets.get(ticket.id)!.design!.handoff!.merged).toBeUndefined()
    const answered = await host!.runtime.designHandoffOnThread(feishu('951', '合并', { root_id: 'om_950' }), 'merge')
    expect(answered?.text).toContain('设计产物并入 main')
    const merged = host!.runtime.store.tickets.get(ticket.id)!.design!.handoff!.merged!
    expect(merged.by).toEqual({ source: 'feishu', id: 'ou_alice' })
    expect(await host!.runtime.designHandoffOnThread(feishu('953', '按清单做', { root_id: 'om_950', sender_id: 'ou_bob' }), 'import'))
      .toBeUndefined()
    const importedAnswer = await host!.runtime.designHandoffOnThread(feishu('953', '按清单做', { root_id: 'om_950' }), 'import')
    expect(importedAnswer?.text).toContain('已按清单创建 2 个工单')
    expect(host!.runtime.store.tickets.get(ticket.id)!.design!.handoff!.imported!.created).toBe(2)
  }, 90_000)

  it('keeps the ordinary merge path off a design Ticket', async () => {
    const ticket = await completedDesign(host!)
    // Even with an approved review, the panel or the chat's ordinary merge refuses: only the exact 合并 reply lands it.
    host!.runtime.store.atomic(() => {
      const current = host!.runtime.store.tickets.get(ticket.id)!
      current.reviewed = { at: '2026-11-30T00:00:00.000Z', decision: 'approved', head: current.review?.head ?? 'abc' }
      host!.runtime.store.tickets.save(current)
    })
    await expect(host!.runtime.mergeTicket(ticket.id)).rejects.toThrow('exact 合并')
    expect(host!.runtime.store.tickets.get(ticket.id)!.merged).toBeUndefined()
  }, 60_000)

  it('keeps an implementation Ticket off the design-artifact merge channel', async () => {
    const { ticket } = await host!.acceptedTicket(feishu('900', '@bot 修一下回归'))
    host!.runtime.store.atomic(() => {
      const current = host!.runtime.store.tickets.get(ticket.id)!
      current.ended = { at: '2026-11-30T00:00:00.000Z', by: 'executor', outcome: 'completed' }
      current.review = { capturedAt: '2026-11-30T00:00:01.000Z', head: 'abc', commits: [],
        files: [{ status: 'M', path: 'src/app.ts' }], dirty: [] }
      current.reviewed = { at: '2026-11-30T00:00:02.000Z', decision: 'approved', head: 'abc' }
      host!.runtime.store.tickets.save(current)
    })
    await expect(host!.runtime.mergeDesignArtifacts(ticket.id, { source: 'local', id: 'operator' }))
      .rejects.toThrow(/only for a design Ticket/)
    expect(host!.runtime.store.tickets.get(ticket.id)!.merged).toBeUndefined()
  }, 40_000)
})

describe('design skill loads and their permission answer', () => {
  it('stops a phase whose later load is refused, even after that phase loaded once', async () => {
    host!.userMessage('设计：给这个仓库加一个本地 Markdown 链接检查命令。')
    const ticket = await waitFor(() => designTickets(host!).at(0))
    const worker = `worker-${ticket.id}`
    await waitFor(() => host!.tools.get(worker)?.get('orchestrator_design_submit'))
    await loadDesignPhases(host!, ticket.id, 'interview', 'spec', 'slicing')
    expect(host!.runtime.store.tickets.get(ticket.id)!.design!.skillLoads!.filter(load => load.phase === 'spec')).toHaveLength(1)
    // The shipped spec skill loaded earlier; a same-name copy starts winning the name afterwards.
    host!.skills.set('eng-to-spec', { ...host!.skills.get('eng-to-spec')!, source: 'project-agents', provider: 'filesystem',
      path: '/repo/.agents/skills/eng-to-spec/SKILL.md' })
    await expect(host!.runTool(worker, 'orchestrator_design_skill', { phase: 'spec' })).rejects.toThrow(/project-agents/u)
    // The refused load clears the phase's earlier record, so every step that needs the spec phase is refused until it loads.
    const design = host!.runtime.store.tickets.get(ticket.id)!.design!
    expect(design.skillLoads?.some(load => load.phase === 'spec')).toBe(false)
    await expect(host!.runTool(worker, 'orchestrator_design_submit',
      { kind: 'manifest', feature: FEATURE, tickets: TICKETS })).rejects.toThrow('Load the spec skill first')
    await expect(host!.runTool(worker, 'orchestrator_report', { state: 'ready', summary: 'done' }))
      .rejects.toThrow('Load the spec skill first')
  }, 60_000)

  it('does not take the copy permission from a message that reached the Ticket only for context', async () => {
    // A second local Ticket gives another Thread the design session can follow for context.
    const request = await host!.api('POST', 'local/requests', { title: 'Unrelated request', text: 'Check the unrelated file.' })
    const triggerId = request.body.trigger as string
    await host!.route({ kind: 'accept', trigger_id: triggerId, title: 'Unrelated request', worktree_name: 'unrelated-request',
      acknowledgement: '收到，检查无关文件。' })
    await host!.runtime.idle()
    const other = host!.runtime.store.tickets.list().find(ticket => ticket.design === undefined && ticket.origin.triggerId === triggerId)
    expect(other).toBeTruthy()
    const otherThread = other!.channels.find(channel => channel.source === 'local')!.thread

    host!.userMessage('设计：给这个仓库加一个本地 Markdown 链接检查命令。')
    const ticket = await waitFor(() => designTickets(host!).at(0))
    const worker = `worker-${ticket.id}`
    await waitFor(() => host!.tools.get(worker)?.get('orchestrator_design_skill'))
    const followed = await host!.runTool(worker, 'orchestrator_thread_follow', { thread: otherThread,
      reason: 'The related request describes the same repository.' }) as { followed: boolean }
    expect(followed.followed).toBe(true)
    host!.skills.set('eng-to-spec', { ...host!.skills.get('eng-to-spec')!, source: 'project-agents', provider: 'filesystem',
      path: '/repo/.agents/skills/eng-to-spec/SKILL.md' })
    const phrase = '允许使用副本：eng-to-spec'
    await expect(host!.runTool(worker, 'orchestrator_design_skill', { phase: 'spec' })).rejects.toThrow(/project-agents/u)
    // The requester's exact words on the followed Thread reach this Ticket only as context, so they grant nothing.
    expect((await host!.api('POST', 'local/followups', { thread: otherThread, text: phrase })).status).toBe(200)
    await host!.runtime.idle()
    const context = host!.runtime.store.tickets.get(ticket.id)!.inputs.find(input => input.kind === 'trigger'
      && host!.runtime.store.triggers.get(input.triggerId)?.text === phrase)
    expect(context).toMatchObject({ kind: 'trigger', human: true, context: true })
    await expect(host!.runTool(worker, 'orchestrator_design_skill', { phase: 'spec' })).rejects.toThrow(/project-agents/u)
    expect(host!.runtime.store.tickets.get(ticket.id)!.design!.skillLoads?.some(load => load.phase === 'spec')).toBe(false)
  }, 60_000)
})

describe('design manifest ownership before the ready report', () => {
  it('refuses the ordinary import of a design manifest between its submission and the ready report', async () => {
    host!.userMessage('设计：给这个仓库加一个本地 Markdown 链接检查命令。')
    const ticket = await waitFor(() => designTickets(host!).at(0))
    const worker = `worker-${ticket.id}`
    await waitFor(() => host!.tools.get(worker)?.get('orchestrator_design_submit'))
    await loadDesignPhases(host!, ticket.id, 'interview', 'spec', 'slicing')
    const submit = async (args: Record<string, unknown>) => await host!.runTool(worker, 'orchestrator_design_submit', args)
    await submit({ kind: 'spec', feature: FEATURE, sections: SPEC_SECTIONS })
    await submit({ kind: 'manifest', feature: FEATURE, tickets: TICKETS })
    // The manifest is committed on the design branch, but the host has not derived the handoff yet (no ready report).
    const stored = host!.runtime.store.tickets.get(ticket.id)!
    expect(stored.design?.manifest?.feature).toBe(FEATURE)
    expect(stored.design?.handoff).toBeUndefined()
    const manifest = readFileSync(join(stored.execution!.directory!, MANIFEST_PATH), 'utf8')
    // The design Ticket owns its manifest from submission, so the ordinary import cannot create its Tickets early.
    await expect(host!.runtime.importHandoff({ manifest })).rejects.toThrow('belongs to design Ticket')
    expect(host!.runtime.store.tickets.list()).toHaveLength(1)
  }, 60_000)
})
