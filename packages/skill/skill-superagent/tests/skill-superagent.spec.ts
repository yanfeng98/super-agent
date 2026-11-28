import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import Include, { parseEntryYaml } from '@deepseek-ai/cordis-plugin-include'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import SkillRegistry, { isModelInvocable, isUserInvocable } from '@deepseek-ai/dsh-skill'
import * as SkillFileSystem from '@deepseek-ai/dsh-skill-filesystem'
import { PROFILE_TEMPLATES } from '@deepseek-ai/dsh-official-bundles'
import * as SkillSuperagent from '@deepseek-ai/dsh-skill-superagent'
import { describe, expect, it } from 'vitest'

const assets = fileURLToPath(new URL('../assets/', import.meta.url))
const names = ['eng-to-superagent'] as const
const basePatch = fileURLToPath(new URL('../../../bundle/base/cordis.patch.yml', import.meta.url))

/** Instruction body with the frontmatter block removed, as the provider reports it. */
async function bodyOf(path: string): Promise<string> {
  const raw = await readFile(path, 'utf8')
  return raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/u, '').trim()
}

describe('bundled Superagent handoff skill', () => {
  it('lists the packaged skill as user-invocable and model-hidden', async () => {
    const ctx = new Context()
    try {
      await ctx.plugin(SkillRegistry)
      await ctx.plugin(SkillSuperagent)
      const snapshot = await ctx.skills.snapshot()
      expect(snapshot.complete).toBe(true)
      expect(snapshot.skills.map(skill => skill.name)).toEqual([...names])
      const [skill] = snapshot.skills
      expect(skill).toMatchObject({
        source: 'bundled',
        provider: 'dsh-superagent',
        invocation: { modelInvocable: false, userInvocable: true },
      })
      expect(skill!.upstream).toBeUndefined()
      expect(isModelInvocable(skill!)).toBe(false)
      expect(isUserInvocable(skill!)).toBe(true)
      expect(skill!.description.length).toBeGreaterThan(0)
      expect(skill!.description.length).toBeLessThanOrEqual(500)
      expect(skill!.resourceBase).toEqual({ kind: 'directory', path: join(assets, names[0]).split(sep).join('/') })
    } finally { await ctx.fiber.dispose() }
  })

  it('keeps the packaged asset directory, frontmatter policy and provider name in step', async () => {
    const directories = (await readdir(assets, { withFileTypes: true })).filter(entry => entry.isDirectory()).map(entry => entry.name)
    expect(directories.sort()).toEqual([...names])
    const raw = await readFile(join(assets, names[0], 'SKILL.md'), 'utf8')
    expect(raw.startsWith('---\n')).toBe(true)
    expect(raw).toContain(`name: ${names[0]}\n`)
    expect(raw).toContain('disable-model-invocation: true\n')
    expect(raw).toContain('user-invocable: true\n')
    expect(await bodyOf(join(assets, names[0], 'SKILL.md'))).toContain('## Manifest format')
  })

  it('carries a retrospective\'s environment entries as source retro', async () => {
    const body = await bodyOf(join(assets, names[0], 'SKILL.md'))
    expect(body).toContain('`source: retro`')
    expect(body).toContain('A retrospective hands off environment work only')
    expect(body).toContain('Do not file product work from a retrospective')
  })

  it('writes the handoff beside the spec under docs/specs, not in temporary scratch drafts', async () => {
    const body = await bodyOf(join(assets, names[0], 'SKILL.md'))
    expect(body).toContain('`docs/specs/<feature>/superagent.yml`')
    expect(body).toContain('Do not write the manifest under `.scratch`')
    expect(body).toMatch(/Write the manifest[^\n]*docs\/specs\/<feature>\/superagent\.yml/u)
    expect(body).not.toContain('to `.scratch/<feature>/superagent.yml`')
  })

  it('loads the packaged body and removes the candidate on disposal', async () => {
    const ctx = new Context()
    try {
      await ctx.plugin(SkillRegistry)
      const fiber = await ctx.plugin(SkillSuperagent)
      const loaded = await ctx.skills.get(names[0])
      expect(loaded?.content).toBe(await bodyOf(join(assets, names[0], 'SKILL.md')))
      expect(loaded?.content).toContain('worktree_name')
      expect(loaded?.resourceBase).toEqual({ kind: 'directory', path: join(assets, names[0]).split(sep).join('/') })
      await fiber.dispose()
      expect(await ctx.skills.list()).toEqual([])
    } finally { await ctx.fiber.dispose() }
  })

  it('mounts the new provider in every base-backed shipped profile catalog', async () => {
    const parsed = parseEntryYaml(await readFile(basePatch, 'utf8'))
    if (!Array.isArray(parsed)) throw new TypeError('base patch must parse to a patch list')
    const rows = parsed.flatMap((patch): Record<string, unknown>[] =>
      typeof patch === 'object' && patch !== null ? (patch as { insert?: Record<string, unknown>[] }).insert ?? [] : [])
    const row = rows.find(row => row.id === 'skill-superagent')
    expect(row).toMatchObject({ name: '@deepseek-ai/dsh-skill-superagent' })
    expect(row?.disabled).toBeUndefined()

    for (const profile of ['web', 'headless', 'acp', 'sdk'] as const) {
      expect(PROFILE_TEMPLATES[profile]?.bundles).toContain('@deepseek-ai/dsh-base')
      const ctx = new Context()
      try {
        await ctx.plugin(SkillRegistry)
        await ctx.plugin(SkillSuperagent)
        const snapshot = await ctx.skills.snapshot()
        expect(snapshot.complete, profile).toBe(true)
        const entry = snapshot.skills.find(skill => skill.name === names[0])
        expect(entry?.invocation, profile).toEqual({ modelInvocable: false, userInvocable: true })
      } finally { await ctx.fiber.dispose() }
    }
  })

  it('loads relocated resources through a real cordis.yml composition', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-skill-superagent-skills-'))
    const ctx = new Context()
    try {
      const external = join(root, '中文 assets')
      await cp(assets, external, { recursive: true })
      const configPath = join(root, 'cordis.yml')
      await writeFile(configPath, [
        "- name: '@deepseek-ai/dsh-skill'",
        "- name: '@deepseek-ai/dsh-skill-superagent'",
        '  config:',
        `    assetRoot: ${JSON.stringify(external)}`,
        '',
      ].join('\n'))
      ctx.baseUrl = pathToFileURL(root).href + '/'
      await ctx.plugin(Loader)
      ctx.loader.builtins.include = Include
      const modules = new Map<string, unknown>([
        ['@deepseek-ai/dsh-skill', SkillRegistry],
        ['@deepseek-ai/dsh-skill-superagent', SkillSuperagent],
      ])
      ctx.loader.internal = {
        version: 'v2',
        loadCache: new Map(),
        register() { throw new Error('unexpected register') },
        getOrCreateModuleJob() { throw new Error('unexpected module job') },
        resolveSync() { throw new Error('unexpected resolution') },
        load() { throw new Error('unexpected load') },
        async import(specifier: string) {
          if (!modules.has(specifier)) throw new Error(`Unexpected Loader import: ${specifier}`)
          return modules.get(specifier)
        },
      }
      await ctx.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(configPath).href } })
      await ctx.loader.await()
      expect((await ctx.skills.list()).map(skill => skill.name)).toEqual([...names])
      expect((await ctx.skills.get(names[0]))?.resourceBase)
        .toEqual({ kind: 'directory', path: join(external, names[0]).split(sep).join('/') })
      expect((await ctx.skills.get(names[0]))?.content).toBe(await bodyOf(join(external, names[0], 'SKILL.md')))
    } finally {
      await ctx.fiber.dispose()
      await rm(root, { recursive: true, force: true })
    }
  })

  it('rejects a relative asset root before registration', async () => {
    const ctx = new Context()
    try {
      await ctx.plugin(SkillRegistry)
      expect(() => { SkillSuperagent.apply(ctx, { assetRoot: 'assets' }) }).toThrow('absolute directory')
      expect(await ctx.skills.list()).toEqual([])
    } finally { await ctx.fiber.dispose() }
  })

  it('lets a same-name project copy win the catalog entry and the loaded body', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-skill-superagent-preempt-'))
    const ctx = new Context()
    try {
      const workspace = join(root, 'workspace')
      const personal = join(workspace, '.agents', 'skills', names[0])
      await mkdir(personal, { recursive: true })
      await writeFile(join(personal, 'SKILL.md'), [
        '---',
        `name: ${names[0]}`,
        'description: Personal copy of the handoff skill',
        '---',
        '',
        'PERSONAL_COPY_BODY',
        '',
      ].join('\n'))
      await ctx.plugin(SkillRegistry)
      await ctx.plugin(SkillSuperagent)
      await ctx.plugin(SkillFileSystem, {
        dshHome: join(root, '.dsh'),
        agentsHome: join(root, '.agents'),
        watch: false,
      })
      const catalog = (await ctx.skills.list({ cwd: workspace })).filter(skill => skill.name === names[0])
      expect(catalog).toHaveLength(1)
      expect(catalog[0]).toMatchObject({ source: 'project-agents', provider: 'filesystem' })
      expect(catalog[0]!.invocation).toEqual({ modelInvocable: true, userInvocable: true })
      const loaded = await ctx.skills.get(names[0], { cwd: workspace })
      expect(loaded?.provider).toBe('filesystem')
      expect(loaded?.content).toBe('PERSONAL_COPY_BODY')
    } finally {
      await ctx.fiber.dispose()
      await rm(root, { recursive: true, force: true })
    }
  })
})
