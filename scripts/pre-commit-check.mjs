#!/usr/bin/env node
/**
 * Run one pre-commit check that needs the checkout's installed dependencies.
 *
 * lefthook runs the check from the root of the checkout being committed to. A linked Git
 * worktree has no `node_modules` of its own, so the command that used to run `tsx` there ended
 * with `node_modules/.bin/tsx: not found` (exit 127) and blocked the commit, including the host's
 * own commits of design artifacts in a worktree no session can install dependencies into.
 *
 * This entry point reports the check it cannot run, names the checkout, and gives the
 * `pnpm install` remedy while letting the commit continue; an installed checkout runs the check
 * unchanged. A checkout that has `node_modules` without `tsx` is an incomplete install, so it
 * fails instead of being reported as absent. Node.js built-ins only, so it runs before
 * `pnpm install`.
 *
 * Exit codes: 0 the check ran and passed, or the checkout has no dependencies; 1 the check failed,
 * dependencies are incomplete, or the check could not start.
 */

import { spawnSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const usage = 'usage: node scripts/pre-commit-check.mjs <check name> <script> [args...]'

/**
 * Report that a check is skipped because this checkout has no dependencies.
 * @param label - The check name shown by the hook.
 * @returns the hook exit status that lets the commit continue.
 */
function skipMissingDependencies(label) {
  console.error(`[hook] Skipping "${label}": this checkout has no node_modules, so the check's tools are unavailable. `
    + `Run \`pnpm install\` in ${root} to enable this commit-time check; the commit continues without it.`)
  return 0
}

/**
 * Report an install that cannot provide the check's TypeScript runner.
 * @param label - The check name shown by the hook.
 * @returns the hook exit status that fails the commit.
 */
function failIncompleteDependencies(label) {
  console.error(`[hook] Cannot run "${label}": ${join(root, 'node_modules')} exists but tsx is missing, so the install `
    + `is incomplete. Run \`pnpm install\` in ${root} and retry the commit.`)
  return 1
}

function main() {
  const [label, script, ...args] = process.argv.slice(2)
  if (label === undefined || script === undefined) {
    console.error(usage)
    process.exitCode = 1
    return
  }
  const modules = join(root, 'node_modules')
  let installed = false
  try {
    installed = statSync(modules).isDirectory()
  } catch (_noInstallInThisCheckout) {
    // No install in this checkout: the check cannot run here.
  }
  if (!installed) {
    process.exitCode = skipMissingDependencies(label)
    return
  }
  const tsxCli = join(modules, 'tsx', 'dist', 'cli.mjs')
  if (!existsSync(tsxCli)) {
    process.exitCode = failIncompleteDependencies(label)
    return
  }
  const result = spawnSync(process.execPath, [tsxCli, script, ...args], { cwd: root, env: process.env, stdio: 'inherit' })
  if (result.error !== undefined) {
    console.error(`[hook] Cannot start "${label}": ${result.error.message}`)
    process.exitCode = 1
    return
  }
  if (result.signal !== null) {
    process.kill(process.pid, result.signal)
    return
  }
  process.exitCode = result.status ?? 1
}

main()
