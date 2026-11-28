/**
 * End-to-end rehearsal of the handoff chain in an isolated repository and state directory: a design session's spec and
 * manifest, the import with its dependency gates, one authorization dispatching the frontier entry by entry, each Ticket's
 * independent review and merge, and a retrospective's environment entries through the same gates.
 *
 * The rehearsal never touches the shared repository or state: the Tickets it works run in a linked worktree of a temporary
 * repository, and the main Session's own tools stand in for the person's approval and merge calls. The design-session
 * artifacts and each worker's change are scripted stand-ins for the model sessions, so the run needs no API key; the
 * import, dependency gates, dispatch, review and merge are the production code path. Set `DSH_REHEARSAL_OUT` to a
 * repository-relative directory to write the reviewable record of what happened.
 */
import { execFileSync, spawn as spawnChild } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { HandoffManifestError, parseHandoffManifest } from '../src/app/handoff.ts'
import { handoffTicketId, type HandoffImportView } from '../src/app/handoff-import.ts'
import type { HandoffDispatchView } from '../src/app/dispatch.ts'
import { gitEnv } from './fixtures/git.ts'
import { startRuntime, type Host } from './fixtures/host.ts'

const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url))
const FEATURE = 'notes-cli'
const FEATURE_SPEC = `docs/specs/${FEATURE}/spec.md`
const RETRO = 'retro-notes-cli'
const RETRO_SPEC = `docs/specs/${RETRO}/retro.md`

/** The feature's spec, as the design session confirmed it. */
const SPEC = `# Notes CLI

The notes tool reads a note file and prints it in one canonical order.

## Tickets

### parser

- \`parseNote("title: Buy milk")\` returns \`{ title: "Buy milk" }\`.
- Blank lines are ignored.

### formatter (depends on parser)

- \`formatNote(note)\` renders keys in sorted order as \`key: value\` lines.

### cli (depends on formatter)

- \`bin/notes.js <file>\` reads the file and prints its formatted note.
`

/** The handoff manifest the eng-to-superagent skill produces beside the spec. */
const MANIFEST = `feature: ${FEATURE}
spec: ${FEATURE_SPEC}
tickets:
  - key: parser
    title: Add the note parser
    worktree_name: notes-parser
    depends_on: []
    acceptance:
      - parseNote turns key-value lines into an object.
      - Blank lines are ignored.
  - key: formatter
    title: Add the note formatter
    worktree_name: notes-formatter
    depends_on: [parser]
    acceptance:
      - formatNote renders keys in sorted order as key-value lines.
  - key: cli
    title: Add the notes command
    worktree_name: notes-cli
    depends_on: [formatter]
    acceptance:
      - bin/notes.js reads a file and prints its formatted note.
`

/** A manifest whose dependency names no ticket: the import gate must refuse it whole. */
const UNKNOWN_DEPENDENCY = MANIFEST.replace('depends_on: [parser]', 'depends_on: [parser, missing]')

/** A manifest with a dependency cycle: the import gate must refuse it whole. */
const CYCLE = MANIFEST.replace('    depends_on: []', '    depends_on: [formatter]')

/** The retrospective report and its confirmed environment conclusions, written after the feature landed. */
const RETRO_REPORT = `# Retrospective: notes CLI handoff

The handoff chain ran without a person in the loop until review and merge.

## Environment conclusions

1. Add a check that runs the notes tool tests.
2. Point the contributor notes at that check.
`

/** The retrospective handoff manifest: environment entries only, with one dependency. */
const RETRO_MANIFEST = `feature: ${RETRO}
spec: ${RETRO_SPEC}
source: retro
tickets:
  - key: add-check
    title: Add the notes check
    worktree_name: retro-notes-check
    depends_on: []
    acceptance:
      - A check script runs the notes tool tests.
  - key: document-check
    title: Document the notes check
    worktree_name: retro-notes-docs
    depends_on: [add-check]
    acceptance:
      - The contributor notes name the check script.
`

/** The worker stand-in's change for each feature ticket: files to write and the commit subject. */
const CHANGES: Record<string, { files: Record<string, string>; subject: string }> = {
  parser: {
    subject: 'feat(notes): parse key-value note lines',
    files: {
      'src/parse.js': `/**
 * Parses \`key: value\` lines into a note object, ignoring blank lines.
 * @param {string} text
 * @returns {Record<string, string>}
 */
export function parseNote(text) {
  const note = {}
  for (const line of text.split('\\n')) {
    if (!line.trim()) continue
    const at = line.indexOf(':')
    note[line.slice(0, at).trim()] = line.slice(at + 1).trim()
  }
  return note
}
`,
      'test/parse.test.js': `import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseNote } from '../src/parse.js'

test('parses key-value lines and ignores blank lines', () => {
  assert.deepEqual(parseNote('title: Buy milk\\n\\npriority: high\\n'), { title: 'Buy milk', priority: 'high' })
})
`,
    },
  },
  formatter: {
    subject: 'feat(notes): format a note in sorted order',
    files: {
      'src/format.js': `/**
 * Formats a note as sorted \`key: value\` lines.
 * @param {Record<string, string>} note
 * @returns {string}
 */
export function formatNote(note) {
  return Object.keys(note).sort().map(key => \`\${key}: \${note[key]}\`).join('\\n')
}
`,
      'test/format.test.js': `import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatNote } from '../src/format.js'

test('renders sorted key-value lines', () => {
  assert.equal(formatNote({ title: 'Buy milk', priority: 'high' }), 'priority: high\\ntitle: Buy milk')
})
`,
    },
  },
  cli: {
    subject: 'feat(notes): add the notes command',
    files: {
      'bin/notes.js': `#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { parseNote } from '../src/parse.js'
import { formatNote } from '../src/format.js'

const [file] = process.argv.slice(2)
process.stdout.write(\`\${formatNote(parseNote(readFileSync(file, 'utf8')))}\\n\`)
`,
      'test/cli.test.js': `import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

test('prints a formatted note from a file', () => {
  const directory = mkdtempSync(join(tmpdir(), 'notes-cli-test-'))
  const file = join(directory, 'note.txt')
  writeFileSync(file, 'title: Buy milk\\npriority: high\\n')
  assert.equal(execFileSync(process.execPath, [new URL('../bin/notes.js', import.meta.url).pathname, file], { encoding: 'utf8' }),
    'priority: high\\ntitle: Buy milk\\n')
})
`,
    },
  },
}

/** The worker stand-in's change for each retrospective environment entry. */
const RETRO_CHANGES: Record<string, { files: Record<string, string>; subject: string }> = {
  'add-check': {
    subject: 'chore(notes): add the check script',
    files: {
      'scripts/check.sh': `#!/bin/sh
set -eu
node --test test/*.test.js
`,
    },
  },
  'document-check': {
    subject: 'docs(notes): name the check script',
    files: {
      'docs/agents/README.md': `# Contributor notes

Run \`scripts/check.sh\` before sending a change.
`,
    },
  },
}

/** Runs git in `cwd` with an explicit identity and the test environment, and returns its trimmed stdout. */
const git = (cwd: string, ...args: string[]): string => execFileSync('git',
  ['-c', 'user.name=Rehearsal Worker', '-c', 'user.email=rehearsal@example.com', ...args],
  { cwd, encoding: 'utf8', env: gitEnv() }).trim()

type ProcessSpec = { argv: readonly string[]; cwd: string; env?: NodeJS.ProcessEnv }
/**
 * Real subprocesses for the commands the chain runs: `git` and the prepare shell. The fixture's own spawn stays for the
 * commands tests replace; this wrapper lets the executor create real linked worktrees, and the review and merge code read
 * and move real branches in the temporary repository.
 */
function realSubprocess(fake: { spawn: (spec: never) => unknown }) {
  return { ...fake, spawn: (spec: ProcessSpec) => {
    const [program, ...args] = spec.argv
    if (program !== 'git' && program !== 'sh') return fake.spawn(spec as never)
    const child = spawnChild(program, args, { cwd: spec.cwd, env: { ...process.env, ...spec.env }, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = '', stderr = ''
    child.stdout?.on('data', chunk => { stdout += String(chunk) })
    child.stderr?.on('data', chunk => { stderr += String(chunk) })
    const done = new Promise<{ exitCode: number | null; signal: string | null }>((accept, reject) => {
      child.on('error', reject)
      child.on('close', (exitCode, signal) => accept({ exitCode, signal }))
    })
    const reader = (text: () => string) => ({ readFrom: (from: number) =>
      ({ text: text().slice(from), nextOffset: text().length, lossy: false }) })
    return { stdin: undefined, stdout: undefined, stderr: undefined, control: undefined,
      collected: { stdout: reader(() => stdout), stderr: reader(() => stderr) }, done,
      terminate: () => { child.kill('SIGTERM') }, waitForExit: async () => true }
  } }
}

/** The record of the rehearsal: one Markdown section per environment, in the order the stages were first named. */
class RehearsalRecord {
  private readonly header: string[]
  private readonly order: string[] = []
  private readonly sections = new Map<string, string[]>()
  private current: string[] = []
  constructor(readonly repo: string) {
    this.header = ['# Handoff chain end-to-end rehearsal', '', `Run at: ${new Date().toISOString()}`, '',
      `Isolated repository: \`${repo}\``, '',
      'Every Ticket this run worked had its own linked worktree in that temporary repository. The design-session artifacts, the '
      + 'retrospective report and manifest, and each worker\'s change are rehearsal-authored stand-ins for the model '
      + 'sessions, so the run needs no API key; the import, dependency gates, dispatch, review and merge are the production '
      + 'code path. Approving a review and merging are '
      + '待主会话执行 (for the main Session to carry out) in a real deployment; this rehearsal calls the main Session\'s '
      + 'own tools as the stand-in, and nothing ran in the shared checkout. The temporary repository is removed when the '
      + 'test ends, so re-run the test to reproduce it.', '']
  }
  stage(title: string): void {
    if (!this.sections.has(title)) { this.sections.set(title, []); this.order.push(title) }
    this.current = this.sections.get(title)!
  }
  step(text: string): void { this.current.push(`- ${text}`) }
  code(text: string): void { this.current.push('', '```text', text.trimEnd(), '```', '') }
  /** Writes the record where `DSH_REHEARSAL_OUT` points, when it is set. */
  write(): string | undefined {
    const out = process.env.DSH_REHEARSAL_OUT?.trim()
    if (!out) return undefined
    const file = resolve(REPO_ROOT, out, 'handoff-rehearsal.md')
    mkdirSync(dirname(file), { recursive: true })
    const lines = [...this.header]
    for (const title of this.order) lines.push(`## ${title}`, '', ...this.sections.get(title)!)
    writeFileSync(file, `${lines.join('\n').trimEnd()}\n`)
    return file
  }
}

/** Waits until `check` answers a truthy value, polling the store while the ending's async review capture runs. */
async function waitFor<T>(check: () => T | undefined, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = check()
    if (value) return value
    if (Date.now() > deadline) throw new Error('The rehearsal waited for a state that did not arrive')
    await new Promise(resolve => setTimeout(resolve, 25))
  }
}

// The rehearsal drives real linked worktrees with POSIX paths; it stays off Windows rather than claim coverage it did not verify.
describe.skipIf(process.platform === 'win32')('handoff chain rehearsal', () => {
  let h: Host
  let root: string
  let repo: string
  let record: RehearsalRecord
  const roots: string[] = []

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'handoff-rehearsal-'))
    roots.push(root)
    repo = join(root, 'notes')
    mkdirSync(repo)
    git(repo, 'init', '-q', '-b', 'main')
    writeFileSync(join(repo, 'README.md'), '# Pocket Notes\n\nA tiny notes tool.\n')
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'base')
    record = new RehearsalRecord(repo)
    h = await startRuntime()
    h.subprocess.spawn = realSubprocess(h.subprocess as never).spawn as never
    const settings = h.runtime.store.settings()
    h.runtime.store.saveSettings({ ...settings, executor: { ...settings.executor, repository: repo } })
  })

  afterEach(async () => {
    await h.stop()
    for (const path of roots.splice(0)) rmSync(path, { recursive: true, force: true })
  })

  /** The Ticket one manifest entry maps to, read fresh from the store. */
  const ticketOf = (feature: string, key: string) => h.runtime.store.tickets.get(handoffTicketId(feature, key))!
  /** The dispatch view of one feature. */
  const dispatch = (feature = FEATURE): HandoffDispatchView => h.runtime.handoffDispatches(feature)[0]!
  /** The manifest key of a Ticket, for naming a dispatch view's entries. */
  const keyOf = (feature: string, ticketId: string): string | undefined =>
    h.runtime.store.tickets.get(ticketId)?.handoff?.key
  /** Whether a Ticket's first Assignment started. */
  const started = (feature: string, key: string): boolean => !!ticketOf(feature, key).assignments.some(item => item.startedAt)
  /** The keys of the Tickets whose first Assignment started, in manifest order. */
  const startedKeys = (plan: readonly { key: string }[], feature: string): string[] =>
    plan.filter(entry => started(feature, entry.key)).map(entry => entry.key)
  /** A dispatch's entries as manifest keys, for the record. */
  const named = (feature: string, view: { ticket_id: string }): string => keyOf(feature, view.ticket_id) ?? view.ticket_id
  /** Runs one of the main Session's tools, which is what a real deployment's main Session and person act through. */
  const tool = async <T>(name: string, args: unknown): Promise<T> => await h.runTool(h.runtime.masterId, name, args) as T

  /** Writes the worker stand-in's change on the Ticket's branch and reports the Ticket ready. */
  const work = async (feature: string, key: string, change: { files: Record<string, string>; subject: string }): Promise<void> => {
    const ticket = ticketOf(feature, key)
    const directory = ticket.execution!.directory!
    for (const [path, text] of Object.entries(change.files)) {
      mkdirSync(dirname(join(directory, path)), { recursive: true })
      writeFileSync(join(directory, path), text)
    }
    git(directory, 'add', '-A')
    git(directory, 'commit', '-q', '-m', change.subject)
    h.runtime.engine.report(ticket.id, { state: 'ready', summary: `${key} is implemented` })
    await waitFor(() => h.runtime.store.tickets.get(ticket.id)?.review?.head, 20_000)
  }

  /** Merges one Ticket as the main Session would, and answers the refusal when the gate is closed. */
  const merge = async (ticketId: string): Promise<string> => {
    try {
      await tool('orchestrator_ticket_merge', { ticket_id: ticketId })
      return ''
    } catch (error) {
      return (error as Error).message
    }
  }

  it('runs the eight environments in an isolated repository', async () => {
    // Environment 1: the design session writes the spec and, beside it, the handoff manifest.
    mkdirSync(dirname(join(repo, FEATURE_SPEC)), { recursive: true })
    writeFileSync(join(repo, FEATURE_SPEC), SPEC)
    writeFileSync(join(dirname(join(repo, FEATURE_SPEC)), 'superagent.yml'), MANIFEST)
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'design: notes cli spec and handoff manifest')
    record.stage('1. Design session: spec and handoff manifest')
    record.step(`The design session committed \`${FEATURE_SPEC}\` and \`docs/specs/${FEATURE}/superagent.yml\`.`)
    record.step(`Spec blob: ${git(repo, 'rev-parse', '--short', 'HEAD:docs/specs/notes-cli/spec.md')}.`)
    record.code(`$ git log -1 --format='%h %s'\n${git(repo, 'log', '-1', '--format=%h %s')}\n\n`
      + `$ cat docs/specs/${FEATURE}/spec.md\n${SPEC}\n`
      + `$ cat docs/specs/${FEATURE}/superagent.yml\n${MANIFEST}`)

    // Environment 2: the manifest parses into the ticket plan the skill promised.
    record.stage('2. Manifest parsed into the ticket plan')
    const plan = parseHandoffManifest(MANIFEST)
    expect(plan).toMatchObject({ feature: FEATURE, spec: FEATURE_SPEC, source: 'spec' })
    expect(plan.tickets.map(entry => entry.key)).toEqual(['parser', 'formatter', 'cli'])
    record.step('The manifest parsed into three entries in dependency order; the design session authored no Ticket.')
    record.code(plan.tickets.map(entry => `${entry.key}: depends_on=[${entry.dependsOn.join(', ')}] `
      + `acceptance=${entry.acceptance.length}`).join('\n'))

    // Environment 3: a person imports the manifest, which is the authorization for the whole feature.
    record.stage('3. Import creates Tickets and one authorization')
    const imported = await tool<HandoffImportView>('orchestrator_handoff_import',
      { path: `docs/specs/${FEATURE}/superagent.yml` })
    await h.runtime.idle()
    expect(imported).toMatchObject({ feature: FEATURE, spec: FEATURE_SPEC, source: 'spec', created: 3, reused: 0 })
    expect(imported.tickets.map(entry => entry.key)).toEqual(['parser', 'formatter', 'cli'])
    record.step(`Imported feature \`${imported.feature}\`: created ${imported.created}, reused ${imported.reused}.`)
    record.code(imported.tickets.map(entry => `${entry.key} -> ${entry.ticket_id} (depends_on: [${entry.depends_on.join(', ')}])`).join('\n'))
    const again = await tool<HandoffImportView>('orchestrator_handoff_import', { path: `docs/specs/${FEATURE}/superagent.yml` })
    expect(again).toMatchObject({ created: 0, reused: 3 })
    expect(h.runtime.store.tickets.list()).toHaveLength(3)
    record.step('A repeated import created nothing and reused the same three Tickets.')
    const granted = dispatch()
    expect(granted.authorizations).toEqual([expect.objectContaining({ by: 'operator', via: 'import' })])
    record.step(`The import granted one authorization: ${granted.authorizations.map(item => `${item.by} via ${item.via}`).join('; ')}.`)

    // Environment 4: the dependency gate refuses a manifest that breaks its edges and holds the dependent Ticket.
    record.stage('4. Dependency gate')
    for (const [name, manifest] of [['unknown dependency', UNKNOWN_DEPENDENCY], ['dependency cycle', CYCLE]] as const) {
      const refusal = await tool('orchestrator_handoff_import',
        { manifest: manifest.replace(`feature: ${FEATURE}`, 'feature: broken-edges') })
        .then(() => undefined, (error: unknown) => error)
      expect(refusal).toBeInstanceOf(HandoffManifestError)
      record.step(`Import of the ${name} manifest was refused whole.`)
      record.code((refusal as HandoffManifestError).problems.map(item => `${item.code}: ${item.message}`).join('\n'))
    }
    // The start gate holds every dependent entry until its blocker merges.
    expect(started(FEATURE, 'parser')).toBe(true)
    expect(started(FEATURE, 'formatter')).toBe(false)
    expect(started(FEATURE, 'cli')).toBe(false)
    record.step('Start gate: only `parser` began; `formatter` and `cli` wait for their blockers to merge.')
    record.code(`started: ${startedKeys(imported.tickets, FEATURE).join(', ')}\n`
      + `frontier: ${dispatch().frontier.map(view => named(FEATURE, view)).join(', ') || '(none while parser runs)'}`)

    // Environment 5: one authorization starts the frontier entry by entry, only as each dependency lands.
    record.stage('5. One authorization dispatches the frontier')
    expect(dispatch().current).toMatchObject({ ticket_id: imported.tickets[0]!.ticket_id })
    record.step('After the import, the dispatch selected `parser` and nothing else.')
    record.code(JSON.stringify({ state: dispatch().state, parallel: dispatch().parallel,
      current: dispatch().current ? named(FEATURE, dispatch().current!) : undefined,
      frontier: dispatch().frontier.map(view => named(FEATURE, view)),
      started: dispatch().started.map(view => named(FEATURE, view)) }, null, 2))

    // Environments 6 and 7: each Ticket ends, is reviewed independently, and merges through the gate.
    record.stage('6. Independent review of each Ticket')
    record.step('Approving a review and asking for the merge are 待主会话执行 (for the main Session to carry out) in a '
      + 'real deployment; this rehearsal calls that main Session\'s own tools, in the temporary repository.')
    record.stage('7. Merge after the review; the merge advances the frontier')
    record.step('Each merge below is the main Session\'s `orchestrator_ticket_merge`, naming the Ticket by the display '
      + 'number a person reads in the panel.')
    record.stage('6. Independent review of each Ticket')
    const entries = imported.tickets
    for (const [index, entry] of entries.entries()) {
      record.stage('6. Independent review of each Ticket')
      await work(FEATURE, entry.key, CHANGES[entry.key]!)
      const ticket = ticketOf(FEATURE, entry.key)
      const review = ticket.review!
      record.step(`\`${entry.key}\` ended with a real workspace review: head \`${review.head?.slice(0, 8)}\`, `
        + `${review.commits.length} commit(s), ${review.files.length} changed file(s).`)
      record.code(`commits: ${review.commits.map(commit => `${commit.sha} ${commit.subject}`).join('\n         ')}\n`
        + `files: ${review.files.map(file => `${file.status} ${file.path}`).join(', ')}`)
      // The review gate refuses an unreviewed Ticket; the second Ticket also records a changes-requested round.
      const noReview = await merge(entry.ticket_id)
      expect(noReview).toContain('no review yet')
      record.step('Merge before review was refused:')
      record.code(noReview)
      if (index === 1) {
        await tool('orchestrator_ticket_review', { ticket_id: entry.ticket_id, changes: true, note: 'Add a fixture first' })
        const changes = await merge(entry.ticket_id)
        expect(changes).toContain('requested changes')
        record.step('Merge after a changes-requested review was refused:')
        record.code(changes)
      }
      const approved = await tool<{ ticket: { ticket_id: string } }>('orchestrator_ticket_review',
        { ticket_id: entry.ticket_id, approve: true, note: `Rehearsal approval of ${entry.key}` })
      expect(approved.ticket.ticket_id).toBe(entry.ticket_id)
      record.step(`\`${entry.key}\` approved through \`orchestrator_ticket_review\`; the decision covers the reviewed `
        + `head \`${ticketOf(FEATURE, entry.key).reviewed?.head?.slice(0, 8)}\`.`)
      // The main Session names a Ticket by its display number, as the panel and people do.
      const number = `T-${String(h.runtime.store.tickets.number(entry.ticket_id) ?? 0).padStart(4, '0')}`
      record.stage('7. Merge after the review; the merge advances the frontier')
      const merged = await tool<{ head?: string; target: string; ticket?: { ticket_id: string } }>(
        'orchestrator_ticket_merge', { ticket_id: number })
      expect(merged.target).toBe('main')
      // The tool's answer carries the Ticket record even when the main Session named it by display number.
      expect(merged.ticket?.ticket_id).toBe(entry.ticket_id)
      await h.runtime.idle()
      const landed = git(repo, 'log', '--oneline', '-1')
      record.step(`\`${entry.key}\` merged into \`main\` (named ${number}) at \`${merged.head?.slice(0, 8)}\`: ${landed}.`)
      const view = dispatch()
      record.code(`dispatch: state=${view.state} current=${view.current ? named(FEATURE, view.current) : '(none)'} `
        + `frontier=${view.frontier.map(item => named(FEATURE, item)).join(', ') || '(none)'} `
        + `started=${view.started.map(item => named(FEATURE, item)).join(', ')}`)
      if (index < entries.length - 1) {
        expect(started(FEATURE, entries[index + 1]!.key)).toBe(true)
        expect(started(FEATURE, entries.at(-1)!.key)).toBe(index + 1 === entries.length - 1)
        record.step(`The merge started the next frontier entry: \`${entries[index + 1]!.key}\`.`)
      }
    }
    expect(dispatch().state).toBe('completed')
    record.step('Every entry started: the dispatch completed without any merge request from it.')
    record.code(`$ git log --oneline\n${git(repo, 'log', '--oneline')}`)

    // Environment 8: a retrospective's environment conclusions, as a stand-in report and manifest, go through the same
    // import and gates.
    record.stage('8. Retrospective environment entries')
    record.step('The retrospective report and its manifest below are rehearsal-authored stand-ins, like the design '
      + 'session\'s; no retrospective session ran.')
    mkdirSync(dirname(join(repo, RETRO_SPEC)), { recursive: true })
    writeFileSync(join(repo, RETRO_SPEC), RETRO_REPORT)
    writeFileSync(join(dirname(join(repo, RETRO_SPEC)), 'superagent.yml'), RETRO_MANIFEST)
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'retro: record the notes handoff retrospective')
    const retro = await tool<HandoffImportView>('orchestrator_handoff_import', { path: `docs/specs/${RETRO}/superagent.yml` })
    await h.runtime.idle()
    expect(retro).toMatchObject({ feature: RETRO, source: 'retro', created: 2 })
    for (const entry of retro.tickets) expect(ticketOf(RETRO, entry.key).handoff).toMatchObject({ source: 'retro', feature: RETRO })
    record.step('The retro manifest imported as environment Tickets marked `retro`:')
    record.code(retro.tickets.map(entry => `${entry.key} -> ${entry.ticket_id} (source: retro, depends_on: [${entry.depends_on.join(', ')}])`).join('\n'))
    expect(started(RETRO, 'add-check')).toBe(true)
    expect(started(RETRO, 'document-check')).toBe(false)
    await work(RETRO, 'add-check', RETRO_CHANGES['add-check']!)
    expect(await merge(ticketOf(RETRO, 'add-check').id)).toContain('no review yet')
    await tool('orchestrator_ticket_review', { ticket_id: ticketOf(RETRO, 'add-check').id, approve: true,
      note: 'Rehearsal approval of the retro check' })
    await tool('orchestrator_ticket_merge', { ticket_id: ticketOf(RETRO, 'add-check').id })
    await h.runtime.idle()
    expect(started(RETRO, 'document-check')).toBe(true)
    record.step('`add-check` passed the same review gate and merged; its merge started `document-check`, whose first '
      + 'Assignment started but which this run did not work, review, or merge.')
    record.code(`$ git log --oneline -1\n${git(repo, 'log', '--oneline', '-1')}`)

    record.stage('Findings and fixes')
    record.step('Defect the rehearsal exposed: merging by display number through the main Session returned no Ticket '
      + 'record. The merge tool resolved the number for the merge but looked the Ticket up by the raw argument; it now '
      + 'resolves the reference once, and `tests/chat-tools.spec.ts` covers the display-number merge.')
    record.step('Pre-existing failure found by running the package test suite, not by the rehearsal: '
      + '`tests/cards.spec.ts` was already red on `main` at the branch point `7ca148bb8d`, where `masterPrompt` was '
      + '1,566 characters against its 1,400 limit because a redundant merge rule had been added. The duplicate sentence '
      + 'is gone and the size test guards it; the rehearsal neither introduced nor exposed this failure.')
    record.step('Recorded, not fixed: `planHandoffImport` runs its spec-existence check only when the import read a '
      + 'manifest file (`location.path !== undefined`), so a manifest given as text skips it even though '
      + '`Runtime.importHandoff` still passes the configured repository. The gate is `location.path`, not a missing '
      + 'repository; `tests/retro.spec.ts` relies on it by importing `tests/fixtures/handoff/checkout.yml` as text with '
      + 'a spec path that does not exist. Owner: the `planHandoffImport` change in `src/app/handoff-import.ts`, reported '
      + 'in review ticket 51c6bd44c3157e8f0e3af436076a1dda. Deciding whether a text manifest must name an existing '
      + 'repository-relative spec changes the import contract, so this branch leaves it unchanged.')
    record.step('The chain\'s own gates are green after the two fixes.')
    record.step('Reproduce with `pnpm exec vitest run tests/handoff-rehearsal.spec.ts` from '
      + '`apps/web/native/dsh-superagent`; set `DSH_REHEARSAL_OUT` to write this record again.')

    const file = record.write()
    if (file) record.step(`Record written to \`${file}\`.`)
  }, 120_000)
})
