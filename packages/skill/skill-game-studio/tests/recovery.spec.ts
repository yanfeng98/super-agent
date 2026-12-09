import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { expect, it } from 'vitest'
import * as GameStudio from '../src/index.ts'

it('recovers only the current workspace checkpoint after reopening a DSH Session', async () => {
  const root = await mkdtemp(join(tmpdir(), 'studio-recovery-'))
  const game = join(root, 'game')
  const other = join(root, 'other')
  const path = 'production/session-state/active.md'
  const ctx = new Context()
  try {
    for (const cwd of [game, other]) {
      await mkdir(join(cwd, 'production/session-state'), { recursive: true })
      await writeFile(join(cwd, 'project.godot'), '; fixture\n')
    }
    await writeFile(join(game, path), [
      '# Header',
      'Quoted <!-- /CHECKPOINT --> in the explanatory prose.',
      '<!-- CHECKPOINT -->',
      '**Branch:** ticket/attack',
      '**Next step**: inspect the recovery pose',
      '**Private field:** never expose me',
      '<!-- /CHECKPOINT -->',
      'long private narrative\n'.repeat(10_000),
    ].join('\r\n'))
    if (process.platform !== 'win32') await symlink(join(game, path), join(other, path))
    await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
    await ctx.plugin(AgentLoop, { agents: [] })
    const studio = ctx.plugin(GameStudio, {})
    await studio

    let sequence = 0
    async function create(cwd: string) {
      const { agent } = await ctx.agents.create({ sessionId: brandString<SessionId>(`recovery-${++sequence}`), meta: { cwd } })
      return {
        async hint() {
          const prompt = await ctx.systemPrompt.assemble({ agent, session: agent.session, scope: agent })
          return prompt.contexts.find(entry => entry.name === 'game-studio:workspace')?.text
        },
        async checkpoint(args: Record<string, string>) {
          const call = await ctx.tools.execute({
            agent, signal: new AbortController().signal,
            calls: [{ type: 'tool-call', name: 'game_studio_checkpoint', id: brandString<ToolCallId>(`checkpoint-${++sequence}`),
              arguments: JSON.stringify(args) }],
          })
          return call.results[0]?.result
        },
        async resume() {
          const call = await ctx.tools.execute({
            agent, signal: new AbortController().signal,
            calls: [{ type: 'tool-call', name: 'game_studio_artifacts', id: brandString<ToolCallId>(`recovery-${++sequence}`),
              arguments: '{"view":"resume"}' }],
          })
          return call.results[0]?.result
        },
      }
    }

    const previous = await create(game)
    expect(await previous.hint()).toContain('A game checkpoint is available.')
    expect(await previous.hint()).not.toContain('recovery pose')
    const reopened = await create(game)
    const result = (await reopened.resume())?.value
    expect(result).toContain('Branch: "ticket/attack"')
    expect(result).toContain('Next step: "inspect the recovery pose"')
    expect(result).not.toContain('never expose me')
    expect(result).not.toContain('long private narrative')

    const sibling = await create(other)
    expect(await sibling.hint()).not.toContain('checkpoint is available')
    expect((await sibling.resume())?.value).toContain('No readable game checkpoint')

    if (process.platform !== 'win32') {
      const rejected = await sibling.checkpoint({ action: 'save', current_task: 'wrong game', next_step: 'must stay isolated' })
      expect(rejected?.isError).toBe(true)
      expect((await reopened.resume())?.value).toContain('inspect the recovery pose')
    }

    const prior = await readFile(join(game, path), 'utf8')
    const saved = await reopened.checkpoint({ action: 'save', branch: 'ticket/attack', current_task: 'Verify the attack',
      next_step: 'Play the repaired recovery motion', run_result: 'Chromium smoke passed' })
    expect(saved?.isError).toBe(false)
    expect((await (await create(game)).resume())?.value).toContain('Next step: "Play the repaired recovery motion"')
    let active = await readFile(join(game, path), 'utf8')
    expect(active).toContain(prior.slice(prior.indexOf('<!-- /CHECKPOINT -->\r\nlong private narrative')))
    expect(active).not.toContain('inspect the recovery pose')
    const note = 'Reopen the failed smoke from the Ticket evidence.'
    expect((await reopened.checkpoint({ action: 'append', note }))?.isError).toBe(false)
    active = await readFile(join(game, path), 'utf8')
    expect(active.endsWith(note + '\r\n')).toBe(true)
    expect((await reopened.checkpoint({ action: 'append', note }))?.value).toContain('already ends')
    expect(await readFile(join(game, path), 'utf8')).toBe(active)
    const preview = await reopened.checkpoint({ action: 'rotation-preview' })
    const previewText = typeof preview?.value === 'string' ? preview.value : ''
    const archive = /production\/session-logs\/checkpoint-[a-f0-9]{64}\.md/u.exec(previewText)?.[0]
    expect(archive).toBeTruthy()
    await expect(readFile(join(game, archive!), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
    expect((await reopened.checkpoint({ action: 'rotate' }))?.isError).toBe(false)
    expect(await readFile(join(game, archive!), 'utf8')).toBe(active.slice(active.indexOf('<!-- /CHECKPOINT -->\r\nlong private narrative') + '<!-- /CHECKPOINT -->\r\n'.length))
    expect((await reopened.resume())?.value).toContain('Next step: "Play the repaired recovery motion"')
    expect((await reopened.checkpoint({ action: 'rotate' }))?.value).toContain('No session narrative to rotate')

    await writeFile(join(game, path), '<!-- CHECKPOINT -->\n**Next step:** should not leak\nQuote <!-- /CHECKPOINT --> only.\n')
    const malformed = (await reopened.resume())?.value
    expect(malformed).toContain('no matching closing marker')
    expect(malformed).not.toContain('should not leak')
    expect((await reopened.checkpoint({ action: 'save', current_task: 'unsafe replacement', next_step: 'stop' }))?.isError).toBe(true)
    expect(await readFile(join(game, path), 'utf8')).toContain('should not leak')

    await writeFile(join(game, 'project.local.yaml'), 'features:\n  session_state: off\n')
    expect((await reopened.resume())?.value).toContain('recovery is off (project.local.yaml)')
    expect(await reopened.hint()).not.toContain('checkpoint is available')
    expect((await reopened.checkpoint({ action: 'save', current_task: 'do not save', next_step: 'stop' }))?.value)
      .toContain('session state is off')
    expect(await readFile(join(game, path), 'utf8')).not.toContain('do not save')
    await studio.dispose()
    expect((await reopened.checkpoint({ action: 'rotation-preview' }))?.isError).toBe(true)
    expect((await reopened.resume())?.isError).toBe(true)
  } finally {
    await ctx.fiber.dispose()
    await rm(root, { recursive: true, force: true })
  }
})
