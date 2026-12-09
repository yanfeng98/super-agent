import { execFile } from 'node:child_process'
import type { Context } from '@deepseek-ai/cordis'
import type { SubprocessSpawnSpec } from '@deepseek-ai/dsh-subprocess'
import { vi } from 'vitest'

/** Back the test's DSH subprocess service with real Git in its temporary repository. */
export function mountSessionGit(ctx: Context) {
  const spawn = vi.fn((spec: SubprocessSpawnSpec) => {
    const [file, ...args] = spec.argv
    let text = ''
    const done = new Promise(resolve => execFile(file!, args, { cwd: spec.cwd, signal: spec.signal }, (error, stdout) => {
      text = stdout
      resolve({ exitCode: error ? Number(error.code) : 0 })
    }))
    return { done, collected: { stdout: { readFrom: () => ({ text, lossy: false }) } } }
  })
  ctx.reflect.provide('subprocess', { spawn })
  return spawn
}
