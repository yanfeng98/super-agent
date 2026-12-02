import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { load as parseYaml } from 'js-yaml'
import { afterEach, describe, expect, it } from 'vitest'
import { removeFixtureSafely } from './test-fixture-cleanup.ts'

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url))
const entryPoint = fileURLToPath(new URL('./pre-commit-check.mjs', import.meta.url))
const DEPENDENCY_CHECKS = [
  'scripts/verify-translation-pairing.ts',
  'scripts/verify-archived-agent-notes.ts',
  'scripts/run-oxlint.ts',
  'packages/llm/llm-pi-ai/scripts/gen-provider-data.ts',
]

interface LefthookConfig {
  'pre-commit': { jobs: { name: string; run: string }[] }
  'pre-merge-commit': { jobs: { name: string; run: string }[] }
}

interface CommandResult {
  status: number | null
  stderr: string
  stdout: string
}

interface Fixture {
  marker: string
  root: string
}

const fixtures: string[] = []

afterEach(() => {
  for (const container of fixtures.splice(0)) removeFixtureSafely(container)
})

/**
 * Install a fake tsx CLI that records the arguments it receives, so the entry point's forwarding and
 * exit-status handling can be observed without a real dependency install.
 * @param root - fixture checkout root.
 * @param marker - file the fake CLI writes its arguments to.
 * @param status - exit status the fake CLI reports.
 */
function installFakeTsx(root: string, marker: string, status: number): void {
  const cli = join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs')
  mkdirSync(dirname(cli), { recursive: true })
  writeFileSync(cli, 'import { writeFileSync } from \'node:fs\'\n'
    + `writeFileSync(${JSON.stringify(marker)}, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }))\n`
    + `process.exit(${String(status)})\n`)
}

/**
 * Create a checkout holding the entry point at `scripts/pre-commit-check.mjs`, plus the dependency
 * state a test asks for.
 * @param dependencies - whether the fixture has no `node_modules`, a complete install, or one missing
 *   the `tsx` package.
 * @param checkStatus - exit status the fake `tsx` CLI reports.
 * @returns the checkout root and the fake CLI's argument-recording path.
 */
function createFixture(dependencies: 'missing' | 'complete' | 'incomplete', checkStatus = 0): Fixture {
  const container = mkdtempSync(join(tmpdir(), 'dsh-pre-commit-'))
  fixtures.push(container)
  const root = join(container, 'worktree')
  mkdirSync(join(root, 'scripts'), { recursive: true })
  copyFileSync(entryPoint, join(root, 'scripts', 'pre-commit-check.mjs'))
  const marker = join(container, 'check-calls.json')
  if (dependencies === 'complete') installFakeTsx(root, marker, checkStatus)
  if (dependencies === 'incomplete') mkdirSync(join(root, 'node_modules'), { recursive: true })
  return { marker, root }
}

function runEntryPoint(fixture: Fixture, args: string[]): CommandResult {
  const result = spawnSync(process.execPath, [join(fixture.root, 'scripts', 'pre-commit-check.mjs'), ...args], {
    cwd: fixture.root,
    encoding: 'utf8',
  })
  return { status: result.status, stderr: result.stderr, stdout: result.stdout }
}

describe('pre-commit check entry point', () => {
  it('lets the commit continue with an actionable report when the checkout has no dependencies', () => {
    const fixture = createFixture('missing')

    const result = runEntryPoint(fixture, ['translation pairing (staged records)', 'scripts/verify-translation-pairing.ts', '--cached',
      'docs/example.i18n.yaml'])

    expect(result.status).toBe(0)
    expect(result.stderr).toContain('[hook] Skipping "translation pairing (staged records)"')
    expect(result.stderr).toContain('has no node_modules')
    expect(result.stderr).toContain(fixture.root)
    expect(result.stderr).toContain('`pnpm install`')
    expect(result.stderr).toContain('the commit continues without it')
    expect(existsSync(fixture.marker)).toBe(false)
  })

  it('runs the check through the installed tsx and forwards every argument', () => {
    const fixture = createFixture('complete')

    const result = runEntryPoint(fixture, ['lint (staged)', 'scripts/run-oxlint.ts', '--config', '.oxlintrc.staged.json', 'src/example.ts'])

    expect(result.status).toBe(0)
    expect(result.stderr).toBe('')
    expect(JSON.parse(readFileSync(fixture.marker, 'utf8'))).toEqual({
      args: ['scripts/run-oxlint.ts', '--config', '.oxlintrc.staged.json', 'src/example.ts'],
      cwd: fixture.root,
    })
  })

  it('propagates the check exit status so a real failure still blocks the commit', () => {
    const fixture = createFixture('complete', 1)

    const result = runEntryPoint(fixture, ['lint (staged)', 'scripts/run-oxlint.ts'])

    expect(result.status).toBe(1)
  })

  it('fails an incomplete install instead of reporting the dependencies as absent', () => {
    const fixture = createFixture('incomplete')

    const result = runEntryPoint(fixture, ['translation pairing (staged records)', 'scripts/verify-translation-pairing.ts'])

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('[hook] Cannot run "translation pairing (staged records)"')
    expect(result.stderr).toContain('tsx is missing')
    expect(result.stderr).toContain('incomplete')
    expect(result.stderr).toContain('`pnpm install`')
  })

  it('refuses an invocation without a check name and script', () => {
    const fixture = createFixture('missing')

    const result = runEntryPoint(fixture, [])

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('usage: node scripts/pre-commit-check.mjs <check name> <script> [args...]')
  })

  it('routes every dependency-requiring hook job through the entry point', () => {
    const config = parseYaml(readFileSync(join(repositoryRoot, 'lefthook.yml'), 'utf8')) as LefthookConfig
    for (const hook of ['pre-commit', 'pre-merge-commit'] as const) {
      const routed = config[hook].jobs.filter(job => DEPENDENCY_CHECKS.some(script => job.run.includes(script)))
      expect(routed.length).toBeGreaterThan(0)
      for (const job of routed) {
        expect(job.run).toMatch(/^node scripts\/pre-commit-check\.mjs "[^"]+" \S+/)
      }
      // No hook job may reach for a dependency binary from a checkout that may not have one.
      for (const job of config[hook].jobs) expect(job.run).not.toContain('node_modules')
    }
  })
})
