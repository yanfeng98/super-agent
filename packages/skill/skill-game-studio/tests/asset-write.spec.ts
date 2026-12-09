/** Exercise Game Studio's asset hook through the real DSH write and edit tools. */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import * as FileTools from '@deepseek-ai/dsh-tool-fs'
import { expect, it } from 'vitest'
import * as GameStudio from '../src/index.ts'

it('validates game data and reports saved registry changes within the active workspace', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-game-studio-assets-'))
  const game = join(tmp, 'game')
  const other = join(tmp, 'other')
  const ctx = new Context()
  try {
    for (const directory of [game, other]) await mkdir(join(directory, 'assets/data'), { recursive: true })
    await writeFile(join(game, 'project.yaml'), 'engine:\n  name: godot\n')
    await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
    await ctx.plugin(AgentLoop, { agents: [] })
    await ctx.plugin(FileTools)
    const studio = ctx.plugin(GameStudio, { assetJsonMaxBytes: 64 })
    await studio

    async function workspace(id: string, cwd: string) {
      const { agent } = await ctx.agents.create({ sessionId: brandString<SessionId>(id), meta: { cwd } })
      let sequence = 0
      return async (name: string, args: object) => {
        const batch = await ctx.tools.execute({
          agent, signal: new AbortController().signal,
          calls: [{ type: 'tool-call', name, id: brandString<ToolCallId>(`${id}-${++sequence}`), arguments: JSON.stringify(args) }],
        })
        const call = batch.results[0]
        if (!call) throw new Error('Expected a file tool result')
        return call.result
      }
    }

    const act = await workspace('game-assets', game)
    const outside = await workspace('other-assets', other)
    const file_path = 'assets/data/actors.json'
    const first = await act('write', { file_path, content: '{' })
    expect(first.isError).toBe(true)
    expect(JSON.stringify(first.content)).toContain('The file was written')
    expect(await readFile(join(game, file_path), 'utf8')).toBe('{')
    expect((await outside('write', { file_path, content: '{' })).isError).toBe(false)
    expect((await act('write', { file_path, content: '\uFEFF{"actors":[]}' })).isError).toBe(false)

    const edited = await act('edit', { file_path, old_string: '[]', new_string: '[' })
    expect(edited.isError).toBe(true)
    expect(JSON.stringify(edited.content)).toContain('is not valid UTF-8 JSON')
    expect(await readFile(join(other, file_path), 'utf8')).toBe('{')

    const oversize = await act('write', { file_path: 'assets/data/Large Data.json', content: JSON.stringify('x'.repeat(65)) })
    expect(oversize.isError).toBe(false)
    expect(JSON.stringify(oversize.content)).toContain('exceeds the validation limit')
    expect(JSON.stringify(oversize.content)).toContain('lowercase and underscores')

    const registry = 'design/registry/entities.yaml'
    const active = 'entities:\n  - name: training-dummy\n    status: active\n'
    const prepared = await act('write', { file_path: registry, content: active })
    expect(prepared.isError).toBe(false)
    expect(JSON.stringify(prepared.content)).not.toContain('Registry advisory')
    const rename = await act('edit', { file_path: registry, old_string: 'training-dummy', new_string: 'renamed-dummy' })
    expect(rename.isError).toBe(false)
    expect(JSON.stringify(rename.content)).toContain('Registry advisory for the saved edit')
    expect(JSON.stringify(rename.content)).toContain('removed entities[1]')
    expect(await readFile(join(game, registry), 'utf8')).toContain('renamed-dummy')
    const remove = await act('write', { file_path: registry, content: 'entities: []\n' })
    expect(remove.isError).toBe(false)
    expect(JSON.stringify(remove.content)).toContain('removed entities[1]')
    const copy = await act('write', { file_path: 'scratch/design/registry/entities.yaml', content: 'entities: []\n' })
    expect(copy.isError).toBe(false)
    expect(JSON.stringify(copy.content)).not.toContain('Registry advisory')

    await studio.dispose()
    expect((await act('write', { file_path, content: '{' })).isError).toBe(false)
  } finally {
    await ctx.fiber.dispose()
    await rm(tmp, { recursive: true, force: true })
  }
})
