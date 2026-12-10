/** Traverse the packaged role declarations, real DSH tool, and in-process child Session with a scripted model. */
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import Include, { applyEntryPatches, parseEntryYaml } from '@deepseek-ai/cordis-plugin-include'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import AgentPreset from '@deepseek-ai/dsh-agent-preset'
import AgentPresets from '@deepseek-ai/dsh-agent-preset-registry'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import * as Persona from '@deepseek-ai/dsh-persona'
import type { SessionId } from '@deepseek-ai/dsh-session'
import * as JsonlSessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import SubagentRuntime from '@deepseek-ai/dsh-subagent'
import * as SubagentSpawn from '@deepseek-ai/dsh-subagent-spawn-in-process'
import * as FileTools from '@deepseek-ai/dsh-tool-fs'
import * as DelegationTool from '@deepseek-ai/dsh-tool-subagent'
import { expect, it } from 'vitest'
import * as GameStudio from '../src/index.ts'
import * as RolePolicy from '../src/role-policy.ts'
import { mountSessionGit } from './fixtures/session-git.ts'
import { MockAdapter, textResponse, toolCallResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'

it('starts the selected Game Studio role in the caller workspace and delivers its conclusion', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-game-studio-role-'))
  const ctx = new Context()
  try {
    execFileSync('git', ['init', '-q'], { cwd: root })
    await writeFile(join(root, '.gitignore'), '/production/session-logs/\n')
    mountSessionGit(ctx)
    await ctx.plugin(Loader)
    ctx.loader.builtins.include = Include
    const plugins = new Map<string, object>([
      ['@deepseek-ai/dsh-agent-preset', { default: AgentPreset }],
      ['@deepseek-ai/dsh-persona', Persona],
      ['@deepseek-ai/dsh-tool-subagent', DelegationTool],
      ['@deepseek-ai/dsh-skill-game-studio/role-policy', RolePolicy],
    ])
    ctx.loader.internal = {
      version: 'v2',
      loadCache: new Map(),
      register() { throw new Error('unexpected register') },
      getOrCreateModuleJob() { throw new Error('unexpected module job') },
      resolveSync() { throw new Error('unexpected resolution') },
      load() { throw new Error('unexpected load') },
      async import(specifier: string) {
        const plugin = plugins.get(specifier)
        if (!plugin) throw new Error(`Unexpected role plugin: ${specifier}`)
        return plugin
      },
    }

    await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
    await ctx.plugin(AgentLoop, { agents: [] })
    await ctx.plugin(FileTools)
    await ctx.plugin(GameStudio, {})
    await writeFile(join(root, 'project.godot'), '; fixture engine marker\n')
    await ctx.plugin(AgentPresets, { default: 'game-studio-game-designer' })
    await ctx.plugin(JsonlSessionPersistence, { root: join(root, 'sessions') })
    await ctx.plugin(SubagentRuntime)
    await ctx.plugin(SubagentSpawn, { providerName: 'spawn' })
    const patch = parseEntryYaml(await readFile(new URL('../roles.patch.yml', import.meta.url), 'utf8'))
    if (!Array.isArray(patch)) throw new Error('Expected a bundle patch list')
    const { data } = applyEntryPatches([], patch)
    await ctx.loader.root.update(data)
    await ctx.loader.await()

    const parentId = brandString<SessionId>('combat-ticket')
    const { agent } = await ctx.agents.create({
      sessionId: parentId, meta: { cwd: root }, agentOptions: { provider: 'mock', model: 'mock' },
    })
    const evidence = 'production/qa/rig-evidence.md'
    await mkdir(join(root, 'production/qa'), { recursive: true })
    await mkdir(join(root, 'production/session-state'), { recursive: true })
    await writeFile(join(root, 'production/session-state/active.md'),
      '<!-- CHECKPOINT -->\n**Next step:** Check the saved recovery pose.\n<!-- /CHECKPOINT -->\nPrivate fixture log.\n')
    const note = '# Rig verification fixture\n\nThe scripted artist recorded a game-workspace artifact.\n'
    const adapter = new MockAdapter([
      toolCallResponse('resume-fixture-rig', 'game_studio_artifacts', { view: 'resume' }),
      toolCallResponse('write-rig-evidence', 'write', { file_path: evidence, content: note }),
      textResponse('Rig evidence: stance and contact frames inspected.'),
    ])
    ctx.llm.registerAdapter(['mock'], adapter)
    const childDirectories: string[] = []
    ctx.on('agent/created', ({ agent: child }) => {
      if (child.session.header.parentSession === parentId && child.session.header.cwd) childDirectories.push(child.session.header.cwd)
    })
    const delivered: string[] = []
    ctx.on('agent/pre-step', async ({ agent: recipient, messages }, next) => {
      if (recipient !== agent) return next()
      for (const message of messages) {
        for (const block of message.content) if (block.type === 'text') delivered.push(block.text)
      }
      return { kind: 'reject' }
    })
    const result = await ctx.tools.execute({
      agent, signal: new AbortController().signal,
      calls: [{ type: 'tool-call', id: brandString<ToolCallId>('inspect-rig'), name: 'game_studio_delegate',
        arguments: JSON.stringify({ description: 'Verify the rig', prompt: 'Check the stance and contact frames for the approved playable attack.',
          agent_preset: 'game-studio-technical-artist' }) }],
    })
    expect(result.results[0]?.result.isError).toBe(false)
    await ctx.subagents.waitForTreeWork(agent)
    expect(childDirectories).toEqual([root])
    expect(adapter.requests).toHaveLength(3)
    expect(JSON.stringify(adapter.requests[1])).toContain('Check the saved recovery pose.')
    expect(JSON.stringify(adapter.requests[1])).not.toContain('Private fixture log.')
    expect(await readFile(join(root, evidence), 'utf8')).toBe(note)
    expect(JSON.stringify(adapter.requests[0])).toContain('Game Studio technical artist')
    expect(JSON.stringify(adapter.requests[0])).toContain('Check the stance and contact frames')
    expect(JSON.stringify(adapter.requests[0])).toContain('Engine indicated by workspace metadata: Godot.')
    await expect.poll(() => delivered.join('\n')).toContain('Rig evidence: stance and contact frames inspected.')
    await expect.poll(async () => {
      const read = await ctx.tools.execute({
        agent, signal: new AbortController().signal,
        calls: [{ type: 'tool-call', id: brandString<ToolCallId>('inspect-activity'), name: 'game_studio_artifacts',
          arguments: '{"view":"activity"}' }],
      })
      return read.results[0]?.result.value
    }).toContain('game-studio-technical-artist — runs 1, completed 1')

  } finally {
    await ctx.fiber.dispose()
    await rm(root, { recursive: true, force: true })
  }
})
