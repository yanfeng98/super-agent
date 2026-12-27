/** Verify only the entry is a command and every procedure stays readable as a reference. */
import { readFileSync } from 'node:fs'
import { Context } from '@deepseek-ai/cordis'
import {
  createUnpublishedSession,
  MemorySessionDataService,
  provideWorkingDirectoryFixture,
  unsupportedInbox,
  unsupportedModel,
} from '@deepseek-ai/dsh-agent-loop-testkit'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createUserMessage, type ToolCallId } from '@deepseek-ai/dsh-llm'
import { SESSION_FORMAT_VERSION, type SessionId } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import * as toolSkill from '@deepseek-ai/dsh-tool-skill'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import AgentRegistry, { type Agent } from '@deepseek-ai/dsh-agent'
import { expect, it } from 'vitest'
import * as GameStudio from '../src/index.ts'

const signal = new AbortController().signal

/** Mount the skill registry, the model-facing `skill` tool and the optional bundle. */
async function mount(): Promise<Context> {
  const ctx = new Context()
  provideWorkingDirectoryFixture(ctx)
  await ctx.plugin(MemorySessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(NativeToolRegistry)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(SkillRegistry)
  await ctx.plugin(toolSkill)
  await ctx.plugin(GameStudio)
  return ctx
}

/** A structural Agent whose Session carries the working directory the step reads. */
async function agentFor(ctx: Context): Promise<Agent> {
  const id = brandString<SessionId>('game-studio-compatibility')
  const session = await createUnpublishedSession(ctx, {
    id,
    seed: [],
    header: { version: SESSION_FORMAT_VERSION, id, createdAt: 0, cwd: process.cwd(), isSeeded: false },
  })
  return {
    ctx: new Context(),
    id,
    options: {},
    session,
    model: unsupportedModel(),
    inbox: unsupportedInbox(),
    status: 'idle',
    send: () => {},
    followup: () => {},
    steer: () => {},
    inject: () => { throw new Error('the step boundary must not use agent.inject()') },
    cancel() {},
    runMaintenance: task => task(new AbortController().signal),
    whenIdle: () => Promise.resolve(),
    wake: () => {},
  }
}

it('injects the one published command while the skill tool rejects a retired name', async () => {
  const ctx = await mount()
  try {
    const hidden = await executeToolFixture(ctx, {
      signal,
      callId: brandString<ToolCallId>('hidden-alias'),
      name: 'skill',
      arguments: { name: 'game-studio-combat' },
    })
    expect(hidden.isError).toBe(true)
    expect(hidden.error?.info).toEqual({ name: 'SkillError', code: 'SKILL_NOT_MODEL_INVOCABLE' })
    const hiddenText = hidden.content[0]
    if (hiddenText?.type !== 'text') throw new Error('expected a text tool result')
    expect(hiddenText.text).toContain('skill "game-studio-combat" is not available for model invocation')

    const entry = await executeToolFixture(ctx, {
      signal,
      callId: brandString<ToolCallId>('model-entry'),
      name: 'skill',
      arguments: { name: 'game-studio' },
    })
    expect(entry.isError).toBe(false)
    if (entry.isError) throw new Error('the studio entry must load for the model')

    const agent = await agentFor(ctx)
    const step = async (text: string, turn: number) => {
      const decision = await ctx.waterfall('agent/pre-step', {
        agent,
        messages: [createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } })],
        turn,
        step: 1,
        signal,
        modelSelection: { provider: 'mock', model: 'mock' },
      }, () => Promise.resolve({ kind: 'enter' as const, messages: [] }))
      if (decision.kind !== 'enter') throw new Error('expected the step to enter')
      return decision
    }

    // A retired command is ordinary prose: the boundary injects no body for it.
    const retired = await step('/game-studio-combat fix the attack contact window', 1)
    expect(retired.messages.filter(message => message.source.kind === 'skill-invocation')).toHaveLength(0)
    expect(retired.messages.flatMap(message => message.source.kind === 'skill-catalog'
      ? message.source.entries.map(entry => entry.name)
      : [])).toEqual(['game-studio'])

    const decision = await step('/game-studio plan the concept phase', 2)
    const invocations = decision.messages.filter(message => message.source.kind === 'skill-invocation')
    expect(invocations).toHaveLength(1)
    expect(invocations[0]?.source).toMatchObject({ kind: 'skill-invocation', name: 'game-studio' })
    const body = invocations[0]?.content[0]
    if (body?.type !== 'text') throw new Error('expected the injected body as text')
    expect(body.text).toContain('<skill_instructions>')
    expect(body.text).toContain('END ROUTING TABLE')

    const catalog = decision.messages.flatMap(message => message.source.kind === 'skill-catalog'
      ? message.source.entries.map(entry => entry.name)
      : [])
    expect(catalog).toEqual(['game-studio'])
  } finally {
    await ctx.fiber.dispose()
  }
})

it('removes the entry and every reference body when the bundle is disabled', async () => {
  const ctx = new Context()
  try {
    await ctx.plugin(SkillRegistry)
    const bundle = await ctx.plugin(GameStudio)
    const enabled = await ctx.skills.list()
    expect(enabled).toHaveLength(30)
    const references = enabled.filter(skill => skill.name !== 'game-studio').map(skill => skill.name)
    for (const name of ['game-studio', ...references]) {
      expect((await ctx.skills.get(name))?.content.length, name).toBeGreaterThan(200)
    }
    // Every routed workflow names one of the reference bodies, and the entry cites them as references.
    const record = JSON.parse(
      readFileSync(new URL('../assets/workflow-routing.json', import.meta.url), 'utf8'),
    ) as { workflows: { owner: string }[] }
    const owners = [...new Set(record.workflows.map(workflow => workflow.owner))]
    expect(owners.length, 'routed owner bodies').toBe(16)
    for (const owner of owners) expect(['game-studio', ...references], owner).toContain(owner)

    await bundle.dispose()
    expect(await ctx.skills.list()).toEqual([])
    for (const name of ['game-studio', ...references, ...owners]) {
      expect(await ctx.skills.get(name), name).toBeUndefined()
    }
  } finally {
    await ctx.fiber.dispose()
  }
})
