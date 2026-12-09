import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import Include, { parseEntryYaml } from '@deepseek-ai/cordis-plugin-include'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import * as GameStudio from '@deepseek-ai/dsh-skill-game-studio'
import { expect, it } from 'vitest'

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
    expect(skills.map(skill => skill.name).sort()).toEqual([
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
    ])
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
