import { readFileSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import Include, { parseEntryYaml } from '@deepseek-ai/cordis-plugin-include'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import SkillRegistry, { renderSkillContent } from '@deepseek-ai/dsh-skill'
import * as GameStudio from '@deepseek-ai/dsh-skill-game-studio'
import { expect, it } from 'vitest'

const studioSkills = [
  'game-studio',
  'game-studio-combat',
  'game-studio-content',
  'game-studio-cut',
  'game-studio-design',
  'game-studio-engine',
  'game-studio-grow',
  'game-studio-handoff',
  'game-studio-maintain',
  'game-studio-polish',
  'game-studio-production',
  'game-studio-prototype',
  'game-studio-release',
  'game-studio-review',
  'game-studio-settings',
  'game-studio-start',
  'game-studio-story',
  'game-studio-team',
  'game-studio-verify',
]

/** Skill directories the vendored pack publishes, as its packaged record lists them. */
const craftSkills = (JSON.parse(
  readFileSync(new URL('../assets/threejs-craft/upstream.json', import.meta.url), 'utf8'),
) as { skills: string[] }).skills

const craftRoot = fileURLToPath(new URL('../assets/threejs-craft/skills/', import.meta.url))

it('loads the optional bundle through the Loader and removes its skills on disposal', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-game-studio-'))
  const ctx = new Context()
  try {
    await ctx.plugin(SkillRegistry)
    await ctx.plugin(Loader)
    ctx.loader.builtins.include = Include
    ctx.loader.internal = {
      version: 'v2',
      loadCache: new Map(),
      register() { throw new Error('unexpected register') },
      getOrCreateModuleJob() { throw new Error('unexpected module job') },
      resolveSync() { throw new Error('unexpected resolution') },
      load() { throw new Error('unexpected load') },
      async import(specifier: string) {
        expect(specifier).toBe('@deepseek-ai/dsh-skill-game-studio')
        return GameStudio
      },
    }
    expect(await ctx.skills.list()).toEqual([])
    const patch = parseEntryYaml(await readFile(new URL('../cordis.patch.yml', import.meta.url), 'utf8'))
    expect(patch).toEqual([{ insert: [{ id: 'skill-game-studio', name: '@deepseek-ai/dsh-skill-game-studio' }] }])
    const config = join(root, 'cordis.yml')
    await writeFile(config, "- id: skill-game-studio\n  name: '@deepseek-ai/dsh-skill-game-studio'\n")
    const include = await ctx.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(config).href } })
    await ctx.loader.await()
    const skills = await ctx.skills.list()
    expect(skills.map(skill => skill.name).sort()).toEqual([...studioSkills, ...craftSkills].sort())
    expect(skills).toHaveLength(29)
    expect((await ctx.skills.get('game-studio-combat'))?.content).toContain('contact window')
    const fiber = ctx.loader.resolve(include).fiber!
    ctx.loader.remove(include)
    await fiber.await()
    expect(await ctx.skills.list()).toEqual([])
  } finally {
    await ctx.fiber.dispose()
    await rm(root, { recursive: true, force: true })
  }
})

it('catalogs the craft entries with the pack upstream and a packaged base directory', async () => {
  const ctx = new Context()
  try {
    await ctx.plugin(SkillRegistry)
    await ctx.plugin(GameStudio)
    const catalog = await ctx.skills.list()
    expect(catalog).toHaveLength(29)
    const craft = catalog.filter(skill => skill.provider === 'dsh-game-studio-craft')
    expect(craft.map(skill => skill.name).sort()).toEqual([...craftSkills].sort())
    expect(new Set(craft.map(skill => skill.description)).size, 'unique routing descriptions').toBe(craft.length)
    for (const entry of craft) {
      expect(entry.source, entry.name).toBe('bundled')
      expect(entry.upstream, entry.name).toBe('majidmanzarpour/threejs-game-skills')
      expect(entry.description.length, entry.name).toBeGreaterThan(20)
      expect(entry.description, entry.name).toMatch(/three\.js/iu)
      if (entry.resourceBase?.kind !== 'directory') throw new Error(`${entry.name} has no packaged base directory`)
      expect(entry.resourceBase.path, entry.name).toBe(join(craftRoot, entry.name).split(sep).join('/'))
    }
    for (const name of craftSkills) {
      const skill = await ctx.skills.get(name)
      expect(skill?.content, name).toMatch(/^# /u)
      expect(skill?.content.length, name).toBeGreaterThan(200)
      expect(skill?.upstream, name).toBe('majidmanzarpour/threejs-game-skills')
      if (skill?.resourceBase?.kind !== 'directory') throw new Error(`${name} has no packaged base directory`)
      expect(skill.resourceBase.path.startsWith(craftRoot), name).toBe(true)
      const rendered = renderSkillContent(skill)
      expect(rendered).toContain(`Base directory for this skill: ${join(craftRoot, name).split(sep).join('/')}`)
      expect(rendered).toContain('<skill_instructions>')
    }
  } finally {
    await ctx.fiber.dispose()
  }
})
