import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { load as parseYaml } from 'js-yaml'
import { afterEach, describe, expect, it } from 'vitest'
import { removeFixtureSafely } from './test-fixture-cleanup.ts'

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url))
const hookScript = fileURLToPath(new URL('./pre-push-typecheck.mjs', import.meta.url))
const repositoryManifest = JSON.parse(readFileSync(join(repositoryRoot, 'package.json'), 'utf8')) as {
  engines?: { node?: string }
  packageManager?: string
}

const fixtures: string[] = []

afterEach(() => {
  for (const container of fixtures.splice(0)) removeFixtureSafely(container)
})

interface CommandResult {
  status: number | null
  stderr: string
  stdout: string
}

interface FakePnpm {
  version?: string
  typecheck?: { status?: number; stdout?: string; stderr?: string }
}

interface Fixture {
  calls: string
  env: NodeJS.ProcessEnv
  linked: string
  main: string
}

interface FixtureOptions {
  dependencies?: 'complete' | 'incomplete' | 'missing'
  linkedWorktree?: boolean
  manifest?: Record<string, unknown>
  pnpm?: FakePnpm
}

interface LefthookConfig {
  'pre-push': { jobs: { name: string; run: string }[] }
}

function pinnedPnpmVersion(): string {
  const match = /^pnpm@(\d+\.\d+\.\d+)/.exec(repositoryManifest.packageManager ?? '')
  const version = match?.[1]
  if (version === undefined) throw new Error('package.json must pin a pnpm version for these tests')
  return version
}

function defaultManifest(): Record<string, unknown> {
  return {
    name: 'pre-push-fixture',
    engines: repositoryManifest.engines,
    packageManager: repositoryManifest.packageManager,
    scripts: { typecheck: 'node typecheck.mjs' },
  }
}

function writeManifest(root: string, manifest: Record<string, unknown>): void {
  writeFileSync(join(root, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`)
}

function git(env: NodeJS.ProcessEnv, cwd: string, args: string[]): string {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

function heredoc(delimiter: string, redirect: string, content: string): string[] {
  if (content === '') return []
  return [`cat ${redirect}<<'${delimiter}'`, content.replace(/\n+$/, ''), delimiter]
}

function installFakePnpm(bin: string, calls: string, options: FakePnpm): void {
  const typecheck = options.typecheck ?? {}
  const script = [
    '#!/bin/sh',
    `printf '%s\\n' "$*" >> '${calls}'`,
    'if [ "$1" = "--version" ]; then',
    `  printf '%s\\n' '${options.version ?? pinnedPnpmVersion()}'`,
    '  exit 0',
    'fi',
    ...heredoc('DSH_STDOUT', '', typecheck.stdout ?? ''),
    ...heredoc('DSH_STDERR', '>&2 ', typecheck.stderr ?? ''),
    `exit ${typecheck.status ?? 0}`,
    '',
  ].join('\n')
  writeFileSync(join(bin, 'pnpm'), script, { mode: 0o755 })
}

function installDependencies(root: string, state: 'complete' | 'incomplete'): void {
  const modules = join(root, 'node_modules')
  mkdirSync(modules, { recursive: true })
  if (state === 'incomplete') return
  for (const relative of ['.modules.yaml', join('typescript', 'package.json'), join('tsx', 'package.json')]) {
    mkdirSync(dirname(join(modules, relative)), { recursive: true })
    writeFileSync(join(modules, relative), '{}\n')
  }
}

function createFixture(options: FixtureOptions = {}): Fixture {
  const container = mkdtempSync(join(tmpdir(), 'dsh-pre-push-'))
  fixtures.push(container)
  const bin = join(container, 'bin')
  mkdirSync(bin)
  const calls = join(container, 'pnpm-calls.log')
  installFakePnpm(bin, calls, options.pnpm ?? {})
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: container,
    XDG_CONFIG_HOME: join(container, '.config'),
    GIT_CONFIG_GLOBAL: join(container, 'global.gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1',
    LANG: 'C',
    LC_ALL: 'C',
    PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`,
  }
  const main = join(container, 'main')
  mkdirSync(main)
  writeManifest(main, options.manifest ?? defaultManifest())
  git(env, container, ['init', '--quiet', main])
  git(env, main, ['add', 'package.json'])
  git(env, main, ['-c', 'user.name=pre-push-tests', '-c', 'user.email=pre-push@example.test', 'commit', '--quiet', '-m', 'fixture'])
  const linked = join(container, 'linked')
  git(env, main, ['worktree', 'add', '--quiet', '-b', 'linked', linked])
  if (options.dependencies === 'complete' || options.dependencies === 'incomplete') {
    installDependencies(main, options.dependencies)
  }
  return { calls, env, linked, main }
}

function runHook(fixture: Fixture, root: string): CommandResult {
  const result = spawnSync(process.execPath, [hookScript], { cwd: root, encoding: 'utf8', env: fixture.env })
  return { status: result.status, stderr: result.stderr, stdout: result.stdout }
}

function reportedHookDirectory(stderr: string): string {
  const line = stderr.split('\n').find(candidate => candidate.startsWith('  Hook directory: '))
  if (line === undefined) throw new Error(`no hook directory line in output:\n${stderr}`)
  return line.slice('  Hook directory: '.length)
}

describe('pre-push typecheck hook', () => {
  it('runs the dependency-aware entry point', () => {
    const config = parseYaml(readFileSync(join(repositoryRoot, 'lefthook.yml'), 'utf8')) as LefthookConfig
    const job = config['pre-push'].jobs.find(candidate => candidate.name === 'typecheck')
    expect(job?.run).toBe('node scripts/pre-push-typecheck.mjs')
  })

  it('reports missing dependencies in a linked worktree instead of a module-resolution trace', () => {
    const fixture = createFixture({ linkedWorktree: true })

    const result = runHook(fixture, fixture.linked)

    expect(result.status).toBe(2)
    expect(result.stderr).toContain('dependencies are not installed')
    expect(realpathSync(reportedHookDirectory(result.stderr))).toBe(realpathSync(fixture.linked))
    expect(result.stderr).toContain('linked Git worktree')
    expect(result.stderr).toContain('`pnpm install`')
    expect(result.stderr).toContain('not skipped')
  })

  it('reports missing dependencies in the implementation checkout', () => {
    const fixture = createFixture()

    const result = runHook(fixture, fixture.main)

    expect(result.status).toBe(2)
    expect(result.stderr).toContain('dependencies are not installed')
    expect(realpathSync(reportedHookDirectory(result.stderr))).toBe(realpathSync(fixture.main))
    expect(result.stderr).not.toContain('linked Git worktree')
    expect(result.stderr).toContain('`pnpm install`')
  })

  it('reports incomplete dependencies with the missing install outputs', () => {
    const fixture = createFixture({ dependencies: 'incomplete' })

    const result = runHook(fixture, fixture.main)

    expect(result.status).toBe(2)
    expect(result.stderr).toContain('dependencies are incomplete')
    expect(result.stderr).toContain('node_modules is incomplete')
    expect(result.stderr).toContain('.modules.yaml')
    expect(result.stderr).toContain('typescript')
    expect(result.stderr).toContain('tsx')
  })

  it('reports an unsupported Node.js version without running the typecheck', () => {
    const fixture = createFixture({
      dependencies: 'complete',
      manifest: { ...defaultManifest(), engines: { node: '>=99.0.0' } },
    })

    const result = runHook(fixture, fixture.main)

    expect(result.status).toBe(3)
    expect(result.stderr).toContain('environment is unsupported')
    expect(result.stderr).toContain('does not satisfy engines.node')
    expect(result.stderr).toContain('">=99.0.0"')
    expect(existsSync(fixture.calls)).toBe(false)
  })

  it('reports a checkout without a typecheck script', () => {
    const fixture = createFixture({
      dependencies: 'complete',
      manifest: {
        name: 'pre-push-fixture',
        engines: repositoryManifest.engines,
        packageManager: repositoryManifest.packageManager,
      },
    })

    const result = runHook(fixture, fixture.main)

    expect(result.status).toBe(3)
    expect(result.stderr).toContain('no typecheck script')
    expect(existsSync(fixture.calls)).toBe(false)
  })

  it.skipIf(process.platform === 'win32')('reports a pnpm version mismatch without running the typecheck', () => {
    const fixture = createFixture({ dependencies: 'complete', pnpm: { version: '0.0.1' } })

    const result = runHook(fixture, fixture.main)

    expect(result.status).toBe(3)
    expect(result.stderr).toContain('environment is unsupported')
    expect(result.stderr).toContain('pnpm 0.0.1 does not match packageManager')
    expect(result.stderr).toContain(`"pnpm@${pinnedPnpmVersion()}"`)
    expect(readFileSync(fixture.calls, 'utf8').trim()).toBe('--version')
  })

  it.skipIf(process.platform === 'win32')('keeps the typecheck output and summarizes the first TypeScript error', () => {
    const fixture = createFixture({
      dependencies: 'complete',
      pnpm: {
        typecheck: {
          status: 1,
          stdout: "src/example.ts(3,7): error TS2322: Type 'string' is not assignable to type 'number'.\n",
        },
      },
    })

    const result = runHook(fixture, fixture.main)

    expect(result.status).toBe(1)
    expect(result.stdout).toContain('error TS2322')
    expect(result.stderr).toContain('the typecheck failed')
    expect(result.stderr).toContain("First error: src/example.ts(3,7): error TS2322: Type 'string' is not assignable to type 'number'.")
  })

  it.skipIf(process.platform === 'win32')('classifies a module-resolution failure as a dependency problem', () => {
    const fixture = createFixture({
      dependencies: 'complete',
      pnpm: {
        typecheck: {
          status: 1,
          stderr: "Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'typescript' imported from /repo/scripts/build.ts\n",
        },
      },
    })

    const result = runHook(fixture, fixture.main)

    expect(result.status).toBe(2)
    expect(result.stderr).toContain('dependencies cannot be resolved')
    expect(result.stderr).toContain("Cannot find package 'typescript'")
    expect(result.stderr).toContain('`pnpm install`')
  })

  it.skipIf(process.platform === 'win32')('passes a successful typecheck through', () => {
    const fixture = createFixture({
      dependencies: 'complete',
      pnpm: { typecheck: { status: 0, stdout: 'typecheck passed\n' } },
    })

    const result = runHook(fixture, fixture.main)

    expect(result.status).toBe(0)
    expect(result.stdout).toContain('typecheck passed')
    expect(result.stderr).toBe('')
  })
})
