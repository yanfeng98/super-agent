import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import * as FileTools from '@deepseek-ai/dsh-tool-fs'
import { expect, it } from 'vitest'
import * as GameStudio from '../src/index.ts'

it('keeps the profile budget, respects the game-local read guard, and permits a bounded retry', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'game-studio-read-'))
  const cwd = join(temporary, 'game')
  const ctx = new Context()
  const scope = join(cwd, 'design/gdd/combat.md')
  const outside = join(temporary, 'other/design/gdd/combat.md')
  try {
    for (const file of [scope, outside]) {
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, ['# Combat', '~~~', '# example', '~~~', '## Recovery', 'BODY'.repeat(100)].join('\n'))
    }
    await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
    await ctx.plugin(AgentLoop, { agents: [] })
    await ctx.plugin(FileTools)
    const plugin = ctx.plugin(GameStudio, { designReadMaxBytes: 40 })
    await plugin
    const { agent } = await ctx.agents.create({ sessionId: brandString<SessionId>('game-studio-read'), meta: { cwd } })
    let call = 0
    const run = async (args: { file_path: string; limit?: number }) => {
      const batch = await ctx.tools.execute({
        calls: [{ type: 'tool-call', name: 'read', id: brandString<ToolCallId>(`read-${++call}`), arguments: JSON.stringify(args) }],
        agent,
        signal: new AbortController().signal,
      })
      return batch.results[0]!.result
    }

    const result = await run({ file_path: scope })
    const content = JSON.stringify(result.content)
    expect(result.isError).toBe(true)
    expect(content).toContain('1: # Combat')
    expect(content).toContain('5: ## Recovery')
    expect(content).not.toContain('# example')
    expect(content).not.toContain('BODY')
    expect((await run({ file_path: scope, limit: 5 })).isError).toBe(false)
    expect((await run({ file_path: outside })).isError).toBe(false)

    await writeFile(join(cwd, 'project.yaml'), 'features:\n  read_guard: on\n')
    const local = join(cwd, 'project.local.yaml')
    await writeFile(local, 'features:\n  read_guard: off\n')
    expect((await run({ file_path: scope })).isError).toBe(false)
    await writeFile(local, 'features:\n  read_guard_kb: 1\n')
    expect((await run({ file_path: scope })).isError).toBe(false)
    await writeFile(local, 'features:\n  read_guard_kb: 0\n')
    expect((await run({ file_path: scope })).isError).toBe(true)

    await plugin.dispose()
    expect((await run({ file_path: scope })).isError).toBe(false)
  } finally {
    await ctx.fiber.dispose()
    await rm(temporary, { recursive: true, force: true })
  }
})
