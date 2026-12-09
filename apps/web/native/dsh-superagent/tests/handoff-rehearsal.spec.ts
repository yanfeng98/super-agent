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
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

  it('imports a Game Studio handoff and holds the combat playtest behind its dependencies', async () => {
    const feature = 'threejs-combat'
    const spec = `docs/specs/${feature}/spec.md`
    const manifest = `docs/specs/${feature}/superagent.yml`
    const example = join(REPO_ROOT, 'packages/skill/skill-game-studio/assets/game-studio-combat/examples', feature)
    mkdirSync(dirname(join(repo, spec)), { recursive: true })
    for (const path of [spec, manifest]) writeFileSync(join(repo, path), readFileSync(join(example, path)))
    const checker = 'scripts/game-studio/check-assets.mjs'
    mkdirSync(dirname(join(repo, checker)), { recursive: true })
    writeFileSync(join(repo, checker), readFileSync(join(REPO_ROOT,
      'packages/skill/skill-game-studio/assets/game-studio-verify/check-assets.mjs')))
    const settings = h.runtime.store.settings()
    const artifactCheck = 'scripts/game-studio/inspect-project.mjs'
    for (const file of ['inspect-project.mjs', 'committed-artifacts.mjs', 'artifact-scan.mjs', 'artifact-catalog.json']) {
      const local = join('scripts/game-studio', file)
      writeFileSync(join(repo, local), readFileSync(join(REPO_ROOT, 'packages/skill/skill-game-studio/assets/game-studio-review', file)))
    }
    h.runtime.store.saveSettings({ ...settings, executor: { ...settings.executor, check:
      `game-assets: node ${checker} --head\ngame-brief: node ${artifactCheck} --head --path minimal --require minimal:game-brief` } })
    writeFileSync(join(repo, 'package.json'), '{"type":"module"}\n')
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'Approve fixture combat spec')
    expect(h.runtime.store.tickets.list()).toHaveLength(0)

    const imported = await tool<HandoffImportView>('orchestrator_handoff_import', { path: manifest })
    await h.runtime.idle()
    expect(imported).toMatchObject({ feature, spec, created: 3 })
    expect(startedKeys(imported.tickets, feature)).toEqual(['character'])
    const character = ticketOf(feature, 'character')
    expect(h.relays(`worker-${character.id}`).some(delivery => JSON.stringify(delivery).includes('Use game-studio-combat to verify that the sample GLB loads'))).toBe(true)
    expect(ticketOf(feature, 'attack').handoff?.acceptance[0]).toContain('game-studio-combat')
    expect(ticketOf(feature, 'playtest').handoff?.acceptance[0]).toContain('game-studio-verify')

    const asset = 'assets/data/rig.json'
    const characterId = character.id
    await work(feature, 'character', { files: { [asset]: '{' }, subject: 'Stage fixture rig data' })
    expect(await merge(characterId)).toContain('no review yet')
    expect(startedKeys(imported.tickets, feature)).toEqual(['character'])
    await tool('orchestrator_ticket_review', { ticket_id: characterId, approve: true, note: 'Fixture approval' })
    expect(await merge(characterId)).toContain('is not valid UTF-8 JSON')
    expect(ticketOf(feature, 'character').checks?.ok).toBe(false)
    expect(startedKeys(imported.tickets, feature)).toEqual(['character'])

    expect(h.runtime.handbackTicket(characterId, { check: true }).resumed).toBe(true)
    await h.runtime.idle()
    expect(h.deliveries.mock.calls.some(([call]) =>
      call.sessionId === `worker-${characterId}` && call.text.includes('is not valid UTF-8 JSON'))).toBe(true)
    await work(feature, 'character', {
      files: { [asset]: '{"joints":8}\n', 'src/combat.js': 'export const move = { damage: 10 }\n',
        'design/gdd/combat.md': '# Combat\n\n## Overview\nPractice attack.\n' },
      subject: 'Fix fixture rig data',
    })
    await h.runtime.idle()
    await tool('orchestrator_ticket_review', { ticket_id: characterId, approve: true, note: 'Confirm the corrected asset' })
    expect(await merge(characterId)).toContain('Required artifact minimal:game-brief: ABSENT')
    expect(startedKeys(imported.tickets, feature)).toEqual(['character'])

    expect(h.runtime.handbackTicket(characterId, { check: true }).resumed).toBe(true)
    await h.runtime.idle()
    await work(feature, 'character', {
      files: { 'design/game-brief.md': '# Three.js combat\n\nPractice one attack and verify the recovery.\n' },
      subject: 'Commit the approved fixture brief',
    })
    const check = await h.runtime.checkTicket(characterId)
    expect(check.ok).toBe(true)
    expect(check.output).toContain('minimal:game-brief PRESENT')
    expect(check.output).toContain('"src/combat.js" may contain a hardcoded gameplay value')
    expect(check.output).toContain('"design/gdd/combat.md" lacks standard design headings')
    await tool('orchestrator_ticket_review', { ticket_id: characterId, approve: true, note: 'Confirm the corrected asset' })
    expect(await merge(characterId)).toBe('')
    await waitFor(() => started(feature, 'attack'), 20_000)
    expect(started(feature, 'playtest')).toBe(false)
    const attack = ticketOf(feature, 'attack')
    await waitFor(() => h.relays(`worker-${attack.id}`).some(delivery => JSON.stringify(delivery).includes('a single game hit during contact')))
    expect(h.relays(`worker-${ticketOf(feature, 'playtest').id}`)).toEqual([])
  })

  it.skipIf(process.platform === 'win32')('requires Unity combat smoke evidence before merging a Ticket', async () => {
    const feature = 'unity-combat'
    const spec = `docs/specs/${feature}/spec.md`
    const manifest = `docs/specs/${feature}/superagent.yml`
    mkdirSync(dirname(join(repo, spec)), { recursive: true })
    writeFileSync(join(repo, spec), '# Check that a second attack registers one additional hit\n')
    writeFileSync(join(repo, manifest), `feature: ${feature}
spec: ${spec}
tickets:
  - key: combat
    title: Verify Unity combat
    worktree_name: unity-combat
    depends_on: []
    acceptance:
      - Run the Unity combat smoke in the Ticket directory.
`)
    const example = join(REPO_ROOT, 'packages/skill/skill-game-studio/assets/game-studio-engine/examples', feature)
    cpSync(example, repo, { recursive: true })
    // This executable stands in for the editor. It proves the gate, while the C# assertions require Unity.
    writeFileSync(join(repo, 'editor-fixture'), `#!/bin/sh
[ "$4" = "-projectPath" ] && [ "$5" = "$(pwd -P)" ] || exit 9
[ "$6" = "-executeMethod" ] && [ "$7" = "GameStudio.Combat.StudioCombatSmoke.Run" ] || exit 10
[ "$8" = "-logFile" ] || exit 11
cat editor-result.txt > "$9"
`, { mode: 0o755 })
    const settings = h.runtime.store.settings()
    h.runtime.store.saveSettings({ ...settings, executor: { ...settings.executor,
      check: 'unity-combat: UNITY_EDITOR="$PWD/editor-fixture" node verify.mjs' } })
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'Approve Unity combat smoke check')

    const imported = await tool<HandoffImportView>('orchestrator_handoff_import', { path: manifest })
    expect(imported.created).toBe(1)
    await h.runtime.idle()
    const id = ticketOf(feature, 'combat').id
    await work(feature, 'combat', {
      files: { 'editor-result.txt': 'The editor exited without a successful combat smoke.\n' },
      subject: 'Rehearse a Unity run without combat evidence',
    })
    await tool('orchestrator_ticket_review', { ticket_id: id, approve: true, note: 'Fixture approval' })
    expect(await merge(id)).toContain('complete verification marker')
    expect(ticketOf(feature, 'combat').checks?.ok).toBe(false)

    expect(h.runtime.handbackTicket(id, { check: true }).resumed).toBe(true)
    await h.runtime.idle()
    await work(feature, 'combat', {
      files: { 'editor-result.txt': 'GAME_STUDIO_UNITY_OK unity=6000.3.26f1 bones=2 attacks=2 hits=2\n' },
      subject: 'Rehearse a Unity run with combat evidence',
    })
    const check = await h.runtime.checkTicket(id)
    expect(check.ok).toBe(true)
    expect(check.output).toContain('## unity-combat')
    expect(check.output).toContain('GAME_STUDIO_UNITY_OK unity=6000.3.26f1 bones=2 attacks=2 hits=2')
    await tool('orchestrator_ticket_review', { ticket_id: id, approve: true, note: 'Fixture review after correction' })
    expect(await merge(id)).toBe('')
  })

  it.skipIf(process.platform !== 'linux' || process.arch !== 'x64')('gates an Unreal Ticket on its build and commandlet evidence', async () => {
    const feature = 'unreal-combat'
    const spec = `docs/specs/${feature}/spec.md`
    const manifest = `docs/specs/${feature}/superagent.yml`
    mkdirSync(dirname(join(repo, spec)), { recursive: true })
    writeFileSync(join(repo, spec), '# Verify the Unreal combat fixture\n')
    writeFileSync(join(repo, manifest), `feature: ${feature}
spec: ${spec}
tickets:
  - key: combat
    title: Verify Unreal combat
    worktree_name: unreal-combat
    depends_on: []
    acceptance:
      - Build the Ticket and run its combat commandlet.
`)
    cpSync(join(REPO_ROOT, 'packages/skill/skill-game-studio/assets/game-studio-engine/examples', feature), repo, { recursive: true })
    // Fake engine programs exercise the native merge path without running Unreal C++.
    const binaries = join(repo, 'engine-fixture/Engine/Binaries')
    const dotnet = join(binaries, 'ThirdParty/DotNet/10.0/linux-x64/dotnet')
    const buildTool = join(binaries, 'DotNET/UnrealBuildTool/UnrealBuildTool.dll')
    const editor = join(binaries, 'Linux/UnrealEditor')
    for (const path of [dotnet, buildTool, editor]) mkdirSync(dirname(path), { recursive: true })
    writeFileSync(buildTool, 'fixture')
    writeFileSync(dotnet, `#!/bin/sh
[ "$5" = "-Project=$(pwd -P)/StudioCombat.uproject" ] || exit 8
test -f approved-source.txt
`, { mode: 0o755 })
    const marker = 'GAME_STUDIO_UNREAL_OK unreal=5.8.3 joints=2 attacks=2 hits=2'
    writeFileSync(editor, `#!/bin/sh
[ "$2" = "-run=StudioCombatSmoke" ] || exit 9
printf '%s' '${marker}' > "$DSH_STUDIO_UNREAL_EVIDENCE"
`, { mode: 0o755 })
    const settings = h.runtime.store.settings()
    h.runtime.store.saveSettings({ ...settings, executor: { ...settings.executor,
      check: 'unreal-combat: UNREAL_ENGINE_ROOT="$PWD/engine-fixture" UNREAL_DOTNET="" node verify.mjs' } })
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'Approve Unreal combat smoke check')

    const imported = await tool<HandoffImportView>('orchestrator_handoff_import', { path: manifest })
    expect(imported.created).toBe(1)
    await h.runtime.idle()
    const id = ticketOf(feature, 'combat').id
    await work(feature, 'combat', { files: { 'notes.md': '# Incomplete build\n' }, subject: 'Stage fixture without build input' })
    await tool('orchestrator_ticket_review', { ticket_id: id, approve: true, note: 'Fixture approval' })
    expect(await merge(id)).toContain('UnrealBuildTool failed')
    expect(ticketOf(feature, 'combat').checks?.ok).toBe(false)

    expect(h.runtime.handbackTicket(id, { check: true }).resumed).toBe(true)
    await h.runtime.idle()
    await work(feature, 'combat', { files: { 'approved-source.txt': 'Test input\n' }, subject: 'Correct the fixture build' })
    const check = await h.runtime.checkTicket(id)
    expect(check.ok).toBe(true)
    expect(check.output).toContain('## unreal-combat')
    expect(check.output).toContain(marker)
    await tool('orchestrator_ticket_review', { ticket_id: id, approve: true, note: 'Fixture review after correction' })
    expect(await merge(id)).toBe('')
  })

  it.skipIf(process.env.DSH_GAME_STUDIO_BROWSER_REHEARSAL !== '1')('requires a real browser combat smoke before merging', async () => {
    const feature = 'threejs-browser-smoke'
    const spec = `docs/specs/${feature}/spec.md`
    const manifest = `docs/specs/${feature}/superagent.yml`
    const source = join(REPO_ROOT, 'packages/skill/skill-game-studio/assets/game-studio-combat/examples/threejs-combat')
    const smoke = 'scripts/verify-threejs.mjs'
    mkdirSync(dirname(join(repo, spec)), { recursive: true })
    mkdirSync(dirname(join(repo, smoke)), { recursive: true })
    for (const path of ['index.html', 'game.mjs', 'package.json', 'npm-shrinkwrap.json']) {
      writeFileSync(join(repo, path), readFileSync(join(source, path)))
    }
    writeFileSync(join(repo, smoke), readFileSync(join(source, 'verify-threejs.mjs')))
    writeFileSync(join(repo, '.gitignore'), '/node_modules/\n')
    writeFileSync(join(repo, spec), '# Verify the playable attack in Chromium\n')
    writeFileSync(join(repo, manifest), `feature: ${feature}
spec: ${spec}
tickets:
  - key: playtest
    title: Verify real attack timing
    worktree_name: browser-playtest
    depends_on: []
    acceptance:
      - Load the eight-joint GLB and verify two attacks with one hit at 0.44 seconds each.
`)
    const settings = h.runtime.store.settings()
    h.runtime.store.saveSettings({ ...settings, executor: { ...settings.executor,
      check: `threejs-combat: node ${smoke} --head` } })
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'Approve browser combat smoke')

    const imported = await tool<HandoffImportView>('orchestrator_handoff_import', { path: manifest })
    expect(imported.created).toBe(1)
    const id = ticketOf(feature, 'playtest').id
    await h.runtime.idle()
    const launched = ticketOf(feature, 'playtest')
    expect(launched).toMatchObject({ execution: { directory: expect.any(String) } })
    expect(h.relays(`worker-${id}`).length, launched.assignments.at(-1)?.report?.summary).toBeGreaterThan(0)
    const directory = launched.execution!.directory!
    execFileSync('npm', ['ci', '--offline', '--ignore-scripts', '--no-audit'], { cwd: directory })
    const original = readFileSync(join(source, 'game.mjs'), 'utf8')
    await work(feature, 'playtest', {
      files: {
        'game.mjs': original.replace('const impact = 0.44', 'const impact = 0.64'),
        'production/qa/browser-smoke.md': '# Browser smoke\n\nRun the combat check to verify two hits at 0.44 seconds each.\n',
      },
      subject: 'Introduce a delayed contact in the fixture',
    })
    await tool('orchestrator_ticket_review', { ticket_id: id, approve: true, note: 'Fixture review' })
    expect(await merge(id)).toContain('Expected one hit when crossing the 0.44s contact frame')
    expect(ticketOf(feature, 'playtest').checks?.ok).toBe(false)
    expect(h.runtime.handbackTicket(id, { check: true }).resumed).toBe(true)
    await h.runtime.idle()

    const distantHit = original.replace('distance <= 0.32', 'distance <= 10')
    expect(distantHit).not.toBe(original)
    await work(feature, 'playtest', { files: { 'game.mjs': distantHit }, subject: 'Allow an out-of-range strike to hit' })
    await h.runtime.idle()
    await tool('orchestrator_ticket_review', { ticket_id: id, approve: true, note: 'Fixture review of spatial contact' })
    expect(await merge(id)).toContain('An out-of-range strike must miss')
    expect(h.runtime.handbackTicket(id, { check: true }).resumed).toBe(true)
    await h.runtime.idle()

    await work(feature, 'playtest', { files: { 'game.mjs': original }, subject: 'Restore the approved contact timing and reach' })
    await h.runtime.idle()
    writeFileSync(join(directory, 'game.mjs'), original + '\n// Uncommitted worktree edit\n')
    const dirty = await h.runtime.checkTicket(id)
    expect(dirty.ok).toBe(false)
    expect(dirty.output).toContain('Commit the Three.js smoke inputs')
    writeFileSync(join(directory, 'game.mjs'), original)
    const check = await h.runtime.checkTicket(id)
    expect(check.ok).toBe(true)
    const verifiedHead = git(launched.execution!.directory!, 'rev-parse', 'HEAD')
    expect(check.output).toContain(`head=${verifiedHead}`)
    expect(check.output).toMatch(/GAME_STUDIO_THREEJS_OK chromium=\S+ joints=8 attacks=2 hits=2 contact=0\.44 mixed_vertices=\d+ whiffs=1/u)
    await tool('orchestrator_ticket_review', { ticket_id: id, approve: true, note: 'Fixture review after browser verification' })
    expect(await merge(id)).toBe('')
  }, 45_000)

  it.skipIf(process.env.DSH_GAME_STUDIO_BROWSER_REHEARSAL !== '1')('binds, retargets and audits the skinned GLBs before merging their character Ticket', async () => {
    const feature = 'import-character-rig'
    const spec = `docs/specs/${feature}/spec.md`
    const manifest = `docs/specs/${feature}/superagent.yml`
    const studio = join(REPO_ROOT, 'packages/skill/skill-game-studio/assets/game-studio-combat')
    const source = join(studio, 'examples/threejs-combat')
    for (const name of ['game.mjs', 'index.html', 'verify-threejs.mjs', 'package.json', 'npm-shrinkwrap.json']) {
      cpSync(join(source, name), join(repo, name))
    }
    writeFileSync(join(repo, '.gitignore'), '/node_modules/\n')
    execFileSync('npm', ['ci', '--offline', '--ignore-scripts', '--no-audit'], { cwd: repo })
    execFileSync(process.execPath, ['verify-threejs.mjs', '--export-glb', 'source.glb'], { cwd: repo, timeout: 25_000 })
    cpSync(join(source, 'step-rig.example.json'), join(repo, 'step-rig.example.json'))
    execFileSync(process.execPath, ['verify-threejs.mjs', '--export-step-glb', 'step-character.glb'], { cwd: repo, timeout: 25_000 })
    const mapping = JSON.parse(readFileSync(join(studio, 'rig-contract.example.json'), 'utf8'))
    const glb = readFileSync(join(repo, 'source.glb'))
    const jsonSize = glb.readUInt32LE(12)
    const document = JSON.parse(glb.subarray(20, 20 + jsonSize).toString('utf8'))
    let binary = Buffer.from(glb.subarray(20 + jsonSize))
    const shoulder = document.nodes.findIndex((node: { name?: string }) => node.name === 'shoulder')
    const channel = document.animations[0].channels.find((item: { target: { node: number } }) => item.target.node === shoulder)
    const rotation = document.accessors[document.animations[0].samplers[channel.sampler].output]
    const view = document.bufferViews[rotation.bufferView]
    const lastKey = 8 + (view.byteOffset ?? 0) + (rotation.byteOffset ?? 0) + (rotation.count - 1) * (view.byteStride ?? 16)
    // The source clip ends away from rest so the browser must blend the transferred clip back to the target pose.
    for (const [index, value] of [0, 0, Math.sin(0.35), Math.cos(0.35)].entries()) {
      binary.writeFloatLE(value, lastKey + 4 * index)
    }
    const encode = (value: unknown) => {
      const encoded = Buffer.from(JSON.stringify(value), 'utf8')
      const padded = Buffer.concat([encoded, Buffer.alloc((4 - encoded.length % 4) % 4, 32)])
      const header = Buffer.from(glb.subarray(0, 20))
      header.writeUInt32LE(header.length + padded.length + binary.length, 8)
      header.writeUInt32LE(padded.length, 12)
      return Buffer.concat([header, padded, binary])
    }
    const root = document.nodes.findIndex((node: { name?: string }) => node.name === 'hips')
    const stepTimes = [0, 0.25, 0.44, 0.62, 1]
    const stepPositions = [0, -0.09, 0.42, 0.4, 0.22]
    const stepKeys = Buffer.alloc(stepTimes.length * 4)
    for (const [index, time] of stepTimes.entries()) stepKeys.writeFloatLE(time, index * 4)
    const appendTrackData = (type: string, count: number, data: Buffer, bounds: object = {}) => {
      const byteOffset = binary.length - 8
      const bufferView = document.bufferViews.push({ buffer: 0, byteOffset, byteLength: data.length }) - 1
      binary = Buffer.concat([binary, data])
      binary.writeUInt32LE(binary.length - 8, 0)
      document.buffers[0].byteLength = binary.length - 8
      return document.accessors.push({ bufferView, componentType: 5126, count, type, ...bounds }) - 1
    }
    const stepInput = appendTrackData('SCALAR', stepTimes.length, stepKeys, { min: [0], max: [1] })
    const translationRoles = { root: 'hips', supportLeg: 'leftLeg', leadLeg: 'rightLeg' }
    Object.assign(mapping.joints, translationRoles)
    mapping.translationTracks = Object.keys(translationRoles)
    const lift = [0, 0.08, 0, 0, 0]
    for (const [role, name] of Object.entries(translationRoles)) {
      const joint = document.nodes.findIndex((node: { name?: string }) => node.name === name)
      const [x, y, z] = document.nodes[joint].translation
      const multiplier = role === 'supportLeg' ? -1 : role === 'leadLeg' ? 0.15 : 1
      const frames = Buffer.alloc(stepPositions.length * 9 * 4)
      for (const [index, position] of stepPositions.entries()) {
        frames.writeFloatLE(x + position * multiplier, index * 36 + 12)
        frames.writeFloatLE(y + (role === 'leadLeg' ? lift[index]! : 0), index * 36 + 16)
        frames.writeFloatLE(z, index * 36 + 20)
        // Keep a non-zero tangent at contact and finish the body shift away from rest.
        if (index === 2) frames.writeFloatLE(0.1 * multiplier, index * 36 + 24)
      }
      const stepOutput = appendTrackData('VEC3', stepTimes.length * 3, frames)
      const sampler = document.animations[0].samplers.push({
        input: stepInput, output: stepOutput, interpolation: 'CUBICSPLINE',
      }) - 1
      document.animations[0].channels.push({ sampler, target: { node: joint, path: 'translation' } })
    }
    writeFileSync(join(repo, 'source-contract.json'), JSON.stringify(mapping))
    const sourceData = encode(document)
    writeFileSync(join(repo, 'source.glb'), sourceData)
    const unbound = structuredClone(document)
    const meshNode = unbound.nodes.find((node: { skin?: number }) => node.skin !== undefined)
    const originalJoints: number[] = unbound.skins[meshNode.skin].joints
    for (const joint of originalJoints) unbound.nodes[joint].name = 'Original_' + unbound.nodes[joint].name
    meshNode.name = 'UnboundCharacter'
    meshNode.children = (meshNode.children ?? []).filter((child: number) => !originalJoints.includes(child))
    for (const scene of unbound.scenes) scene.nodes = scene.nodes.filter((child: number) => !originalJoints.includes(child))
    delete meshNode.skin
    delete unbound.skins
    delete unbound.animations
    for (const primitive of unbound.meshes[meshNode.mesh].primitives) {
      delete primitive.attributes.JOINTS_0
      delete primitive.attributes.WEIGHTS_0
    }
    const unboundData = encode(unbound)
    writeFileSync(join(repo, 'unbound.glb'), unboundData)
    cpSync(join(studio, 'rig-landmarks.example.json'), join(repo, 'landmarks.json'))
    const bindArgs = [join(studio, 'bind-glb-mesh.mjs'), '--asset', 'unbound.glb', '--landmarks', 'landmarks.json', '--output', 'bound.glb']
    const binding = execFileSync(process.execPath, bindArgs, { cwd: repo, encoding: 'utf8' })
    const bindProof = /^GAME_STUDIO_BIND_OK (.+)$/mu.exec(binding)?.[1]
    expect(bindProof).toBeTruthy()
    expect(JSON.parse(bindProof!)).toMatchObject({ joints: 8, mixed: expect.any(Number) })
    expect(JSON.parse(bindProof!).mixed).toBeGreaterThan(0)
    expect(readFileSync(join(repo, 'unbound.glb'))).toEqual(unboundData)
    expect(() => execFileSync(process.execPath, bindArgs, { cwd: repo, stdio: 'pipe' })).toThrow(/EEXIST/u)
    const boundMapping = { ...mapping, clip: 'bound-strike', translationTracks: [] }
    writeFileSync(join(repo, 'bound-contract.json'), JSON.stringify(boundMapping))
    expect(execFileSync(process.execPath, [
      join(studio, 'retarget-glb-attack.mjs'), '--source', 'source.glb', '--source-contract', 'source-contract.json',
      '--target', 'bound.glb', '--contract', 'bound-contract.json', '--output', 'bound-attack.glb',
    ], { cwd: repo, encoding: 'utf8' })).toContain('GAME_STUDIO_RETARGET_OK')
    for (const node of document.nodes) if (node.name) node.name = 'Artist_' + node.name
    document.nodes[shoulder].rotation = [0, 0, Math.sin(0.12), Math.cos(0.12)]
    document.nodes[root].translation = [0, 0.92, 0]
    document.animations[0].name = 'other-target-clip'
    const targetData = encode(document)
    writeFileSync(join(repo, 'target.glb'), targetData)
    for (const role of Object.keys(mapping.joints)) mapping.joints[role] = 'Artist_' + mapping.joints[role]
    mapping.clip = 'artist-strike'
    mapping.translationScale = 1.25
    mapping.preview = { ...mapping.preview, target: [1.72, 0.73, 0], reach: 0.21,
      contactDisplacements: { root: [0.525, 0, 0], leadLeg: [0.60375, 0, 0] }, displacementTolerance: 0.01,
      plantedFeet: { supportLeg: { offset: [0, -0.78, 0], maxDrift: 0.01 } } }
    const contract = JSON.stringify(mapping, null, 2) + '\n'
    writeFileSync(join(repo, 'rig-contract.json'), contract)
    const retarget = join(studio, 'retarget-glb-attack.mjs')
    const retargetArgs = [retarget, '--source', 'source.glb', '--source-contract', 'source-contract.json',
      '--target', 'target.glb', '--contract', 'rig-contract.json', '--output', 'character.glb']
    const result = execFileSync(process.execPath, retargetArgs, { cwd: repo, encoding: 'utf8' })
    expect(result).toContain('GAME_STUDIO_RETARGET_OK')
    expect(readFileSync(join(repo, 'source.glb'))).toEqual(sourceData)
    expect(readFileSync(join(repo, 'target.glb'))).toEqual(targetData)
    const output = readFileSync(join(repo, 'character.glb'))
    expect(() => execFileSync(process.execPath, retargetArgs, { cwd: repo, encoding: 'utf8', stdio: 'pipe' })).toThrow(/EEXIST/u)
    expect(readFileSync(join(repo, 'character.glb'))).toEqual(output)
    const retargeted = JSON.parse(output.subarray(20, 20 + output.readUInt32LE(12)).toString('utf8'))
    expect(retargeted.animations.map((animation: { name: string }) => animation.name)).toEqual(['other-target-clip', 'artist-strike'])
    const attack = retargeted.animations[1]
    const mappedShoulder = attack.channels.find((item: { target: { node: number } }) => item.target.node === shoulder)
    const mappedRotation = retargeted.accessors[attack.samplers[mappedShoulder.sampler].output]
    const mappedView = retargeted.bufferViews[mappedRotation.bufferView]
    const firstRotation = 28 + output.readUInt32LE(12) + mappedView.byteOffset
    expect(output.readFloatLE(firstRotation + 8)).toBeCloseTo(Math.sin(0.12), 5)
    expect(output.readFloatLE(firstRotation + 12)).toBeCloseTo(Math.cos(0.12), 5)
    const mappedStep = attack.channels.find((item: { target: { path: string } }) => item.target.path === 'translation')
    expect(mappedStep.target.node).toBe(root)
    const translatedSampler = attack.samplers[mappedStep.sampler]
    expect(translatedSampler.interpolation).toBe('CUBICSPLINE')
    const translatedAccessor = retargeted.accessors[translatedSampler.output]
    const translatedView = retargeted.bufferViews[translatedAccessor.bufferView]
    const translated = 28 + output.readUInt32LE(12) + translatedView.byteOffset
    expect(output.readFloatLE(translated + 16)).toBeCloseTo(0.92, 5)
    expect(output.readFloatLE(translated + 2 * 36 + 12)).toBeCloseTo(0.525, 5)
    expect(output.readFloatLE(translated + 2 * 36 + 24)).toBeCloseTo(0.125, 5)
    expect(output.readFloatLE(translated + 2 * 36 + 28)).toBeCloseTo(0, 5)
    mkdirSync(dirname(join(repo, spec)), { recursive: true })
    writeFileSync(join(repo, spec), '# Audited character skin and attack tracks\n')
    writeFileSync(join(repo, manifest), `feature: ${feature}
spec: ${spec}
tickets:
  - key: rig
    title: Validate the imported skinned character
    worktree_name: imported-rig
    depends_on: []
    acceptance:
      - The exported GLB contains the mapped skeleton and weighted attack animation.
`)
    const script = join(studio, 'inspect-glb-rig.mjs')
    const quote = (path: string) => "'" + path.replaceAll("'", "'\\''") + "'"
    const settings = h.runtime.store.settings()
    h.runtime.store.saveSettings({ ...settings, executor: { ...settings.executor,
      check: `character-rig: node ${quote(script)} --head --asset character.glb --contract rig-contract.json\ncharacter-playback: node verify-threejs.mjs --head --asset character.glb --contract rig-contract.json\nbound-rig: node ${quote(script)} --head --asset bound-attack.glb --contract bound-contract.json\nbound-playback: node verify-threejs.mjs --head --asset bound-attack.glb --contract bound-contract.json\nstep-playback: node verify-threejs.mjs --head --asset step-character.glb --contract step-rig.example.json` } })
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'Approve the character rig inspection')
    expect((await tool<HandoffImportView>('orchestrator_handoff_import', { path: manifest })).created).toBe(1)
    await h.runtime.idle()
    const id = ticketOf(feature, 'rig').id
    const directory = ticketOf(feature, 'rig').execution!.directory!
    execFileSync('npm', ['ci', '--offline', '--ignore-scripts', '--no-audit'], { cwd: directory })
    await work(feature, 'rig', { files: { 'rig-contract.json': contract.replace('"forearm": "Artist_forearm"', '"forearm": "missing-elbow"') },
      subject: 'Introduce a missing bone mapping' })
    await h.runtime.idle()
    await tool('orchestrator_ticket_review', { ticket_id: id, approve: true, note: 'Fixture review' })
    const invalidRig = await h.runtime.checkTicket(id)
    expect(invalidRig.output).toContain('Expected one skin with the uniquely mapped role joints')
    expect(invalidRig.ok).toBe(false)
    expect(await merge(id)).toContain('The configured workspace check failed')
    expect(h.runtime.handbackTicket(id, { check: true }).resumed).toBe(true)
    await h.runtime.idle()

    const distant = JSON.stringify({ ...mapping, preview: { target: [3, 0.73, 0] } })
    await work(feature, 'rig', { files: { 'rig-contract.json': distant }, subject: 'Move the target outside the imported palm reach' })
    await h.runtime.idle()
    const distantResult = await h.runtime.checkTicket(id)
    expect(distantResult.output).toContain('GAME_STUDIO_GLB_RIG_OK')
    expect(distantResult.output).toContain('The imported palm did not reach the configured target on contact')
    expect(distantResult.ok).toBe(false)
    expect(h.runtime.handbackTicket(id, { check: true }).resumed).toBe(true)
    await h.runtime.idle()

    const incorrectDisplacement = JSON.stringify({ ...mapping, preview: {
      ...mapping.preview, contactDisplacements: { root: [0, 0, 0] },
    } })
    await work(feature, 'rig', { files: { 'rig-contract.json': incorrectDisplacement }, subject: 'Declare a false contact displacement' })
    await h.runtime.idle()
    const wrongDisplacement = await h.runtime.checkTicket(id)
    expect(wrongDisplacement.output).toContain('The imported root displacement did not match the reviewed contact pose')
    expect(wrongDisplacement.ok).toBe(false)
    expect(h.runtime.handbackTicket(id, { check: true }).resumed).toBe(true)
    await h.runtime.idle()

    const skatingSupport = JSON.stringify({ ...mapping, preview: {
      ...mapping.preview, plantedFeet: { leadLeg: { offset: [0, -0.78, 0], maxDrift: 0.01 } },
    } })
    await work(feature, 'rig', { files: { 'rig-contract.json': skatingSupport }, subject: 'Treat the moving foot as planted' })
    await h.runtime.idle()
    const falseSupport = await h.runtime.checkTicket(id)
    expect(falseSupport.output).toContain('The imported leadLeg slid before contact')
    expect(falseSupport.ok).toBe(false)
    expect(h.runtime.handbackTicket(id, { check: true }).resumed).toBe(true)
    await h.runtime.idle()

    await work(feature, 'rig', { files: { 'rig-contract.json': contract }, subject: 'Map the forearm and set the reachable target' })
    await h.runtime.idle()
    const checked = await h.runtime.checkTicket(id)
    const proof = /^GAME_STUDIO_GLB_RIG_OK (.+)$/mu.exec(checked.output)?.[1]
    expect(checked.ok, checked.output).toBe(true)
    expect(proof).toBeTruthy()
    expect(JSON.parse(proof!)).toMatchObject({ joints: 8, head: git(directory, 'rev-parse', 'HEAD'),
      duration: 1, clip: 'artist-strike', contact: 0.44, mixed: expect.any(Number) })
    const playback = /^GAME_STUDIO_IMPORTED_COMBAT_OK (.+)$/mu.exec(checked.output)?.[1]
    expect(playback).toBeTruthy()
    expect(JSON.parse(playback!)).toMatchObject({ head: git(directory, 'rev-parse', 'HEAD'), clip: 'artist-strike', hits: 1, misses: 1, blended: true })
    const displacements = JSON.parse(playback!).contactDisplacements
    expect(displacements.root[0]).toBeCloseTo(0.525, 5)
    expect(displacements.leadLeg[0]).toBeCloseTo(0.60375, 5)
    expect(JSON.parse(playback!).maxObservedFootDrift.supportLeg).toBeLessThan(0.01)
    const boundPlayback = [...checked.output.matchAll(/^GAME_STUDIO_IMPORTED_COMBAT_OK (.+)$/gmu)]
      .map(match => JSON.parse(match[1]!)).find(item => item.clip === 'bound-strike')
    expect(boundPlayback).toMatchObject({ head: git(directory, 'rev-parse', 'HEAD'), hits: 1, misses: 1, blended: true })
    const stepped = [...checked.output.matchAll(/^GAME_STUDIO_IMPORTED_COMBAT_OK (.+)$/gmu)]
      .map(match => JSON.parse(match[1]!)).find(item => item.clip === 'step-attack')
    expect(stepped).toMatchObject({ head: git(directory, 'rev-parse', 'HEAD'), joints: 10, hits: 1, misses: 1,
      blendedDisplacements: ['root'] })
    expect(stepped.maxObservedFootDrift.supportShin).toBeLessThan(0.01)
    await tool('orchestrator_ticket_review', { ticket_id: id, approve: true, note: 'Fixture review checks the imported GLB' })
    expect(await merge(id)).toBe('')
  }, 45_000)

  it.skipIf(process.env.DSH_GAME_STUDIO_GODOT_REHEARSAL !== '1')('requires a real Godot combat smoke before merging', async () => {
    const feature = 'godot-combat'
    const spec = `docs/specs/${feature}/spec.md`
    const manifest = `docs/specs/${feature}/superagent.yml`
    const source = join(REPO_ROOT, 'packages/skill/skill-game-studio/assets/game-studio-engine/examples', feature)
    for (const file of ['project.godot', 'combat.gd', 'main.tscn', 'verify.mjs', '.gitignore']) {
      writeFileSync(join(repo, file), readFileSync(join(source, file)))
    }
    const project = [
      'engine:', '  name: Godot', '  version: "4.7.2"', '  rendering: GL Compatibility',
      'commands:', '  build: godot --headless --export-release "Linux Desktop"',
      '  test: godot --headless --script res://combat.gd', '',
    ].join('\n')
    writeFileSync(join(repo, 'project.yaml'), project)
    writeFileSync(join(repo, 'export_presets.cfg'), '[preset.0]\nname="Linux Desktop"\n')
    mkdirSync(dirname(join(repo, spec)), { recursive: true })
    writeFileSync(join(repo, spec), '# Verify the Godot skinned arm and its contact frame\n')
    writeFileSync(join(repo, manifest), `feature: ${feature}
spec: ${spec}
tickets:
  - key: combat
    title: Verify Godot skin and timing
    worktree_name: godot-playtest
    depends_on: []
    acceptance:
      - Load two mesh skin binds, hit once per 0.44-second contact, and recover the resting pose.
`)
    const settings = h.runtime.store.settings()
    const coherence = join(REPO_ROOT, 'packages/skill/skill-game-studio/assets/game-studio-engine/check-coherence.mjs')
    h.runtime.store.saveSettings({ ...settings, executor: { ...settings.executor,
      check: 'godot-combat: node verify.mjs --head\n' +
        'godot-coherence: node "' + coherence + '" --head --require-match version.project --require-match godot.rendering --require-match godot.export --require-match commands.test' } })
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'Approve Godot combat smoke')

    const imported = await tool<HandoffImportView>('orchestrator_handoff_import', { path: manifest })
    expect(imported.created).toBe(1)
    await h.runtime.idle()
    const id = ticketOf(feature, 'combat').id
    expect(started(feature, 'combat')).toBe(true)
    const original = readFileSync(join(source, 'combat.gd'), 'utf8')
    await work(feature, 'combat', {
      files: {
        'combat.gd': original.replace('const CONTACT_TIME := 0.44', 'const CONTACT_TIME := 0.64'),
        'production/qa/godot-smoke.md': '# Combat smoke\n\nCheck the skin and contact with the approved Godot editor.\n',
      },
      subject: 'Introduce a delayed Godot contact in the fixture',
    })
    await tool('orchestrator_ticket_review', { ticket_id: id, approve: true, note: 'Fixture review' })
    const delayed = await h.runtime.checkTicket(id)
    expect(delayed.output).toContain('Contact did not emit exactly one hit')
    expect(delayed.ok).toBe(false)
    expect(await merge(id)).toContain('The configured workspace check failed')
    expect(ticketOf(feature, 'combat').checks?.ok).toBe(false)

    expect(h.runtime.handbackTicket(id, { check: true }).resumed).toBe(true)
    await h.runtime.idle()
    await work(feature, 'combat', { files: {
      'combat.gd': original,
      'project.yaml': project.replace('"4.7.2"', '"4.6.1"').replace('GL Compatibility', 'Forward+').replace('Linux Desktop', 'Wrong preset'),
    }, subject: 'Restore contact but misdeclare the engine settings' })
    await h.runtime.idle()
    const mismatch = await h.runtime.checkTicket(id)
    expect(mismatch.output).toContain('GAME_STUDIO_GODOT_OK')
    expect(mismatch.output).toContain('[DIFFERS] version.project')
    expect(mismatch.output).toContain('[DIFFERS] godot.rendering')
    expect(mismatch.output).toContain('[DIFFERS] godot.export')
    expect(mismatch.ok).toBe(false)
    await tool('orchestrator_ticket_review', { ticket_id: id, approve: true, note: 'Validate the immutable engine configuration.' })
    expect(await merge(id)).toContain('The configured workspace check failed')
    expect(h.runtime.handbackTicket(id, { check: true }).resumed).toBe(true)
    await h.runtime.idle()
    await work(feature, 'combat', { files: { 'project.yaml': project }, subject: 'Align the Godot engine settings' })
    await h.runtime.idle()
    const check = await h.runtime.checkTicket(id)
    const directory = ticketOf(feature, 'combat').execution!.directory!
    expect(check.ok).toBe(true)
    expect(check.output).toContain('GAME_STUDIO_GODOT_OK bones=2 attacks=2 hits=2 godot=4.')
    expect(check.output).toContain('GAME_STUDIO_COHERENCE_OK')
    expect(check.output).toContain(`head=${git(directory, 'rev-parse', 'HEAD')}`)
    await tool('orchestrator_ticket_review', { ticket_id: id, approve: true, note: 'Fixture review after verification' })
    expect(await merge(id)).toBe('')
  }, 45_000)

  it('requires a valid committed prototype baseline before merging a tuning Ticket', async () => {
    const feature = 'prototype-tuning'
    const spec = `docs/specs/${feature}/spec.md`
    const manifest = `docs/specs/${feature}/superagent.yml`
    const prototype = 'game'
    const data = `${prototype}/assets/data/prototype.json`
    const source = join(REPO_ROOT, 'packages/skill/skill-game-studio/assets/game-studio-prototype/examples/one-shot-lean')
    cpSync(source, join(repo, prototype), { recursive: true })
    const original = readFileSync(join(repo, data), 'utf8')
    mkdirSync(dirname(join(repo, spec)), { recursive: true })
    writeFileSync(join(repo, spec), '# Raise Beacon Field movement speed to 260\n')
    writeFileSync(join(repo, manifest), `feature: ${feature}
spec: ${spec}
tickets:
  - key: speed
    title: Tune the Beacon Field movement speed
    worktree_name: tune-speed
    depends_on: []
    acceptance:
      - The committed speed is 260 and respects the prototype tuning grid.
`)
    const settings = h.runtime.store.settings()
    h.runtime.store.saveSettings({ ...settings, executor: { ...settings.executor,
      check: 'prototype-tuning: cd game && node tune-config.mjs --check --head && node share.mjs --check' } })
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'Approve prototype tuning handoff')

    const imported = await tool<HandoffImportView>('orchestrator_handoff_import', { path: manifest })
    expect(imported.created).toBe(1)
    await h.runtime.idle()
    const id = ticketOf(feature, 'speed').id
    const directory = ticketOf(feature, 'speed').execution!.directory!
    const baseline = join(directory, data)
    const patch = join(root, 'tuning.json')
    const runTuning = (...args: string[]) => execFileSync(process.execPath, ['tune-config.mjs', ...args],
      { cwd: join(directory, prototype), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    writeFileSync(patch, JSON.stringify({ version: 1, changes: [
      { name: 'speed', before: 220, after: 260 }, { name: 'duration', before: 19, after: 20 },
    ] }))
    expect(() => runTuning('--apply', patch)).toThrow(/Baseline changed for duration/u)
    expect(readFileSync(baseline, 'utf8')).toBe(original)

    await work(feature, 'speed', { files: { [data]: original.replace('"value": 220', '"value": 222') }, subject: 'Introduce off-grid speed' })
    writeFileSync(baseline, original)
    expect(runTuning('--check')).toContain('GAME_STUDIO_TUNING_OK')
    expect(() => runTuning('--check', '--head')).toThrow(/Invalid baseline for speed/u)
    writeFileSync(baseline, original.replace('"value": 220', '"value": 222'))
    await tool('orchestrator_ticket_review', { ticket_id: id, approve: true, note: 'Fixture review' })
    expect(await merge(id)).toContain('Invalid baseline for speed')
    expect(h.runtime.handbackTicket(id, { check: true }).resumed).toBe(true)
    await h.runtime.idle()

    writeFileSync(baseline, original)
    writeFileSync(patch, JSON.stringify({ version: 1, changes: [{ name: 'speed', before: 220, after: 260 }] }))
    expect(runTuning('--check', patch)).toContain('GAME_STUDIO_TUNING_OK')
    expect(runTuning('--apply', patch)).toContain('GAME_STUDIO_TUNING_APPLIED')
    const tuned = readFileSync(baseline, 'utf8')
    expect(JSON.parse(tuned).values.speed.value).toBe(260)
    await work(feature, 'speed', { files: { [data]: tuned }, subject: 'Apply reviewed tuning patch' })
    await h.runtime.idle()
    const check = await h.runtime.checkTicket(id)
    expect(check.ok).toBe(true)
    expect(check.output).toContain(`GAME_STUDIO_TUNING_OK seed=1 head=${git(directory, 'rev-parse', 'HEAD')}`)
    expect(check.output).toContain('GAME_STUDIO_SHARE_OK')
    await tool('orchestrator_ticket_review', { ticket_id: id, approve: true, note: 'Fixture review after correction' })
    expect(await merge(id)).toBe('')
    const exportResult = execFileSync(process.execPath, ['share.mjs', '--export'], { cwd: join(repo, prototype), encoding: 'utf8' })
    const shareDirectory = exportResult.split('\n').find(line => line.startsWith('dir='))!.slice(4)
    const build = JSON.parse(readFileSync(join(shareDirectory, 'build.json'), 'utf8'))
    expect(build.head).toBe(git(repo, 'rev-parse', 'HEAD'))
    expect(Object.keys(build.files)).toEqual(['index.html', 'game.mjs', 'tuning.mjs', 'assets/data/prototype.json'])
    expect(readFileSync(join(shareDirectory, 'game.mjs'), 'utf8')).not.toMatch(/window\.game|tune\.mjs/u)
    expect(JSON.parse(readFileSync(join(repo, data), 'utf8')).values.speed.value).toBe(260)
  })

  it.skipIf(process.env.DSH_GAME_STUDIO_PHASE_REHEARSAL !== '1')('checks committed phase evidence before merging a stage update', async () => {
    const feature = 'studio-phase'
    const spec = `docs/specs/${feature}/spec.md`
    const manifest = `docs/specs/${feature}/superagent.yml`
    const yaml = (stage: string) => `project:\n  stage: ${stage}\nmodes:\n  workflow: minimal\n`
    const record = (acceptedRisks: string[]) => JSON.stringify({ version: 1, from: 'pre-production', target: 'production',
      assessments: [
        { id: 'brief-build-order', result: 'pass', note: 'Reviewed the fixture story and brief in this Ticket.' },
        { id: 'brief-core-loop', result: 'pass', note: 'Replayed the fixture from start to result.' },
        { id: 'brief-core-fun', result: 'concern', note: 'One initial playtest succeeded, but a second group is still needed.' },
      ], acceptedRisks })
    const report = 'production/gates/production.json'
    for (const file of [spec, 'production/stage.txt', 'design/game-brief.md', 'production/epics/game/story-01.md']) {
      mkdirSync(dirname(join(repo, file)), { recursive: true })
    }
    writeFileSync(join(repo, 'project.yaml'), yaml('Pre-Production'))
    writeFileSync(join(repo, 'production/stage.txt'), 'Pre-Production\n')
    writeFileSync(join(repo, 'design/game-brief.md'), '# Brief\nTest a playable loop.\n')
    writeFileSync(join(repo, 'production/epics/game/story-01.md'), '# Play a complete round\nVerify the result screen.\n')
    writeFileSync(join(repo, spec), '# Advance the fixture to Production after checking the candidate\n')
    writeFileSync(join(repo, manifest), `feature: ${feature}
spec: ${spec}
tickets:
  - key: advance
    title: Advance the game phase
    worktree_name: studio-advance
    depends_on: []
    acceptance:
      - The canonical and compatibility stage files agree and required evidence is reviewed.
`)
    const settings = h.runtime.store.settings()
    h.runtime.store.saveSettings({ ...settings, executor: { ...settings.executor, check: 'previous-check: true' } })
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'Approve stage handoff')
    const base = git(repo, 'rev-parse', 'HEAD')
    const imported = await tool<HandoffImportView>('orchestrator_handoff_import', { path: manifest })
    expect(imported.created).toBe(1)
    await h.runtime.idle()
    const id = ticketOf(feature, 'advance').id
    await work(feature, 'advance', { files: { 'project.yaml': yaml('Production') }, subject: 'Change one stage file' })
    const previousCheck = await waitFor(() => ticketOf(feature, 'advance').checks)
    expect(previousCheck.ok).toBe(true)

    const phaseCheck = join(REPO_ROOT, 'packages/skill/skill-game-studio/assets/game-studio-review/check-phase.mjs')
    h.runtime.store.saveSettings({ ...settings, executor: { ...settings.executor, check: `studio-phase: node "${phaseCheck}"` } })
    await tool('orchestrator_ticket_review', { ticket_id: id, approve: true, note: 'Fixture review' })
    expect(await merge(id)).toContain('Stage files disagree')
    expect(git(repo, 'rev-parse', 'HEAD')).toBe(base)
    expect(h.runtime.handbackTicket(id, { check: true }).resumed).toBe(true)
    await h.runtime.idle()

    await work(feature, 'advance', {
      files: { 'production/stage.txt': 'Production\n' }, subject: 'Synchronize the stage files without evidence',
    })
    await h.runtime.idle()
    const pending = await h.runtime.checkTicket(id)
    expect(pending.ok).toBe(false)
    expect(pending.output).toContain('Phase preflight: NOT ASSESSED')
    expect(h.runtime.handbackTicket(id, { check: true }).resumed).toBe(true)
    await h.runtime.idle()

    await work(feature, 'advance', { files: { [report]: record([]) }, subject: 'Record playtest observations without accepting risk' })
    await h.runtime.idle()
    const unaccepted = await h.runtime.checkTicket(id)
    expect(unaccepted.ok).toBe(false)
    expect(unaccepted.output).toContain('Record exactly these accepted risks for review: brief-core-fun')
    expect(h.runtime.handbackTicket(id, { check: true }).resumed).toBe(true)
    await h.runtime.idle()

    const directory = ticketOf(feature, 'advance').execution!.directory!
    const prepare = join(REPO_ROOT, 'packages/skill/skill-game-studio/assets/game-studio-review/prepare-phase.mjs')
    const plan = [prepare, '--base', base, '--to', 'production']
    const shared = '# Keep this project comment\nproject:\n  stage: "Pre-Production"  # approved base\nmodes:\n  workflow: minimal\n'
    writeFileSync(join(directory, 'project.yaml'), shared)
    writeFileSync(join(directory, 'production/stage.txt'), 'Pre-Production\r\n')
    expect(() => execFileSync(process.execPath, [...plan, '--apply'], { cwd: directory, stdio: 'pipe' }))
      .toThrow(/Record exactly these accepted risks/u)
    expect(readFileSync(join(directory, 'project.yaml'), 'utf8')).toBe(shared)
    writeFileSync(join(directory, report), record(['brief-core-fun']))
    const preview = execFileSync(process.execPath, plan, { cwd: directory, encoding: 'utf8' })
    expect(preview).toContain('GAME_STUDIO_PHASE_PLAN')
    expect(preview).toContain('"files":["project.yaml","production/stage.txt"]')
    expect(readFileSync(join(directory, 'project.yaml'), 'utf8')).toBe(shared)
    expect(readFileSync(join(directory, 'production/stage.txt'), 'utf8')).toBe('Pre-Production\r\n')

    const prepared = execFileSync(process.execPath, [...plan, '--apply'], { cwd: directory, encoding: 'utf8' })
    expect(prepared).toContain('GAME_STUDIO_PHASE_PREPARED')
    expect(readFileSync(join(directory, 'project.yaml'), 'utf8')).toBe(shared.replace('"Pre-Production"', '"Production"'))
    expect(readFileSync(join(directory, 'production/stage.txt'), 'utf8')).toBe('Production\r\n')
    expect(git(directory, 'diff', '--cached', '--name-only')).toBe('')
    expect(execFileSync(process.execPath, [...plan, '--apply'], { cwd: directory, encoding: 'utf8' }))
      .toContain('"files":[]')

    await work(feature, 'advance', { files: {}, subject: 'Prepare the advance after the reviewed playtest risk' })
    await h.runtime.idle()
    const candidate = git(ticketOf(feature, 'advance').execution!.directory!, 'rev-parse', 'HEAD')
    const passed = await h.runtime.checkTicket(id)
    expect(passed.ok).toBe(true)
    expect(passed.output).toContain(`GAME_STUDIO_PHASE_OK head=${candidate} from=Pre-Production to=Production`)
    expect(await merge(id)).toMatch(/review|approv/iu)
    await tool('orchestrator_ticket_review', { ticket_id: id, approve: true, note: 'Fixture owner accepts the named playtest risk and stage change.' })
    expect(await merge(id)).toBe('')
    expect(git(repo, 'rev-parse', 'HEAD')).toBe(candidate)
    expect(readFileSync(join(repo, 'project.yaml'), 'utf8')).toBe(shared.replace('"Pre-Production"', '"Production"'))
    expect(readFileSync(join(repo, 'production/stage.txt'), 'utf8')).toBe('Production\r\n')
  }, 30_000)

  it.skipIf(process.env.DSH_GAME_STUDIO_PHASE_REHEARSAL !== '1')('preserves registry identifiers when merging a Superagent Ticket', async () => {
    const feature = 'studio-registry'
    const spec = `docs/specs/${feature}/spec.md`
    const manifest = `docs/specs/${feature}/superagent.yml`
    const entities = 'design/registry/entities.yaml'
    const requirements = 'docs/architecture/tr-registry.yaml'
    const entityYaml = 'entities:\n  - name: training-dummy\n    status: active\n'
    const requirementYaml = 'requirements:\n  - id: TR-combat-001\n    status: active\n'
    const story = 'production/epics/combat/story-001.md'
    for (const file of [spec, entities, requirements, story]) mkdirSync(dirname(join(repo, file)), { recursive: true })
    writeFileSync(join(repo, entities), entityYaml)
    writeFileSync(join(repo, requirements), requirementYaml)
    writeFileSync(join(repo, story), '# Attack fixture\nUses TR-combat-001.\n')
    writeFileSync(join(repo, spec), '# Replace an attack requirement while retaining its ID\n')
    writeFileSync(join(repo, manifest), `feature: ${feature}
spec: ${spec}
tickets:
  - key: edit
    title: Update combat identifiers
    worktree_name: update-registry
    depends_on: []
    acceptance:
      - Existing entity names and requirement IDs remain addressable.
`)
    git(repo, 'add', '.')
    git(repo, 'commit', '-qm', 'Approve the game registry handoff')
    const base = git(repo, 'rev-parse', 'HEAD')
    const command = join(REPO_ROOT, 'packages/skill/skill-game-studio/assets/game-studio-review/check-registries.mjs')
    const settings = h.runtime.store.settings()
    h.runtime.store.saveSettings({ ...settings, executor: { ...settings.executor, check: `studio-registries: node "${command}"` } })
    expect((await tool<HandoffImportView>('orchestrator_handoff_import', { path: manifest })).created).toBe(1)
    await h.runtime.idle()
    const id = ticketOf(feature, 'edit').id
    const directory = ticketOf(feature, 'edit').execution!.directory!
    await work(feature, 'edit', { files: { [entities]: 'entities: []\n',
      [requirements]: requirementYaml.replace('001', '002').replace('active', 'renamed') }, subject: 'Accidentally renumber an ID' })
    await h.runtime.idle()
    const failed = await h.runtime.checkTicket(id)
    expect(failed.ok).toBe(false)
    expect(failed.output).toContain('removed entities[1] "training-dummy"')
    expect(failed.output).toContain('removed requirements[1] "TR-combat-001"')
    expect(failed.output).toContain('requirements[1] "TR-combat-002" has an invalid status')
    // A dirty working copy cannot mask a rejected candidate commit.
    writeFileSync(join(directory, entities), entityYaml)
    expect((await h.runtime.checkTicket(id)).output).toContain('removed entities[1]')
    git(directory, 'restore', '--', entities)
    await tool('orchestrator_ticket_review', { ticket_id: id, approve: true, note: 'Fixture review before the committed check.' })
    expect(await merge(id)).toContain('removed requirements[1] "TR-combat-001"')
    expect(git(repo, 'rev-parse', 'HEAD')).toBe(base)
    expect(h.runtime.handbackTicket(id, { check: true }).resumed).toBe(true)
    await h.runtime.idle()
    const replacement = requirementYaml.replace('active', '\"superseded-by: TR-combat-002\"') + '  - id: TR-combat-002\n    status: active\n'
    await work(feature, 'edit', { files: { [entities]: entityYaml,
      [requirements]: replacement + '    gdd: design/gdd/unwritten.md\n',
      [story]: '# Attack fixture\nUses TR-combat-404.\n' }, subject: 'Leave missing registry and story references' })
    await h.runtime.idle()
    const references = await h.runtime.checkTicket(id)
    expect(references.ok).toBe(false)
    expect(references.output).toContain('story-001.md:2 cites unknown technical requirement TR-combat-404')
    expect(references.output).toContain('gdd is missing "design/gdd/unwritten.md"')
    expect(h.runtime.handbackTicket(id, { check: true }).resumed).toBe(true)
    await h.runtime.idle()
    await work(feature, 'edit', { files: { [entities]: entityYaml.replace('active', 'deprecated'),
      [requirements]: replacement, [story]: '# Attack fixture\nUses TR-combat-002.\n' }, subject: 'Preserve IDs and mark the replacement' })
    await h.runtime.idle()
    const candidate = git(directory, 'rev-parse', 'HEAD')
    const passed = await h.runtime.checkTicket(id)
    expect(passed.ok, passed.output).toBe(true)
    expect(passed.output).toContain(`GAME_STUDIO_REGISTRY_OK head=${candidate} base=${base}`)
    await tool('orchestrator_ticket_review', { ticket_id: id, approve: true, note: 'Reviewed the permanent IDs and replacement status.' })
    expect(await merge(id)).toBe('')
    expect(readFileSync(join(repo, requirements), 'utf8')).toBe(replacement)
  }, 25_000)

  it.skipIf(!process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE)('checks a generated Three.js starter in its Superagent Ticket', async () => {
    const feature = 'studio-web-starter'
    const spec = `docs/specs/${feature}/spec.md`
    const manifest = `docs/specs/${feature}/superagent.yml`
    const command = join(REPO_ROOT, 'packages/skill/skill-game-studio/assets/game-studio-engine/web-starter/create-web-starter.mjs')
    const creation = execFileSync(process.execPath, [command, '--renderer', 'three', '--title', 'Forest & Field', '--output', 'game'], { cwd: repo, encoding: 'utf8' })
    expect(creation).toContain('GAME_STUDIO_WEB_STARTER_OK')
    expect(readFileSync(join(repo, 'game/index.html'), 'utf8')).toContain('<title>Forest &amp; Field</title>')
    const source = readFileSync(join(repo, 'game/src/main.ts'), 'utf8')
    expect(() => execFileSync(process.execPath, [command, '--renderer', 'pixi', '--title', 'Rejected', '--output', 'game'], { cwd: repo, stdio: 'pipe' })).toThrow(/EEXIST/u)
    expect(readFileSync(join(repo, 'game/src/main.ts'), 'utf8')).toBe(source)
    mkdirSync(dirname(join(repo, spec)), { recursive: true })
    writeFileSync(join(repo, spec), '# Review the generated Web starter\n')
    writeFileSync(join(repo, manifest), `feature: ${feature}
spec: ${spec}
tickets:
  - key: boot
    title: Boot the nested Three.js game
    worktree_name: studio-web-boot
    depends_on: []
    acceptance:
      - The committed starter runs its rules tests and the browser replays a seeded input.
`)
    const settings = h.runtime.store.settings()
    h.runtime.store.saveSettings({ ...settings, executor: { ...settings.executor,
      check: 'web-starter: cd game && DSH_GAME_STUDIO_NPM_OFFLINE=1 node verify-starter.mjs --head' } })
    git(repo, 'add', '.')
    git(repo, 'commit', '-qm', 'Approve the Web starter handoff')
    expect((await tool<HandoffImportView>('orchestrator_handoff_import', { path: manifest })).created).toBe(1)
    await h.runtime.idle()
    const id = ticketOf(feature, 'boot').id
    const directory = ticketOf(feature, 'boot').execution!.directory!
    await work(feature, 'boot', { files: { 'game/src/main.ts': source + '\nUnresolvedBootRegression()\n' }, subject: 'Break the starter build' })
    await h.runtime.idle()
    const failed = await h.runtime.checkTicket(id)
    expect(failed.ok, failed.output).toBe(false)
    expect(failed.output).toContain('UnresolvedBootRegression')
    expect(h.runtime.handbackTicket(id, { check: true }).resumed).toBe(true)
    await h.runtime.idle()
    await work(feature, 'boot', { files: { 'game/src/main.ts': source + '\n// Review replay on the corrected build.\n' }, subject: 'Restore reviewed starter' })
    await h.runtime.idle()
    const checked = await h.runtime.checkTicket(id)
    const candidate = git(directory, 'rev-parse', 'HEAD')
    expect(checked.ok, checked.output).toBe(true)
    expect(checked.output).toContain(`GAME_STUDIO_WEB_STARTER_VERIFIED head=${candidate}`)
    await tool('orchestrator_ticket_review', { ticket_id: id, approve: true, note: 'Chromium replay passed for the committed starter.' })
    expect(await merge(id)).toBe('')
  }, 60_000)

  it.skipIf(!process.env.DSH_GAME_STUDIO_PLAYTEST_MODULE)('replays a committed Web prototype before merging its Ticket', async () => {
    const feature = 'prototype-replay'
    const spec = `docs/specs/${feature}/spec.md`
    const manifest = `docs/specs/${feature}/superagent.yml`
    const modulePath = process.env.DSH_GAME_STUDIO_PLAYTEST_MODULE!
    const quote = (path: string) => "'" + path.replaceAll("'", "'\\''") + "'"
    const source = join(REPO_ROOT, 'packages/skill/skill-game-studio/assets/game-studio-prototype/examples/one-shot-lean')
    cpSync(source, join(repo, 'game'), { recursive: true })
    mkdirSync(dirname(join(repo, spec)), { recursive: true })
    writeFileSync(join(repo, spec), '# Verify the committed Beacon Field replay\n')
    writeFileSync(join(repo, manifest), `feature: ${feature}
spec: ${spec}
tickets:
  - key: replay
    title: Verify score and result with the seed 262 replay
    worktree_name: beacon-playtest
    depends_on: []
    acceptance:
      - The approved replay collects a beacon and reaches the result screen in Chromium.
`)
    const settings = h.runtime.store.settings()
    h.runtime.store.saveSettings({ ...settings, executor: { ...settings.executor,
      check: `prototype-replay: cd game && node ${quote(join(source, 'verify-playtest.mjs'))} --head --brief --playwright ${quote(modulePath)}` } })
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'Approve committed Web replay')

    const imported = await tool<HandoffImportView>('orchestrator_handoff_import', { path: manifest })
    expect(imported.created).toBe(1)
    await h.runtime.idle()
    const id = ticketOf(feature, 'replay').id
    const directory = ticketOf(feature, 'replay').execution!.directory!
    const original = readFileSync(join(source, 'game.mjs'), 'utf8')
    const regression = original.replace('state.score++', 'state.score += 0')
    expect(regression).not.toBe(original)
    await work(feature, 'replay', { files: { 'game/game.mjs': regression }, subject: 'Introduce a score regression' })
    await h.runtime.idle()
    writeFileSync(join(directory, 'game/game.mjs'), original)
    try {
      const broken = await h.runtime.checkTicket(id)
      expect(broken.ok).toBe(false)
      expect(broken.output).toContain('Playtest step 2 did not reach the required score')
    } finally {
      writeFileSync(join(directory, 'game/game.mjs'), regression)
    }
    await tool('orchestrator_ticket_review', { ticket_id: id, approve: true, note: 'Fixture review' })
    expect(await merge(id)).toContain('Playtest step 2 did not reach the required score')
    expect(h.runtime.handbackTicket(id, { check: true }).resumed).toBe(true)
    await h.runtime.idle()

    const html = readFileSync(join(source, 'index.html'), 'utf8')
    const unreadable = html.replace('#status {', '#status { color: #0b1216;')
    expect(unreadable).not.toBe(html)
    await work(feature, 'replay', { files: { 'game/game.mjs': original, 'game/index.html': unreadable },
      subject: 'Restore scoring but reduce result text contrast' })
    await h.runtime.idle()
    const contrast = await h.runtime.checkTicket(id)
    expect(contrast.ok).toBe(false)
    expect(contrast.output).toContain('Text contrast is under 3:1')
    expect(h.runtime.handbackTicket(id, { check: true }).resumed).toBe(true)
    await h.runtime.idle()

    await work(feature, 'replay', { files: { 'game/index.html': html }, subject: 'Restore readable text and rerun the playtest' })
    await h.runtime.idle()
    const result = await h.runtime.checkTicket(id)
    expect(result.ok).toBe(true)
    const proof = /^GAME_STUDIO_WEB_PLAYTEST_OK (.+)$/mu.exec(result.output)?.[1]
    expect(proof).toBeTruthy()
    expect(JSON.parse(proof!)).toMatchObject({ head: git(directory, 'rev-parse', 'HEAD'), seed: 262, scene: 'result', score: 1, brief: 5, textScenes: 5 })
    await tool('orchestrator_ticket_review', { ticket_id: id, approve: true, note: 'Fixture review with a completed Chromium replay' })
    expect(await merge(id)).toBe('')
  }, 45_000)

  it.skipIf(!process.env.DSH_GAME_STUDIO_PLAYTEST_MODULE)('preserves the one-shot replay while growing to TypeScript', async () => {
    const feature = 'grow-prototype'
    const spec = `docs/specs/${feature}/spec.md`
    const manifest = `docs/specs/${feature}/superagent.yml`
    const studio = join(REPO_ROOT, 'packages/skill/skill-game-studio/assets')
    const grow = join(studio, 'game-studio-grow/grow-one-shot.mjs')
    const verify = join(studio, 'game-studio-grow/verify-growth.mjs')
    const source = join(studio, 'game-studio-prototype/examples/one-shot-lean')
    const playwright = process.env.DSH_GAME_STUDIO_PLAYTEST_MODULE!
    const quote = (path: string) => "'" + path.replaceAll("'", "'\\''") + "'"
    cpSync(source, join(repo, 'prototype'), { recursive: true })
    mkdirSync(dirname(join(repo, spec)), { recursive: true })
    writeFileSync(join(repo, spec), '# Grow Beacon Field and keep the approved behavior\n')
    writeFileSync(join(repo, manifest), `feature: ${feature}
spec: ${spec}
tickets:
  - key: grow
    title: Grow the one-shot into a TypeScript game
    worktree_name: beacon-growth
    depends_on: []
    acceptance:
      - The built TypeScript game matches the reference replay from the approved source commit.
`)
    const settings = h.runtime.store.settings()
    h.runtime.store.saveSettings({ ...settings, executor: { ...settings.executor,
      check: `grow-replay: cd game && node ${quote(verify)} --offline --playwright ${quote(playwright)}` } })
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'Approve growth baseline')
    const baseline = git(repo, 'rev-parse', 'HEAD')
    const imported = await tool<HandoffImportView>('orchestrator_handoff_import', { path: manifest })
    expect(imported.created).toBe(1)
    await h.runtime.idle()
    const id = ticketOf(feature, 'grow').id
    const directory = ticketOf(feature, 'grow').execution!.directory!
    const args = ['--source', 'prototype', '--dest', 'game']
    expect(execFileSync(process.execPath, [grow, 'guard', ...args], { cwd: directory, encoding: 'utf8' }))
      .toContain('GAME_STUDIO_GROW_GUARD_OK')
    expect(execFileSync(process.execPath, [grow, 'create', ...args], { cwd: directory, encoding: 'utf8' }))
      .toContain('GAME_STUDIO_GROW_CREATE_OK')

    const file = 'game/assets/data/prototype.json'
    const approved = readFileSync(join(directory, file), 'utf8')
    await work(feature, 'grow', { files: { [file]: approved.replace('"value": 220', '"value": 230') },
      subject: 'Introduce a movement drift that still completes the level' })
    await h.runtime.idle()
    await tool('orchestrator_ticket_review', { ticket_id: id, approve: true, note: 'Fixture authorizes the growth attempt' })
    expect(await merge(id)).toContain('Active run differs from the approved reference')
    expect(git(repo, 'rev-parse', 'HEAD')).toBe(baseline)
    expect(h.runtime.handbackTicket(id, { check: true }).resumed).toBe(true)
    await h.runtime.idle()

    await work(feature, 'grow', { files: { [file]: approved }, subject: 'Restore the approved movement data' })
    await h.runtime.idle()
    const result = await h.runtime.checkTicket(id)
    expect(result.ok, result.output).toBe(true)
    expect(result.output).toContain(`GAME_STUDIO_GROW_REPLAY_OK head=${git(directory, 'rev-parse', 'HEAD')} reference=${baseline}`)
    expect(result.output).toContain('GAME_STUDIO_WEB_RELEASE_OK')
    await tool('orchestrator_ticket_review', { ticket_id: id, approve: true, note: 'Fixture approves the matching replay' })
    expect(await merge(id)).toBe('')
    expect(git(repo, 'diff', baseline, 'HEAD', '--', 'prototype')).toBe('')

    const story = 'accept-prototype-iteration'
    const storySpec = `docs/specs/${story}/spec.md`
    const storyManifest = `docs/specs/${story}/superagent.yml`
    mkdirSync(dirname(join(repo, storySpec)), { recursive: true })
    writeFileSync(join(repo, storySpec), '# Accept the new movement speed after playtesting\n')
    writeFileSync(join(repo, storyManifest), `feature: ${story}
spec: ${storySpec}
tickets:
  - key: speed
    title: Adopt the approved movement speed
    worktree_name: beacon-iteration
    depends_on: []
    acceptance:
      - The new reviewed replay becomes the baseline for later Tickets.
`)
    git(repo, 'add', storySpec, storyManifest)
    git(repo, 'commit', '-q', '-m', 'Approve movement speed iteration Ticket')
    const storyImport = await tool<HandoffImportView>('orchestrator_handoff_import', { path: storyManifest })
    expect(storyImport.created).toBe(1)
    await h.runtime.idle()
    const storyId = ticketOf(story, 'speed').id
    const worktree = ticketOf(story, 'speed').execution!.directory!
    const gameDirectory = join(worktree, 'game')
    await work(story, 'speed', { files: { [file]: approved.replace('"value": 220', '"value": 230') },
      subject: 'Increase movement speed after approved playtesting' })
    await h.runtime.idle()
    const changed = git(worktree, 'rev-parse', 'HEAD')
    const withoutAcceptance = await h.runtime.checkTicket(storyId)
    expect(withoutAcceptance.ok).toBe(false)
    expect(withoutAcceptance.output).toContain('Active run differs from the approved reference')
    expect(h.runtime.handbackTicket(storyId, { check: true }).resumed).toBe(true)
    await h.runtime.idle()

    const accept = join(studio, 'game-studio-grow/accept-replay.mjs')
    expect(execFileSync(process.execPath, [accept, '--commit', changed, '--note', 'Playtest approval raises speed from 220 to 230.', '--offline', '--playwright', playwright],
      { cwd: gameDirectory, encoding: 'utf8' })).toContain(`GAME_STUDIO_REPLAY_ACCEPTANCE_PREPARED commit=${changed}`)
    await work(story, 'speed', { files: {}, subject: 'Record the user-approved movement baseline' })
    await h.runtime.idle()
    const adoption = await h.runtime.checkTicket(storyId)
    expect(adoption.ok, adoption.output).toBe(true)
    expect(adoption.output).toContain(`reference=${changed} kind=accepted`)
    expect(await merge(storyId)).toMatch(/review|approv/iu)
    await tool('orchestrator_ticket_review', { ticket_id: storyId, approve: true, note: 'Fixture owner approves the replay change.' })
    const squash = await tool<{ targetCheck?: { ok: boolean; output: string } }>('orchestrator_ticket_merge',
      { ticket_id: storyId, strategy: 'squash' })
    expect(squash.targetCheck?.ok, squash.targetCheck?.output).toBe(true)
    expect(ticketOf(story, 'speed').merged).toBeDefined()
    expect(git(repo, 'rev-list', 'HEAD').split('\n')).not.toContain(changed)
    const reusable = execFileSync(process.execPath, [verify, '--base', git(repo, 'rev-parse', 'HEAD'), '--offline', '--playwright', playwright],
      { cwd: join(repo, 'game'), encoding: 'utf8' })
    expect(reusable).toContain(`reference=${changed} kind=accepted`)
  }, 85_000)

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
      + '`tests/cards.spec.ts` was already red on `main` at the branch point, where `masterPrompt` was '
      + '1,566 characters against its 1,400 limit because a redundant merge rule had been added. The duplicate sentence '
      + 'is gone and the size test guards it; the rehearsal neither introduced nor exposed this failure.')
    record.step('Import locations are versioned: a manifest read from a file must be '
      + '`docs/specs/<feature>/superagent.yml` in the ticket repository, and a spec named by any manifest (including one '
      + 'given as text) must be a repository-relative file under the feature\'s `docs/specs` directory or a URL. '
      + '`tests/handoff-import.spec.ts` covers a draft directory, a wrong file name, a manifest outside the repository '
      + 'and a spec that escapes the feature directory; the rehearsal above imports both committed manifests by path.')
    record.step('The chain\'s own gates are green after the two fixes.')
    record.step('Reproduce with `pnpm exec vitest run tests/handoff-rehearsal.spec.ts` from '
      + '`apps/web/native/dsh-superagent`; set `DSH_REHEARSAL_OUT` to write this record again.')

    const file = record.write()
    if (file) record.step(`Record written to \`${file}\`.`)
  }, 120_000)
})
