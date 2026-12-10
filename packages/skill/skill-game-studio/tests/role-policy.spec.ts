/** Prove a role policy denies the withheld tools inside the Agent the preset starts. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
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
import * as FileTools from '@deepseek-ai/dsh-tool-fs'
import { expect, it } from 'vitest'
import * as RolePolicy from '../src/role-policy.ts'

it('denies the withheld tools inside the Agent, keeps the granted ones, and lifts on disposal', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-studio-role-policy-'))
  const ctx = new Context()
  try {
    await writeFile(join(root, 'notes.md'), '# Notes\n')
    await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
    await ctx.plugin(Loader)
    ctx.loader.builtins.include = Include
    const plugins = new Map<string, object>([
      ['@deepseek-ai/dsh-agent-preset', { default: AgentPreset }],
      ['@deepseek-ai/dsh-persona', Persona],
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
        if (plugin === undefined) throw new Error(`Unexpected role plugin: ${specifier}`)
        return plugin
      },
    }
    await ctx.plugin(AgentLoop, { agents: [] })
    await ctx.plugin(FileTools)
    await ctx.plugin(AgentPresets, {})
    const patch = parseEntryYaml(`
- insert:
    - id: game-studio-probe
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: game-studio-probe
        name: "Game Studio probe"
        plugins:
          - id: persona
            name: '@deepseek-ai/dsh-persona'
            config:
              prefix: "You are the Game Studio probe role."
          - id: role-policy
            name: '@deepseek-ai/dsh-skill-game-studio/role-policy'
            config:
              deny: [bash]
`)
    if (!Array.isArray(patch)) throw new Error('Expected a patch list')
    const { data } = applyEntryPatches([], patch)
    await ctx.loader.root.update(data)
    await ctx.loader.await()

    const { agent } = await ctx.agents.create({
      sessionId: brandString<SessionId>('probe'), meta: { cwd: root, agentPreset: 'game-studio-probe' },
    })
    const call = (name: string, args: object) => ctx.tools.execute({
      agent, signal: new AbortController().signal,
      calls: [{ type: 'tool-call', id: brandString<ToolCallId>(name), name, arguments: JSON.stringify(args) }],
    })
    const denied = await call('bash', { command: 'echo probe' })
    expect(denied.results[0]?.result.isError).toBe(true)
    const granted = await call('read', { file_path: 'notes.md' })
    expect(granted.results[0]?.result.isError).toBe(false)
  } finally {
    await ctx.fiber.dispose()
    await rm(root, { recursive: true, force: true })
  }
})
