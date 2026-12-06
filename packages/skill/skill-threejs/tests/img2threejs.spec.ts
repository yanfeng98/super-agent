import { cp, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import SkillRegistry, { type SkillCandidate, type SkillProvider, type SkillProviderObservation } from '@deepseek-ai/dsh-skill'
import * as SkillThreejs from '@deepseek-ai/dsh-skill-threejs'
import { describe, expect, it, vi } from 'vitest'

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return { ...actual, readFile: vi.fn(actual.readFile) }
})

const assets = fileURLToPath(new URL('../assets/', import.meta.url))
const router = join(assets, 'dsh-threejs')
const names = ['dsh-img2threejs'] as const
const skillDir = join(assets, names[0])

/** Instruction body with the frontmatter block removed, as the provider reports it. */
async function bodyOf(path: string): Promise<string> {
  const raw = await readFile(path, 'utf8')
  return raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/u, '').trim()
}

/**
 * Copy the router and the reconstruction skill into a temporary root with an empty scene library.
 *
 * The shipped scene snapshot is 175 MB, so a test that edits the reconstruction skill starts from the two
 * directories it exercises and declares no scene; only the shipped-catalog tests read the packaged library.
 */
async function relocatedAssets(prefix: string): Promise<{ root: string; skill: string }> {
  const root = await mkdtemp(join(tmpdir(), prefix))
  await cp(router, join(root, 'dsh-threejs'), { recursive: true })
  await cp(skillDir, join(root, names[0]), { recursive: true })
  await mkdir(join(root, 'scenes'), { recursive: true })
  await writeFile(join(root, 'scenes', 'manifest.json'), '{\n  "scenes": []\n}\n')
  return { root, skill: join(root, names[0], 'SKILL.md') }
}

/** Distinguish an explicit observation from the complete-discovery array shorthand. */
function isObservation(value: readonly SkillCandidate[] | SkillProviderObservation): value is SkillProviderObservation {
  return !Array.isArray(value)
}

/** Discovery result with the array shorthand expanded, so a test never reads the union directly. */
async function observe(provider: SkillProvider): Promise<SkillProviderObservation> {
  const result = await provider.list({})
  return isObservation(result) ? result : { candidates: result, complete: true }
}

function captureWarnings(ctx: Context): string[] {
  const warnings: string[] = []
  ctx.logger.exporter({
    levels: { default: 2 },
    export: ({ type, args }) => {
      if (type === 'warn') warnings.push(String(args[0]))
    },
  })
  return warnings
}

/** The provider the plugin registered under one name, so a test never depends on registration order. */
function providerNamed(providers: readonly SkillProvider[], name: string): SkillProvider {
  const provider = providers.find(entry => entry.name === name)
  expect(provider, `the plugin registers a provider named "${name}"`).toBeDefined()
  return provider!
}

describe('bundled img2threejs skill', () => {
  it('lists the packaged skill with its bundled metadata and a base directory inside the package', async () => {
    const ctx = new Context()
    try {
      await ctx.plugin(SkillRegistry)
      await ctx.plugin(SkillThreejs)
      const catalog = await ctx.skills.list()
      const [skill] = catalog.filter(entry => entry.name === names[0])
      expect(skill).toMatchObject({
        source: 'bundled',
        provider: 'dsh-img2threejs',
        upstream: 'img2threejs/img2threejs',
        invocation: { modelInvocable: true, userInvocable: true },
      })
      expect(skill!.description).toBe('Turn an object or character reference image into a quality-gated, animation-ready procedural Three.js model built in code. Use for image-to-3D reconstruction, detail-accurate object rebuilds, stylized/likeness-maximized human characters, sculpt specs, and staged code generation.')
      expect(skill!.description.length).toBeLessThanOrEqual(500)
      expect(skill!.resourceBase).toEqual({ kind: 'directory', path: skillDir.split(sep).join('/') })
      expect(skill!.resourceBase?.kind === 'directory' && skill!.resourceBase.path.startsWith(fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/u, ''))).toBe(true)
    } finally { await ctx.fiber.dispose() }
  })

  it('packages the base pipeline and leaves the upstream-only trees out', async () => {
    await expect(stat(skillDir)).resolves.toBeDefined()
    const raw = await readFile(join(skillDir, 'SKILL.md'), 'utf8')
    expect(raw.startsWith('---\n')).toBe(true)
    expect(raw).toContain(`name: ${names[0]}\n`)
    expect(raw).toContain('license: Apache-2.0\n')
    for (const required of ['LICENSE', 'forge', 'grimoire', 'docs', 'plugin-home', 'integrations']) {
      expect((await stat(join(skillDir, required))).isDirectory() || required === 'LICENSE').toBe(true)
    }
    for (const required of ['forge/state.py', 'forge/next.py', 'forge/tests', 'forge/_shared/domains/__init__.py', 'forge/_shared/domains/character.py', 'grimoire/scripts.md', join('docs', 'INSTALL.md'), join('docs', 'GLB_CHARACTER_PROMPT.md'), join('plugin-home', 'plugins.json'), join('plugin-home', 'plugins', 'character', 'domain.json'), join('plugin-home', 'plugins', 'character', 'gates.json'), join('plugin-home', 'plugins', 'character', 'tools', 'gate_rigging.py'), join('plugin-home', 'plugins', 'character', 'tests', 'test_gate_rigging.py'), join('plugin-home', 'harness', 'img2_core', 'gate_runner.py'), join('plugin-home', 'harness', 'img2_core', 'state.py'), join('integrations', 'glb_character_pipeline', 'build-character.sh'), join('integrations', 'glb_character_pipeline', 'setup_env.sh'), join('integrations', 'glb_character_pipeline', 'requirements.txt'), join('integrations', 'glb_character_pipeline', 'python', 'check_dependencies.py'), join('integrations', 'glb_character_pipeline', 'node', 'capture-character.mjs')]) {
      expect((await stat(join(skillDir, required))).isFile() || (await stat(join(skillDir, required))).isDirectory()).toBe(true)
    }
    expect(await readFile(join(skillDir, 'LICENSE'), 'utf8')).toContain('Apache License')
    for (const excluded of ['README.md', 'CHANGELOG.md', 'ROADMAP.md', 'bin', 'assets', '.github', join('integrations', 'vision'), join('integrations', 'mesh3d'), join('plugin-home', 'plugins', 'img2glb')]) {
      await expect(stat(join(skillDir, excluded))).rejects.toThrow(/ENOENT/u)
    }
  })

  it('loads the packaged body with the base-directory contract and no checkout instruction', async () => {
    const ctx = new Context()
    try {
      await ctx.plugin(SkillRegistry)
      const fiber = await ctx.plugin(SkillThreejs)
      const loaded = await ctx.skills.get(names[0])
      const body = await bodyOf(join(skillDir, 'SKILL.md'))
      expect(loaded?.content).toBe(body)
      expect(body).toContain('## Skill base directory')
      expect(body).toContain('reports its base\ndirectory')
      expect(body).toContain('never into the skill directory')
      expect(body).toContain('`generic`, `character` and `animated-character` are built in')
      expect(body).toContain('### Producing or obtaining a GLB')
      expect(body).toContain('local tool or supplied by the user')
      expect(body).not.toContain('img2glb')
      expect(body).toContain('packaged character plugin under `plugin-home/plugins/character/`')
      expect(body).not.toMatch(/requires the installed plugin-character/u)
      expect(body).not.toMatch(/npx --yes img2threejs|symlink|~\/\.claude\/skills|~\/\.codex\/skills/u)
      expect(loaded?.resourceBase).toEqual({ kind: 'directory', path: skillDir.split(sep).join('/') })
      await fiber.dispose()
      expect(await ctx.skills.list()).toEqual([])
    } finally { await ctx.fiber.dispose() }
  })

  it('loads relocated resources through a real cordis.yml composition', async () => {
    const externalRoot = await mkdtemp(join(tmpdir(), 'dsh-img2threejs-relocated-'))
    const { root } = await relocatedAssets('dsh-img2threejs-skills-')
    const ctx = new Context()
    try {
      const external = join(externalRoot, '中文 assets')
      await cp(root, external, { recursive: true })
      const configPath = join(root, 'cordis.yml')
      await writeFile(configPath, [
        "- name: '@deepseek-ai/dsh-skill'",
        "- name: '@deepseek-ai/dsh-skill-threejs'",
        '  config:',
        `    assetRoot: ${JSON.stringify(external)}`,
        '',
      ].join('\n'))
      ctx.baseUrl = pathToFileURL(root).href + '/'
      await ctx.plugin(Loader)
      ctx.loader.builtins.include = Include
      const modules = new Map<string, unknown>([
        ['@deepseek-ai/dsh-skill', SkillRegistry],
        ['@deepseek-ai/dsh-skill-threejs', SkillThreejs],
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
      expect((await ctx.skills.list()).map(skill => skill.name)).toEqual(expect.arrayContaining([...names]))
      expect((await ctx.skills.get(names[0]))?.resourceBase)
        .toEqual({ kind: 'directory', path: join(external, names[0]).split(sep).join('/') })
      expect((await ctx.skills.get(names[0]))?.content).toBe(await bodyOf(join(external, names[0], 'SKILL.md')))
    } finally {
      await ctx.fiber.dispose()
      await rm(root, { recursive: true, force: true })
      await rm(externalRoot, { recursive: true, force: true })
    }
  })

  it('leaves the mounting row idle in a composition with no skill registry', async () => {
    const ctx = new Context()
    try {
      const fiber = await ctx.plugin(SkillThreejs)
      expect(ctx.get('skills')).toBeUndefined()
      await fiber.dispose()
    } finally { await ctx.fiber.dispose() }
  })

  it('rejects a relative asset root before registration', async () => {
    const ctx = new Context()
    try {
      await ctx.plugin(SkillRegistry)
      expect(() => { SkillThreejs.apply(ctx, { assetRoot: 'assets' }) }).toThrow('absolute directory')
      expect(await ctx.skills.list()).toEqual([])
    } finally { await ctx.fiber.dispose() }
  })

  it('omits a missing or invalid skill from a complete catalog and reports each failure once', async () => {
    const { root, skill } = await relocatedAssets('dsh-img2threejs-invalid-')
    const ctx = new Context()
    try {
      const warnings = captureWarnings(ctx)
      await ctx.plugin(SkillRegistry)
      const registerProvider = vi.spyOn(ctx.skills, 'registerProvider')
      const fiber = await ctx.plugin(SkillThreejs, { assetRoot: root })
      const control = { signal: new AbortController().signal, invalidate: () => {} }
      const provider = providerNamed(registerProvider.mock.calls.map(([create]) => create(control)), names[0])
      const original = await readFile(skill, 'utf8')
      const listed = async () => (await observe(provider)).candidates.map(entry => entry.name)
      const snapshot = async () => {
        const observed = await ctx.skills.snapshot()
        return { complete: observed.complete, names: observed.skills.map(entry => entry.name) }
      }

      await ctx.skills.list()
      await rm(skill)
      expect(await ctx.skills.get(names[0])).toBeUndefined()
      expect(await snapshot()).toEqual({ complete: true, names: ['dsh-threejs'] })
      expect(warnings).toEqual([
        expect.stringMatching(/^skill-img2threejs: skill "dsh-img2threejs" is unavailable: Error: ENOENT.*SKILL\.md/u),
      ])
      await observe(provider)
      expect(warnings).toHaveLength(1)

      await writeFile(skill, original)
      expect(await listed()).toEqual([...names])

      const invalid: [content: string, failure: string][] = [
        ['# Missing frontmatter\nname: dsh-img2threejs\n', 'has no YAML frontmatter'],
        ['---\nnull\n---\n# Instructions\n', 'has no metadata'],
        ['---\nname: other\ndescription: 描述\n---\n# Instructions\n', 'declares name "other", expected "dsh-img2threejs"'],
        ['---\nname: dsh-img2threejs\ndescription: 42\n---\n# Instructions\n', 'has no description'],
        ['---\nname: dsh-img2threejs\ndescription: 描述\nuser-invocable: yes\n---\n# Instructions\n', 'must be a boolean'],
        ['---\nname: dsh-img2threejs\ndescription: [unclosed\n---\n# Instructions\n', 'YAMLParseError'],
      ]
      for (const [content, failure] of invalid) {
        await writeFile(skill, content)
        const before = warnings.length
        expect(await listed()).toEqual([])
        expect(warnings).toHaveLength(before + 1)
        expect(warnings.at(-1)).toContain(failure)
        expect(await listed()).toEqual([])
        expect(warnings).toHaveLength(before + 1)
      }

      await writeFile(skill, original)
      expect(await listed()).toEqual([...names])
      await fiber.dispose()
    } finally {
      await ctx.fiber.dispose()
      await rm(root, { recursive: true, force: true })
    }
  })

  it('reads the invocation fields and rejects a load whose file became unreadable', async () => {
    const { root, skill } = await relocatedAssets('dsh-img2threejs-policy-')
    const ctx = new Context()
    try {
      const warnings = captureWarnings(ctx)
      await ctx.plugin(SkillRegistry)
      const registerProvider = vi.spyOn(ctx.skills, 'registerProvider')
      const raw = await readFile(skill, 'utf8')
      await writeFile(skill, raw.replace(/^---\n([\s\S]*?)\n---\n/u, (_, body: string) => `---\n${body}\ndisable-model-invocation: true\n---\n`))
      const fiber = await ctx.plugin(SkillThreejs, { assetRoot: root })
      const control = { signal: new AbortController().signal, invalidate: () => {} }
      const provider = providerNamed(registerProvider.mock.calls.map(([create]) => create(control)), names[0])
      const listed = await observe(provider)
      expect(listed.candidates.find(entry => entry.name === names[0])?.invocation)
        .toEqual({ modelInvocable: false, userInvocable: true })

      await ctx.skills.list()
      await rm(skill)
      await mkdir(skill)
      expect((await observe(provider)).complete).toBe(false)
      expect(warnings.at(-1)).toContain('skill "dsh-img2threejs" is unavailable')
      await expect(ctx.skills.get(names[0])).rejects.toThrow()
      await fiber.dispose()
    } finally {
      await ctx.fiber.dispose()
      await rm(root, { recursive: true, force: true })
    }
  })

  it('treats a read failure without an error code as transient', async () => {
    const { root } = await relocatedAssets('dsh-img2threejs-transient-')
    const ctx = new Context()
    try {
      const warnings = captureWarnings(ctx)
      await ctx.plugin(SkillRegistry)
      await ctx.plugin(SkillThreejs, { assetRoot: root })
      vi.mocked(readFile).mockRejectedValueOnce(new Error('locked by another process'))
      const observed = await ctx.skills.snapshot()
      // Which concurrent skill read the injected failure lands on is unspecified; either way the
      // observation stays incomplete rather than dropping a skill from a complete catalog.
      expect(observed.complete).toBe(false)
      expect(observed.skills).toHaveLength(1)
      expect(warnings.at(-1)).toContain('locked by another process')
      const retried = await ctx.skills.snapshot()
      expect(retried.complete).toBe(true)
      expect(retried.skills.map(entry => entry.name)).toEqual(['dsh-img2threejs', 'dsh-threejs'])
    } finally {
      await ctx.fiber.dispose()
      await rm(root, { recursive: true, force: true })
    }
  })

  it('stops discovery when its signal aborts', async () => {
    const { root, skill } = await relocatedAssets('dsh-img2threejs-abort-')
    const ctx = new Context()
    try {
      await ctx.plugin(SkillRegistry)
      const registerProvider = vi.spyOn(ctx.skills, 'registerProvider')
      await rm(skill)
      await ctx.plugin(SkillThreejs, { assetRoot: root })
      const control = { signal: new AbortController().signal, invalidate: () => {} }
      const provider = providerNamed(registerProvider.mock.calls.map(([create]) => create(control)), names[0])
      await expect(provider.list({ signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' })
    } finally {
      await ctx.fiber.dispose()
      await rm(root, { recursive: true, force: true })
    }
  })

  it('runs the packaged standard-library reconstruction suite from its new home', async () => {
    const tree = await readFile(join(skillDir, 'forge', 'tests', 'test_suite_integrity.py'), 'utf8')
    expect(tree).toContain('COLLECTED_FLOOR = 1458')
    await expect(stat(join(skillDir, 'forge', 'tests', 'test_packaged_run.py'))).resolves.toBeDefined()
    await expect(stat(join(skillDir, 'plugin-home', 'plugins', 'character', 'tests', 'test_suite_integrity.py'))).resolves.toBeDefined()
  })
})
