/** Verify the optional bundle publishes exactly one Game Studio entry to the model. */
import { Context } from '@deepseek-ai/cordis'
import SkillRegistry, { isModelInvocable, isUserInvocable } from '@deepseek-ai/dsh-skill'
import { expect, it } from 'vitest'
import * as GameStudio from '../src/index.ts'

/** Mount the optional bundle's providers over a skill registry. */
async function mount(): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(SkillRegistry)
  await ctx.plugin(GameStudio)
  return ctx
}

it('publishes one model-visible Game Studio entry and hides the other twenty-nine', async () => {
  const ctx = await mount()
  try {
    const skills = await ctx.skills.list()
    expect(skills).toHaveLength(30)
    expect(skills.filter(isModelInvocable).map(skill => skill.name)).toEqual(['game-studio'])
    const hidden = skills.filter(skill => !isModelInvocable(skill))
    expect(hidden).toHaveLength(29)
    for (const skill of hidden) {
      expect(isUserInvocable(skill), skill.name).toBe(true)
      expect(skill.name, 'hidden body name').toMatch(/^(?:game-studio|threejs)-/u)
      expect((await ctx.skills.get(skill.name))?.content.length, skill.name).toBeGreaterThan(200)
    }
  } finally {
    await ctx.fiber.dispose()
  }
})

it('resolves every published /game-studio-* and /threejs-* command to its body', async () => {
  const ctx = await mount()
  try {
    const skills = await ctx.skills.list()
    const commands = skills.filter(skill => /^(?:game-studio|threejs)-/u.test(skill.name))
    expect(commands).toHaveLength(29)
    for (const command of commands) {
      expect(isUserInvocable(command), command.name).toBe(true)
      expect((await ctx.skills.get(command.name))?.content.length, command.name).toBeGreaterThan(200)
    }
    // `/game-studio` itself stays a published command and resolves to the entry body.
    const entry = skills.find(skill => skill.name === 'game-studio')
    if (entry === undefined) throw new Error('game-studio entry missing')
    expect(isUserInvocable(entry)).toBe(true)
    expect((await ctx.skills.get('game-studio'))?.content).toContain('END ROUTING TABLE')
  } finally {
    await ctx.fiber.dispose()
  }
})
