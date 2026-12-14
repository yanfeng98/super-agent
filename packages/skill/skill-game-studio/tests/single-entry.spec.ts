/** Verify the optional bundle publishes exactly one Game Studio command and one model-visible entry. */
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

it('publishes one command and one model-visible entry, keeping the other bodies as references', async () => {
  const ctx = await mount()
  try {
    const skills = await ctx.skills.list()
    expect(skills).toHaveLength(30)
    expect(skills.filter(isModelInvocable).map(skill => skill.name)).toEqual(['game-studio'])
    expect(skills.filter(isUserInvocable).map(skill => skill.name)).toEqual(['game-studio'])
    const references = skills.filter(skill => !isUserInvocable(skill))
    expect(references).toHaveLength(29)
    for (const skill of references) {
      expect(isModelInvocable(skill), skill.name).toBe(false)
      expect(skill.name, 'reference body name').toMatch(/^(?:game-studio|threejs)-/u)
      expect((await ctx.skills.get(skill.name))?.content.length, skill.name).toBeGreaterThan(200)
    }
  } finally {
    await ctx.fiber.dispose()
  }
})

it('retires the old published commands while every procedure stays readable as a reference', async () => {
  const ctx = await mount()
  try {
    const skills = await ctx.skills.list()
    expect(skills.filter(isUserInvocable).map(skill => skill.name)).toEqual(['game-studio'])
    for (const name of ['game-studio-combat', 'game-studio-handoff', 'threejs-game-director',
      'game-studio-implementation']) {
      const skill = skills.find(candidate => candidate.name === name)
      if (skill === undefined) throw new Error(`${name} reference body missing`)
      expect(isUserInvocable(skill), name).toBe(false)
      expect((await ctx.skills.get(name))?.content.length, name).toBeGreaterThan(200)
    }
    // `/game-studio` itself stays the published command and resolves to the entry body.
    const entry = skills.find(skill => skill.name === 'game-studio')
    if (entry === undefined) throw new Error('game-studio entry missing')
    expect(isUserInvocable(entry)).toBe(true)
    expect((await ctx.skills.get('game-studio'))?.content).toContain('END ROUTING TABLE')
    expect((await ctx.skills.get('game-studio'))?.content).toContain('as its only command')
  } finally {
    await ctx.fiber.dispose()
  }
})
