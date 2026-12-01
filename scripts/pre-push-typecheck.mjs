#!/usr/bin/env node
/**
 * Run the pre-push typecheck with a readable failure when the checkout cannot run it.
 *
 * lefthook runs this entry point from the root of the checkout being pushed. A linked Git worktree
 * has no `node_modules` of its own, so `pnpm run typecheck` would otherwise end in a
 * module-resolution trace that Git reports only as "failed to push some refs". This entry point
 * checks dependencies and tool versions before the check, keeps the complete typecheck output, and
 * adds the first TypeScript diagnostic to a real failure.
 *
 * The script uses only Node.js built-ins so it can run before `pnpm install`.
 *
 * Exit codes: 0 the typecheck passed; 1 the typecheck reported TypeScript errors; 2 dependencies are
 * missing, incomplete, or unresolvable; 3 the environment cannot run the check (Node.js or pnpm
 * version, missing `package.json` or pnpm).
 */

import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { satisfiesVersion } from './semver-range.mjs'

const EXIT_TYPECHECK_FAILED = 1
const EXIT_DEPENDENCIES = 2
const EXIT_ENVIRONMENT = 3

// Written by a complete `pnpm install`; the package markers cover an interrupted install that
// created `node_modules` but not the binaries `scripts/build.ts` imports.
const REQUIRED_DEPENDENCY_PATHS = [
  '.modules.yaml',
  join('typescript', 'package.json'),
  join('tsx', 'package.json'),
]

const ANSI_ESCAPE = /\u001B\[[0-9;]*m/g
const TYPESCRIPT_DIAGNOSTIC = /\berror TS\d+\b/
const DEPENDENCY_RESOLUTION_FAILURE = /ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND|Cannot find package .* imported from|did you mean to install/
const MAX_CAPTURED_OUTPUT = 1024 * 1024
const MAX_SUMMARY_LENGTH = 400

/**
 * Describe the checkout that contains a directory, falling back to the directory itself outside Git.
 * @param {string} directory - Directory the hook runs in.
 * @returns {{ root: string, worktree: boolean }} Checkout root and whether it is a linked worktree.
 */
function inspectCheckout(directory) {
  const result = spawnSync(
    'git',
    ['rev-parse', '--show-toplevel', '--absolute-git-dir', '--git-common-dir'],
    { cwd: directory, encoding: 'utf8' },
  )
  const lines = result.status === 0 ? result.stdout.trimEnd().split('\n') : []
  if (lines.length < 3) return { root: directory, worktree: false }
  const [root, gitDirectory, commonOutput] = lines
  return { root, worktree: resolve(gitDirectory) !== resolve(directory, commonOutput) }
}

/**
 * Inspect the installed dependencies of a checkout.
 * @param {string} root - Checkout root.
 * @returns {{ state: 'complete' } | { state: 'missing' } | { state: 'incomplete', absent: string[] }}
 *   Installation state and the dependency paths an incomplete install is missing.
 */
function inspectDependencies(root) {
  const modules = join(root, 'node_modules')
  let modulesStat
  try {
    modulesStat = statSync(modules)
  } catch {
    return { state: 'missing' }
  }
  if (!modulesStat.isDirectory()) return { state: 'missing' }
  const absent = REQUIRED_DEPENDENCY_PATHS.filter(relative => {
    try {
      return !statSync(join(modules, relative)).isFile()
    } catch {
      return true
    }
  })
  return absent.length === 0 ? { state: 'complete' } : { state: 'incomplete', absent }
}

/**
 * Read the pnpm version pinned by `packageManager`.
 * @param {unknown} manifest - Parsed `package.json`.
 * @returns {{ kind: 'absent' } | { kind: 'unsupported', declared: string } | { kind: 'pinned', version: string }}
 *   Expected pnpm version, or why the declaration cannot be checked.
 */
function expectedPnpmVersion(manifest) {
  const declared = typeof manifest === 'object' && manifest !== null ? manifest.packageManager : undefined
  if (typeof declared !== 'string') return { kind: 'absent' }
  const match = /^pnpm@(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)(?:\+[0-9A-Za-z.-]+)?$/.exec(declared.trim())
  return match === null ? { kind: 'unsupported', declared } : { kind: 'pinned', version: match[1] }
}

/**
 * Locate pnpm's JavaScript entry so the hook can invoke it without a shell.
 * @param {string} root - Checkout root.
 * @returns {{ command: string, prefix: string[] } | { error: string }} Executable and leading
 *   arguments, or why pnpm cannot be located.
 */
function locatePnpm(root) {
  const local = join(root, 'node_modules', 'pnpm', 'bin', 'pnpm.cjs')
  if (existsSync(local)) return { command: process.execPath, prefix: [local] }
  // Windows resolves a bare `pnpm` to a batch shim that spawnSync cannot start.
  if (process.platform === 'win32') {
    return { error: 'cannot locate pnpm\'s JavaScript entry under node_modules; run `pnpm install` in this checkout' }
  }
  return { command: 'pnpm', prefix: [] }
}

/**
 * Read the version of the pnpm that will run the typecheck.
 * @param {string} root - Checkout root used as the working directory.
 * @param {{ command: string, prefix: string[] }} pnpm - Located pnpm invocation.
 * @returns {{ version: string } | { error: string }} Installed pnpm version, or why it is unavailable.
 */
function readPnpmVersion(root, pnpm) {
  const result = spawnSync(pnpm.command, [...pnpm.prefix, '--version'], {
    cwd: root,
    encoding: 'utf8',
  })
  if (result.error !== undefined) return { error: errorMessage(result.error) }
  const version = result.stdout.trim().split(/\r?\n/)[0]
  if (result.status !== 0 || version === '') {
    const detail = result.stderr.trim()
    return { error: `\`pnpm --version\` exited with ${String(result.status)}${detail === '' ? '' : `: ${detail}`}` }
  }
  return { version }
}

/**
 * Run `pnpm run typecheck`, echoing its output while capturing it for classification.
 * @param {string} root - Checkout root used as the working directory.
 * @param {{ command: string, prefix: string[] }} pnpm - Located pnpm invocation.
 * @returns {Promise<{ status: number | null, signal: string | null, output: string } | { error: Error }>}
 *   Exit status, termination signal, and captured output, or the spawn error.
 */
function runTypecheck(root, pnpm) {
  return new Promise(resolveResult => {
    const child = spawn(pnpm.command, [...pnpm.prefix, 'run', 'typecheck'], {
      cwd: root,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    const capture = chunk => {
      if (output.length >= MAX_CAPTURED_OUTPUT) return
      output += chunk.toString('utf8').slice(0, MAX_CAPTURED_OUTPUT - output.length)
    }
    child.stdout.on('data', chunk => {
      process.stdout.write(chunk)
      capture(chunk)
    })
    child.stderr.on('data', chunk => {
      process.stderr.write(chunk)
      capture(chunk)
    })
    child.on('error', error => resolveResult({ error }))
    child.on('close', (status, signal) => resolveResult({ status, signal, output }))
  })
}

/**
 * Report one failure and select the process exit code.
 * @param {number} code - Exit code for this failure class.
 * @param {string} heading - Sentence after the `pre-push:` prefix.
 * @param {string[]} lines - Indented detail lines.
 */
function report(code, heading, lines) {
  const detail = lines.map(line => `  ${line}\n`).join('')
  process.stderr.write(`\npre-push: ${heading}\n\n${detail}\n`)
  process.exitCode = code
}

/**
 * Describe where the hook runs.
 * @param {{ root: string, worktree: boolean }} checkout - Inspected checkout.
 * @param {string} hookDirectory - Directory the hook runs in.
 * @returns {string[]} Report lines naming the hook directory.
 */
function checkoutLines(checkout, hookDirectory) {
  const lines = [`Hook directory: ${hookDirectory}`]
  if (checkout.root !== hookDirectory) lines.push(`Checkout root: ${checkout.root}`)
  return lines
}

/**
 * Report missing or incomplete dependencies.
 * @param {{ root: string, worktree: boolean }} checkout - Inspected checkout.
 * @param {string} hookDirectory - Directory the hook runs in.
 * @param {string[] | undefined} absent - Missing paths of an incomplete install.
 */
function reportDependencies(checkout, hookDirectory, absent) {
  const heading = absent === undefined
    ? 'the typecheck cannot run because dependencies are not installed.'
    : 'the typecheck cannot run because dependencies are incomplete.'
  const cause = absent === undefined
    ? 'Cause: node_modules is missing in this checkout, so the typecheck cannot run.'
    : `Cause: node_modules is incomplete in this checkout; it is missing ${absent.join(', ')}.`
  const lines = [
    ...checkoutLines(checkout, hookDirectory),
    cause,
    ...(checkout.worktree ? ['This is a linked Git worktree; it has no dependencies of its own.'] : []),
    'Fix: run `pnpm install` in this checkout, or push from the implementation checkout where dependencies are installed.',
    'The check is required; it is not skipped when dependencies are missing.',
  ]
  report(EXIT_DEPENDENCIES, heading, lines)
}

/**
 * Report an unsupported environment.
 * @param {{ root: string, worktree: boolean }} checkout - Inspected checkout.
 * @param {string} hookDirectory - Directory the hook runs in.
 * @param {string} cause - Concrete environment problem.
 * @param {string} fix - Action that makes the check runnable.
 */
function reportEnvironment(checkout, hookDirectory, cause, fix) {
  report(EXIT_ENVIRONMENT, 'the typecheck cannot run because the environment is unsupported.', [
    ...checkoutLines(checkout, hookDirectory),
    `Cause: ${cause}`,
    `Fix: ${fix}`,
  ])
}

/**
 * Report a typecheck that stopped on unresolvable dependencies.
 * @param {{ root: string, worktree: boolean }} checkout - Inspected checkout.
 * @param {string} hookDirectory - Directory the hook runs in.
 * @param {string} detail - First dependency-resolution line from the output.
 */
function reportDependencyResolution(checkout, hookDirectory, detail) {
  report(EXIT_DEPENDENCIES, 'the typecheck stopped because dependencies cannot be resolved.', [
    ...checkoutLines(checkout, hookDirectory),
    `Cause: the check could not resolve installed dependencies: ${detail}`,
    'This usually means node_modules is incomplete or out of date.',
    'Fix: run `pnpm install` in this checkout, or push from the implementation checkout where dependencies are installed.',
  ])
}

/**
 * Report a typecheck that ran and failed.
 * @param {{ root: string, worktree: boolean }} checkout - Inspected checkout.
 * @param {string} hookDirectory - Directory the hook runs in.
 * @param {string | undefined} summary - First diagnostic from the output.
 */
function reportTypecheckFailure(checkout, hookDirectory, summary) {
  report(EXIT_TYPECHECK_FAILED, 'the typecheck failed.', [
    ...checkoutLines(checkout, hookDirectory),
    summary === undefined
      ? 'First error: the output above names no TypeScript diagnostic.'
      : `First error: ${summary}`,
    'The complete typecheck output is above; fix the error and push again.',
  ])
}

/**
 * Strip ANSI escapes and clip a diagnostic line for the summary.
 * @param {string} line - Raw output line.
 * @returns {string} Clipped diagnostic.
 */
function summarize(line) {
  const stripped = line.replaceAll(ANSI_ESCAPE, '').trim()
  return stripped.length <= MAX_SUMMARY_LENGTH ? stripped : `${stripped.slice(0, MAX_SUMMARY_LENGTH)}…`
}

/**
 * Find the first TypeScript diagnostic in captured output, falling back to the first error line.
 * @param {string} output - Captured typecheck output.
 * @returns {string | undefined} Summary line, or undefined when the output names no diagnostic.
 */
function firstDiagnostic(output) {
  const lines = output.replaceAll(ANSI_ESCAPE, '').split(/\r?\n/)
  const typescript = lines.find(line => TYPESCRIPT_DIAGNOSTIC.test(line))
  if (typescript !== undefined) return summarize(typescript)
  const error = lines.find(line => /(?:^|\s)(?:error|Error)\b/.test(line))
  return error === undefined ? undefined : summarize(error)
}

/**
 * Find the first output line that matches a dependency-resolution failure.
 * @param {string} output - Captured typecheck output.
 * @returns {string | undefined} Summary line, or undefined when dependencies resolved.
 */
function firstDependencyFailure(output) {
  const line = output.replaceAll(ANSI_ESCAPE, '').split(/\r?\n/).find(candidate => DEPENDENCY_RESOLUTION_FAILURE.test(candidate))
  return line === undefined ? undefined : summarize(line)
}

/**
 * Describe an error value for a report line.
 * @param {unknown} error - Thrown or spawned error.
 * @returns {string} Error message.
 */
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

/** Run the dependency, environment, and typecheck checks in order. */
async function main() {
  const hookDirectory = process.cwd()
  const checkout = inspectCheckout(hookDirectory)
  const manifestPath = join(checkout.root, 'package.json')
  let manifest
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  } catch (error) {
    reportEnvironment(
      checkout,
      hookDirectory,
      `cannot read ${manifestPath}: ${errorMessage(error)}`,
      'run the hook from the repository root, then push again.',
    )
    return
  }

  const dependencies = inspectDependencies(checkout.root)
  if (dependencies.state === 'missing') {
    reportDependencies(checkout, hookDirectory, undefined)
    return
  }
  if (dependencies.state === 'incomplete') {
    reportDependencies(checkout, hookDirectory, dependencies.absent)
    return
  }

  const fields = typeof manifest === 'object' && manifest !== null ? manifest : {}
  const engines = typeof fields.engines === 'object' && fields.engines !== null ? fields.engines : {}
  const scripts = typeof fields.scripts === 'object' && fields.scripts !== null ? fields.scripts : {}
  const nodeRange = engines.node
  if (typeof nodeRange === 'string') {
    const supported = satisfiesVersion(process.versions.node, nodeRange)
    if (supported === undefined) {
      reportEnvironment(
        checkout,
        hookDirectory,
        `cannot evaluate engines.node ${JSON.stringify(nodeRange)} in package.json.`,
        'use a checkout whose engines.node is a semver range, then push again.',
      )
      return
    }
    if (!supported) {
      reportEnvironment(
        checkout,
        hookDirectory,
        `Node.js v${process.versions.node} does not satisfy engines.node ${JSON.stringify(nodeRange)} in package.json.`,
        'switch to a supported Node.js version, then push again.',
      )
      return
    }
  }

  const pnpm = expectedPnpmVersion(fields)
  if (pnpm.kind === 'unsupported') {
    reportEnvironment(
      checkout,
      hookDirectory,
      `package.json packageManager ${JSON.stringify(pnpm.declared)} does not pin pnpm.`,
      'declare the pnpm version in packageManager, then push again.',
    )
    return
  }
  if (typeof scripts.typecheck !== 'string') {
    reportEnvironment(
      checkout,
      hookDirectory,
      'package.json has no typecheck script.',
      'add the typecheck script, or push from a checkout that defines it.',
    )
    return
  }

  const invocation = locatePnpm(checkout.root)
  if ('error' in invocation) {
    reportEnvironment(
      checkout,
      hookDirectory,
      invocation.error,
      'run `pnpm install` in this checkout, then push again.',
    )
    return
  }
  if (pnpm.kind === 'pinned') {
    const installed = readPnpmVersion(checkout.root, invocation)
    if (installed.error !== undefined) {
      reportEnvironment(
        checkout,
        hookDirectory,
        `pnpm is not available: ${installed.error}`,
        'enable the pinned pnpm version (for example `corepack enable`), then push again.',
      )
      return
    }
    if (installed.version !== pnpm.version) {
      reportEnvironment(
        checkout,
        hookDirectory,
        `pnpm ${installed.version} does not match packageManager ${JSON.stringify(`pnpm@${pnpm.version}`)} in package.json.`,
        `install pnpm ${pnpm.version} (for example \`corepack install\`), then push again.`,
      )
      return
    }
  }

  const result = await runTypecheck(checkout.root, invocation)
  if ('error' in result) {
    reportEnvironment(
      checkout,
      hookDirectory,
      `cannot start \`pnpm run typecheck\`: ${errorMessage(result.error)}`,
      'install pnpm and its dependencies in this checkout, then push again.',
    )
    return
  }
  if (result.signal !== null) {
    reportEnvironment(
      checkout,
      hookDirectory,
      `the typecheck was terminated by signal ${result.signal}.`,
      'retry the push; if it repeats, check available memory and the Node.js installation.',
    )
    return
  }
  if (result.status === 0) return

  const dependencyFailure = firstDependencyFailure(result.output)
  if (dependencyFailure !== undefined) {
    reportDependencyResolution(checkout, hookDirectory, dependencyFailure)
    return
  }
  reportTypecheckFailure(checkout, hookDirectory, firstDiagnostic(result.output))
}

try {
  await main()
} catch (error) {
  process.stderr.write(`pre-push: unexpected failure: ${errorMessage(error)}\n`)
  process.exitCode = EXIT_ENVIRONMENT
}
