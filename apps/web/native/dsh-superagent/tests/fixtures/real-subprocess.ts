/** Real git and shell subprocesses for tests that exercise worktrees, reviews and merges. */
import { spawn as spawnChild } from 'node:child_process'

export type ProcessSpec = { argv: readonly string[]; cwd: string; env?: NodeJS.ProcessEnv }
/**
 * Real subprocesses for the commands the chain runs: `git` and the prepare shell. The fixture's own spawn stays for the
 * commands tests replace; this wrapper lets the executor create real linked worktrees, and the review and merge code read
 * and move real branches in the temporary repository.
 */
export function realSubprocess(fake: { spawn: (spec: never) => unknown }) {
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
