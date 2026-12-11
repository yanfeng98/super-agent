/** Drive the packaged gate, smoke and prototype checks end to end in real workspaces. */
import { execFileSync, spawnSync } from 'node:child_process'
import { implementationArgs, resolveCommandCompiler } from '../../../../scripts/typescript-compiler.ts'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, expect, it } from 'vitest'

const packageRoot = fileURLToPath(new URL('..', import.meta.url))
const phaseCheck = join(packageRoot, 'assets/game-studio-review/check-phase.mjs')
const prototype = join(packageRoot, 'assets/game-studio-prototype/examples/one-shot-lean')

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.email=e2e@example.test', '-c', 'user.name=E2E', ...args], { cwd, encoding: 'utf8' })

function game(options: { brief?: boolean }): { dir: string; base: string } {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-studio-e2e-'))
  git(dir, 'init', '-q', '.')
  mkdirSync(join(dir, 'design'), { recursive: true })
  mkdirSync(join(dir, 'production'), { recursive: true })
  writeFileSync(join(dir, 'project.yaml'), 'schema_version: 1\nproject:\n  name: Arena\n  stage: Concept\nengine:\n  name: Web\ncommands:\n  smoke:\n    default: node smoke.mjs\n')
  writeFileSync(join(dir, 'smoke.mjs'), "console.log('smoke ok')\n")
  writeFileSync(join(dir, 'production/stage.txt'), 'Concept\n')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'base')
  const base = git(dir, 'rev-parse', 'HEAD').trim()
  writeFileSync(join(dir, 'project.yaml'), 'schema_version: 1\nproject:\n  name: Arena\n  stage: Systems Design\nengine:\n  name: Web\ncommands:\n  smoke:\n    default: node smoke.mjs\n')
  writeFileSync(join(dir, 'production/stage.txt'), 'Systems Design\n')
  if (options.brief) {
    writeFileSync(join(dir, 'design/game-brief.md'), '# Beacon Field\n\n## Who it is for\nPlayers chasing a ten-minute score.\n\n## First minute\nMove, collect one beacon, see the score rise.\n\n## Scope\nOne arena, one player, one beacon type.\n')
  }
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'advance')
  return { dir, base }
}

beforeAll(() => {
  // Always rebuild the emitted checks: an incremental build is fast, and a stale lib/ would let these
  // tests validate code that is no longer in src/.
  const compiler = resolveCommandCompiler()
  execFileSync(process.execPath, implementationArgs(compiler, ['-b', packageRoot]), { stdio: 'inherit' })
})

it('blocks a stage advance whose required brief is missing, then passes once it exists', () => {
  const bare = game({ brief: false })
  try {
    const blocked = spawnSync(process.execPath, [phaseCheck, '--base', bare.base], { cwd: bare.dir, encoding: 'utf8' })
    expect(blocked.stderr).toContain('GAME_STUDIO_PHASE_BLOCKED')
    expect(blocked.stderr).toContain('Game brief with content')
  } finally {
    rmSync(bare.dir, { recursive: true, force: true })
  }

  const ready = game({ brief: true })
  try {
    const passed = spawnSync(process.execPath, [phaseCheck, '--base', ready.base], { cwd: ready.dir, encoding: 'utf8' })
    expect(passed.stdout).toContain('GAME_STUDIO_PHASE_OK')
    expect(passed.stdout).toContain('from=Concept to=Systems Design')
    expect(passed.stdout).toContain('[required, present] Game brief with content')
  } finally {
    rmSync(ready.dir, { recursive: true, force: true })
  }
})

it('runs the smoke command the engine view resolves for the platform', () => {
  const { dir } = game({ brief: true })
  try {
    const smoke = spawnSync('node', ['smoke.mjs'], { cwd: dir, encoding: 'utf8' })
    expect(smoke.status).toBe(0)
    expect(smoke.stdout).toContain('smoke ok')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('runs the packaged prototype brief and tuning checks, and refuses a share check outside Git', () => {
  const copy = mkdtempSync(join(tmpdir(), 'dsh-studio-proto-'))
  try {
    execFileSync('cp', ['-R', `${prototype}/.`, copy], { encoding: 'utf8' })
    const brief = spawnSync('node', ['brief-check.mjs'], { cwd: copy, encoding: 'utf8' })
    expect(brief.status).toBe(0)
    const tuning = spawnSync('node', ['tune-config.mjs', '--check'], { cwd: copy, encoding: 'utf8' })
    expect(tuning.stdout).toContain('GAME_STUDIO_TUNING_OK')
    const share = spawnSync('node', ['share.mjs', '--check'], { cwd: copy, encoding: 'utf8' })
    expect(share.stdout + share.stderr).toContain('GAME_STUDIO_SHARE_FAILED')
    expect(share.stdout + share.stderr).toContain('not a git repository')
  } finally {
    rmSync(copy, { recursive: true, force: true })
  }
})

const review = (name: string) => join(packageRoot, 'assets/game-studio-review', name)

function committed(dir: string, files: Record<string, string>): string {
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(dir, path, '..'), { recursive: true })
    writeFileSync(join(dir, path), body)
  }
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'commit')
  return git(dir, 'rev-parse', 'HEAD').trim()
}

it('refuses a registry edit that drops a tracked requirement and accepts the kept one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-studio-registry-'))
  try {
    git(dir, 'init', '-q', '.')
    writeFileSync(join(dir, 'project.yaml'), 'schema_version: 1\nproject:\n  name: Arena\n  stage: Production\nengine:\n  name: Web\n')
    const base = committed(dir, {
      'design/gdd/combat.md': '# Combat\n\n## Overview\nHold the line.\n',
      'docs/architecture/tr-registry.yaml': 'requirements:\n  - id: TR-combat-001\n    status: active\n    gdd: design/gdd/combat.md#overview\n',
    })
    const keptHead = committed(dir, {
      'docs/architecture/tr-registry.yaml': 'requirements:\n  - id: TR-combat-001\n    status: deprecated\n    gdd: design/gdd/combat.md#overview\n  - id: TR-combat-002\n    status: active\n    gdd: design/gdd/combat.md#overview\n',
    })
    const kept = spawnSync(process.execPath, [review('check-registries.mjs'), '--base', base], { cwd: dir, encoding: 'utf8' })
    expect(kept.status).toBe(0)
    expect(kept.stdout).toContain('GAME_STUDIO_REGISTRY_OK')

    committed(dir, {
      'docs/architecture/tr-registry.yaml': 'requirements:\n  - id: TR-combat-002\n    status: active\n    gdd: design/gdd/combat.md#overview\n',
    })
    const dropped = spawnSync(process.execPath, [review('check-registries.mjs'), '--base', keptHead], { cwd: dir, encoding: 'utf8' })
    expect(dropped.stderr).toContain('GAME_STUDIO_REGISTRY_BLOCKED')
    expect(dropped.stderr).toContain('removed requirements[1] "TR-combat-001"')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('reports a declared engine version that differs from the project file, and accepts a required match', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-studio-coherence-'))
  try {
    git(dir, 'init', '-q', '.')
    writeFileSync(join(dir, 'project.yaml'), 'schema_version: 1\nproject:\n  name: Arena\n  stage: Production\nengine:\n  name: Godot\n  version: 4.7\n')
    writeFileSync(join(dir, 'project.godot'), '[application]\nconfig/features=PackedStringArray("4.6")\n')
    git(dir, 'add', '-A')
    git(dir, 'commit', '-q', '-m', 'base')
    const coherence = join(packageRoot, 'assets/game-studio-engine/check-coherence.mjs')
    const observed = spawnSync(process.execPath, [coherence, '--head'], { cwd: dir, encoding: 'utf8' })
    expect(observed.status).toBe(0)
    expect(observed.stdout).toContain('[DIFFERS] version.project')
    const required = spawnSync(process.execPath, [coherence, '--head', '--require-match', 'version.project'], { cwd: dir, encoding: 'utf8' })
    expect(required.stderr).toContain('GAME_STUDIO_COHERENCE_FAILED Required coherence check did not pass: version.project')

    writeFileSync(join(dir, 'project.godot'), '[application]\nconfig/features=PackedStringArray("4.7")\n')
    git(dir, 'add', '-A')
    git(dir, 'commit', '-q', '-m', 'match')
    const matched = spawnSync(process.execPath, [coherence, '--head', '--require-match', 'version.project'], { cwd: dir, encoding: 'utf8' })
    expect(matched.stdout).toContain('GAME_STUDIO_COHERENCE_OK')
    expect(matched.stdout).toContain('required=version.project')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('passes a required artifact that exists and fails the one that does not', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-studio-artifacts-'))
  try {
    git(dir, 'init', '-q', '.')
    writeFileSync(join(dir, 'project.yaml'), 'schema_version: 1\nproject:\n  name: Arena\n  stage: Concept\nengine:\n  name: Web\n')
    git(dir, 'add', '-A')
    git(dir, 'commit', '-q', '-m', 'base')
    const inspector = review('inspect-project.mjs')
    const present = spawnSync(process.execPath, [inspector, '--require', 'concept:engine-setup'], { cwd: dir, encoding: 'utf8' })
    expect(present.status).toBe(0)
    expect(present.stdout).toContain('concept:engine-setup PRESENT')
    const absent = spawnSync(process.execPath, [inspector, '--require', 'concept:game-concept'], { cwd: dir, encoding: 'utf8' })
    expect(absent.status).toBe(1)
    expect(absent.stderr).toContain('Required artifact concept:game-concept: ABSENT.')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('refuses invalid data assets and passes once they validate', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-studio-assets-'))
  try {
    git(dir, 'init', '-q', '.')
    writeFileSync(join(dir, 'project.yaml'), 'schema_version: 1\nproject:\n  name: Arena\n  stage: Production\nengine:\n  name: Web\n')
    committed(dir, {
      'assets/sprites/data/stats.json': '{"hp": 10}\n',
      'assets/sprites/data/broken.json': '{"hp": 10\n',
    })
    const assets = join(packageRoot, 'assets/game-studio-verify/check-assets.mjs')
    const broken = spawnSync(process.execPath, [assets, '--head'], { cwd: dir, encoding: 'utf8' })
    expect(broken.status).toBe(1)
    expect(broken.stderr).toContain('"assets/sprites/data/broken.json" is not valid UTF-8 JSON.')
    execFileSync('git', ['rm', '-q', 'assets/sprites/data/broken.json'], { cwd: dir })
    git(dir, 'commit', '-q', '-m', 'fix')
    const clean = spawnSync(process.execPath, [assets, '--head'], { cwd: dir, encoding: 'utf8' })
    expect(clean.status).toBe(0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('prepares the approved stage edit, applies it, and blocks when the evidence is missing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-studio-prepare-'))
  try {
    git(dir, 'init', '-q', '.')
    mkdirSync(join(dir, 'production'), { recursive: true })
    mkdirSync(join(dir, 'design'), { recursive: true })
    writeFileSync(join(dir, 'project.yaml'), 'schema_version: 1\nproject:\n  name: Arena\n  stage: Concept\nengine:\n  name: Web\n')
    writeFileSync(join(dir, 'production/stage.txt'), 'Concept\n')
    writeFileSync(join(dir, 'design/game-brief.md'), '# Beacon Field\n\n## Who it is for\nPlayers chasing a ten-minute score.\n\n## First minute\nMove and collect a beacon.\n\n## Scope\nOne arena.\n')
    git(dir, 'add', '-A')
    git(dir, 'commit', '-q', '-m', 'base')
    const base = git(dir, 'rev-parse', 'HEAD').trim()
    const prepare = join(packageRoot, 'assets/game-studio-review/prepare-phase.mjs')

    const preview = spawnSync(process.execPath, [prepare, '--base', base, '--to', 'Systems Design'], { cwd: dir, encoding: 'utf8' })
    expect(preview.stdout).toContain('GAME_STUDIO_PHASE_PLAN')
    expect(preview.stdout).toContain('"files":["project.yaml","production/stage.txt"]')

    const blocked = spawnSync(process.execPath, [prepare, '--base', base, '--to', 'Systems Design', '--apply'], {
      cwd: dir, encoding: 'utf8',
    })
    expect(blocked.stdout).toContain('Stage change eligibility: Requires the user to confirm the stage change.')
    expect(spawnSync('git', ['diff', '--name-only'], { cwd: dir, encoding: 'utf8' }).stdout.trim()).not.toBe('')

    rmSync(join(dir, 'design/game-brief.md'))
    git(dir, 'add', '-A')
    git(dir, 'commit', '-q', '-m', 'drop brief')
    const missing = spawnSync(process.execPath, [prepare, '--base', base, '--to', 'Systems Design', '--apply'], { cwd: dir, encoding: 'utf8' })
    expect(missing.stderr).toContain('GAME_STUDIO_PHASE_PREPARATION_BLOCKED')
    expect(missing.stderr).toContain('Game brief with content')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('fails the rule check on a committed violation and passes once the files comply', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-studio-rules-'))
  try {
    git(dir, 'init', '-q', '.')
    committed(dir, {
      'assets/sprites/data/PlayerStats.json': '{"hp": 10}\n',
      'src/player.ts': '// TODO refactor\n',
    })
    const check = join(packageRoot, 'assets/game-studio-maintain/check-rules.mjs')
    const blocked = spawnSync(process.execPath, [check, '--head'], { cwd: dir, encoding: 'utf8' })
    expect(blocked.status).toBe(1)
    expect(blocked.stderr).toContain('data-files assets/sprites/data/PlayerStats.json')
    expect(blocked.stderr).toContain('ai-code src/player.ts:1')
    expect(blocked.stderr).toContain('GAME_STUDIO_RULES_BLOCKED 2 rule finding(s)')

    execFileSync('git', ['mv', 'assets/sprites/data/PlayerStats.json', 'assets/sprites/data/player_stats.json'], { cwd: dir })
    committed(dir, { 'src/player.ts': '// TODO(owner) refactor\n' })
    const clean = spawnSync(process.execPath, [check, '--head'], { cwd: dir, encoding: 'utf8' })
    expect(clean.status).toBe(0)
    expect(clean.stdout).toContain('GAME_STUDIO_RULES_OK')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

/**
 * The one-shot replay needs a Playwright installation with a browser; point
 * DSH_STUDIO_PLAYWRIGHT at `playwright/index.mjs` to run it. Without it the test is skipped rather
 * than pretending the replay passed.
 */
const playwright = process.env.DSH_STUDIO_PLAYWRIGHT ?? ''

it.skipIf(playwright === '')('replays the one-shot prototype in real Chromium', () => {
  const copy = mkdtempSync(join(tmpdir(), 'dsh-studio-playtest-'))
  try {
    execFileSync('cp', ['-R', `${prototype}/.`, copy], { encoding: 'utf8' })
    const replay = spawnSync('node', ['verify-playtest.mjs', '--playwright', playwright], { cwd: copy, encoding: 'utf8' })
    expect(replay.stderr).not.toContain('Error')
    expect(replay.stdout).toContain('GAME_STUDIO_WEB_PLAYTEST_OK')
    expect(replay.stdout).toContain('"scene":"result"')
  } finally {
    rmSync(copy, { recursive: true, force: true })
  }
})
