import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { expect, it, vi } from 'vitest'
import * as GameStudio from '../src/index.ts'
import { mountSessionGit } from './fixtures/session-git.ts'

it('archives changed checkpoint bytes on DSH turn end only into ignored game worktree files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-studio-turn-archive-'))
  const ctx = new Context()
  try {
    const active = 'production/session-state/active.md'
    const game = join(root, 'game')
    const unignored = join(root, 'unignored')
    const content = '<!-- CHECKPOINT -->\n**Next step:** play the attack\n<!-- /CHECKPOINT -->\n'
    const repo = join(root, 'repo')
    await mkdir(repo)
    execFileSync('git', ['init', '-q'], { cwd: repo })
    await writeFile(join(repo, '.gitignore'), '/production/session-state/\n/production/session-logs/\n')
    await writeFile(join(repo, 'README.md'), 'Game\n')
    execFileSync('git', ['add', '.gitignore', 'README.md'], { cwd: repo })
    execFileSync('git', ['-c', 'user.name=Game Studio Test', '-c', 'user.email=studio@example.test',
      'commit', '-qm', 'Create game baseline'], { cwd: repo })
    execFileSync('git', ['worktree', 'add', '-q', '--detach', game], { cwd: repo })
    await mkdir(join(game, 'production/session-state'), { recursive: true })
    await writeFile(join(game, active), content)

    await mkdir(join(unignored, 'production/session-state'), { recursive: true })
    execFileSync('git', ['init', '-q'], { cwd: unignored })
    await writeFile(join(unignored, active), content)

    const spawn = mountSessionGit(ctx)
    await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
    await ctx.plugin(AgentLoop, { agents: [] })
    const studio = ctx.plugin(GameStudio, {})
    await studio
    async function create(id: string, cwd: string) {
      const { agent } = await ctx.agents.create({ sessionId: brandString<SessionId>(id), meta: { cwd } })
      return {
        end(turn: number) {
          agent.session.append('turn/start', { turn })
          agent.session.append('turn/end', { turn, reason: { kind: 'completed' } })
        },
        restrict() { return agent.ctx.tools.restrict({ allow: ['game_studio_artifacts'] }) },
      }
    }
    const worker = await create('game-ticket', game)
    const sibling = await create('unignored-ticket', unignored)
    const archives = join(game, 'production/session-logs')
    const logs = (cwd: string) => readdir(cwd).catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    })
    const name = (text: string) => 'active-' + createHash('sha256').update(text).digest('hex') + '.md'

    const checkpoints = async () => (await logs(archives)).filter(file => file.startsWith('active-'))
    const activity = async () => (await logs(archives)).filter(file => file.startsWith('git-'))
    const probes = () => spawn.mock.calls.filter(([spec]) => spec.argv[1] === 'check-ignore' &&
      spec.argv.at(-1)?.startsWith('production/session-logs/active-')).length

    worker.end(1)
    sibling.end(1)
    await vi.waitFor(async () => { expect(await checkpoints()).toEqual([name(content)]) })
    await vi.waitFor(() => { expect(probes()).toBe(2) })
    expect(await readFile(join(archives, name(content)), 'utf8')).toBe(content)
    expect(await logs(join(unignored, 'production/session-logs'))).toEqual([])
    worker.end(2)
    await vi.waitFor(() => { expect(probes()).toBe(3) })
    expect(await checkpoints()).toEqual([name(content)])

    await vi.waitFor(async () => { expect(await activity()).toHaveLength(1) })
    await writeFile(join(game, 'README.md'), 'Game\nTracked playtest change.\n')
    const updated = content.replace('play the attack', 'check recovery pose')
    await writeFile(join(game, active), updated)
    worker.end(3)
    await vi.waitFor(async () => { expect((await checkpoints()).sort()).toEqual([name(content), name(updated)].sort()) })
    expect(await readFile(join(archives, name(updated)), 'utf8')).toBe(updated)
    expect(await readFile(join(game, active), 'utf8')).toBe(updated)
    await vi.waitFor(async () => { expect(await activity()).toHaveLength(2) })
    const records: unknown[] = await Promise.all((await activity()).map(async (file) => {
      const parsed: unknown = JSON.parse(await readFile(join(archives, file), 'utf8'))
      return parsed
    }))
    expect(records).toEqual(expect.arrayContaining([expect.objectContaining({
      commits: [expect.stringContaining('Create game baseline')], changes: [' M README.md'],
    })]))
    expect(execFileSync('git', ['status', '--short'], { cwd: game, encoding: 'utf8' })).toBe(' M README.md\n')
    expect(await logs(join(repo, 'production/session-logs'))).toEqual([])

    await writeFile(join(game, active), updated.replace('check recovery pose', 'leave this unarchived'))
    const design = await create('design-ticket', game)
    const restore = design.restrict()
    design.end(1)
    await writeFile(join(game, 'project.local.yaml'), 'features:\n  session_state: off\n')
    worker.end(4)
    sibling.end(2)
    await vi.waitFor(() => { expect(probes()).toBe(5) })
    expect((await checkpoints()).sort()).toEqual([name(content), name(updated)].sort())
    restore()
    await studio.dispose()
    sibling.end(3)
    expect(probes()).toBe(5)
  } finally {
    await ctx.fiber.dispose()
    await rm(root, { recursive: true, force: true })
  }
})
