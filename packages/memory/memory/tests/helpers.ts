import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import SubprocessLocal from '@deepseek-ai/dsh-subprocess-local'
import MemoryService from '@deepseek-ai/dsh-memory'
import type { Config } from '@deepseek-ai/dsh-memory'
import type { MemoryWriter } from '@deepseek-ai/dsh-memory'

export const TEST_WRITER: MemoryWriter = { kind: 'tool', sessionId: 'session-test', turnId: '1' }

export function git(cwd: string, ...args: readonly string[]): string {
  return execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

export interface TempMemory {
  readonly root: string
  readonly memoryRoot: string
  readonly runtimeRoot: string
  readonly service: MemoryService
  readonly ctx: Context
  dispose(): Promise<void>
}

export async function createTempMemory(config: Omit<Config, 'memoryRoot' | 'runtimeRoot'> = {}): Promise<TempMemory> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-memory-'))
  const memoryRoot = join(root, 'memory')
  const runtimeRoot = join(root, 'runtime')
  const ctx = new Context()
  await ctx.plugin(SubprocessLocal)
  await ctx.plugin(MemoryService, { ...config, memoryRoot, runtimeRoot })
  return {
    root,
    memoryRoot,
    runtimeRoot,
    service: ctx.memory,
    ctx,
    async dispose() {
      await ctx.fiber.dispose()
      await rm(root, { recursive: true, force: true })
    },
  }
}

export async function createWorkspace(root: string, name = 'workspace'): Promise<string> {
  const directory = join(root, name)
  await mkdir(directory, { recursive: true })
  return directory
}

export function note(description: string, body: string): string {
  return `---\ndescription: ${description}\n---\n${body}`
}
