import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync, rmSync } from 'node:fs'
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
const scenes = join(assets, 'scenes')

/** The scene the packaged library ships, which is also the snapshot the path contract covers. */
const SHIPPED = { id: 'dsh-scene-laas', upstream: 'Braffolk/fable5-world-demo', commit: 'fd75fdb718996908aad3d22b59dfa297dc94298d' }

/** One manifest row, as a scene library packages it. */
interface Row {
  id: string
  description: string
  upstream: string
  commit: string
  license: string
  entryCommand: string
  installCommand: string
  showcaseCommand: string
  showcaseUrl: string
  toolchain: Record<string, string>
  referenceMaterial: string[]
}

const ALPHA: Row = {
  id: 'dsh-scene-alpha',
  description: 'Reuse the alpha showcase world: copy it into the workspace and open its loopback page.',
  upstream: 'example/alpha',
  commit: 'a'.repeat(40),
  license: 'LICENSE',
  entryCommand: 'cp -R "<scene>" ./alpha',
  installCommand: 'npm install',
  showcaseCommand: 'npm run dev',
  showcaseUrl: 'http://localhost:5173/',
  toolchain: { three: '0.184.0', vite: '6.0.0' },
  referenceMaterial: ['shots/boot.png'],
}

const BETA: Row = {
  id: 'dsh-scene-beta',
  description: 'Study the beta showcase world: its passes, phase order and verification battery.',
  upstream: 'example/beta',
  commit: 'b'.repeat(40),
  license: 'LICENSE',
  entryCommand: 'cp -R "<scene>" ./beta',
  installCommand: 'pnpm install',
  showcaseCommand: 'npm run serve',
  showcaseUrl: 'https://127.0.0.1:4173/',
  toolchain: { three: '0.184.0' },
  referenceMaterial: ['reference/frame-01.png'],
}

/** Instruction body with the frontmatter block removed, as the provider reports it. */
async function bodyOf(path: string): Promise<string> {
  const raw = await readFile(path, 'utf8')
  return raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/u, '').trim()
}

/**
 * Copy the packaged entries into a temporary root with an empty scene library.
 *
 * The shipped scene snapshot is 175 MB, so a test that edits the manifest starts from the router and the
 * reconstruction skill and ships the scene directories it needs; only the shipped-catalog tests read the
 * packaged library.
 */
async function relocatedAssets(prefix: string): Promise<{ root: string; scenes: string }> {
  const root = await mkdtemp(join(tmpdir(), prefix))
  const entries = (await readdir(assets, { withFileTypes: true })).filter(entry => entry.isDirectory() && entry.name !== 'scenes')
  for (const entry of entries) await cp(join(assets, entry.name), join(root, entry.name), { recursive: true })
  await mkdir(join(root, 'scenes'), { recursive: true })
  await writeFile(join(root, 'scenes', 'manifest.json'), '{\n  "scenes": []\n}\n')
  return { root, scenes: join(root, 'scenes') }
}

/** Write one manifest document holding the given rows. */
async function writeManifest(sceneRoot: string, rows: readonly unknown[]): Promise<void> {
  await writeFile(join(sceneRoot, 'manifest.json'), `${JSON.stringify({ scenes: rows }, null, 2)}\n`)
}

/** Ship one scene directory with the files its row names. */
async function shipScene(sceneRoot: string, row: Row): Promise<void> {
  await mkdir(join(sceneRoot, row.id, 'shots'), { recursive: true })
  await mkdir(join(sceneRoot, row.id, 'reference'), { recursive: true })
  await writeFile(join(sceneRoot, row.id, row.license), 'Upstream license notice.\n')
  for (const material of row.referenceMaterial) {
    await mkdir(join(sceneRoot, row.id, material, '..'), { recursive: true })
    await writeFile(join(sceneRoot, row.id, material), 'frame\n')
  }
}

/** Ship two manifest rows and their directories. */
async function shipTwoScenes(sceneRoot: string): Promise<void> {
  await shipScene(sceneRoot, ALPHA)
  await shipScene(sceneRoot, BETA)
  await writeManifest(sceneRoot, [ALPHA, BETA])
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

/** Provider names in registration order, which is the manifest order. */
async function registeredProviders(ctx: Context, plugin: () => unknown): Promise<string[]> {
  const order: string[] = []
  const spy = vi.spyOn(ctx.skills, 'registerProvider')
  await plugin()
  for (const [create] of spy.mock.calls) {
    order.push(create({ signal: new AbortController().signal, invalidate: () => {} }).name)
  }
  return order
}

describe('bundled threejs skill family', () => {
  it('lists exactly one router entry with this project\'s own attribution', async () => {
    const ctx = new Context()
    try {
      await ctx.plugin(SkillRegistry)
      await ctx.plugin(SkillThreejs)
      const catalog = await ctx.skills.list()
      const routerEntry = catalog.find(skill => skill.name === 'dsh-threejs')
      expect(routerEntry).toBeDefined()
      const skill = routerEntry!
      expect(skill).toMatchObject({
        source: 'bundled',
        provider: 'dsh-threejs',
        invocation: { modelInvocable: true, userInvocable: true },
      })
      expect(skill.upstream).toBeUndefined()
      expect(skill.description.length).toBeGreaterThan(0)
      expect(skill.description.length).toBeLessThanOrEqual(500)
      expect(skill.resourceBase).toEqual({ kind: 'directory', path: router.split(sep).join('/') })
    } finally { await ctx.fiber.dispose() }
  })

  it('loads the router body with a base directory inside the package', async () => {
    const ctx = new Context()
    try {
      await ctx.plugin(SkillRegistry)
      const fiber = await ctx.plugin(SkillThreejs)
      const loaded = await ctx.skills.get('dsh-threejs')
      expect(loaded?.content).toBe(await bodyOf(join(router, 'SKILL.md')))
      const base = loaded?.resourceBase
      expect(base).toEqual({ kind: 'directory', path: router.split(sep).join('/') })
      expect(base?.kind === 'directory' && base.path.startsWith(fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/u, ''))).toBe(true)
      expect(loaded?.content).toContain('## Skill base directory')
      await fiber.dispose()
      expect(await ctx.skills.list()).toEqual([])
    } finally { await ctx.fiber.dispose() }
  })

  it('routes each entry by description: scene reuse, procedural world building, technique study', async () => {
    const ctx = new Context()
    try {
      await ctx.plugin(SkillRegistry)
      await ctx.plugin(SkillThreejs)
      const routerSkill = (await ctx.skills.list()).find(skill => skill.name === 'dsh-threejs')
      const description = routerSkill!.description
      expect(description).toMatch(/reus/iu)
      expect(description).toMatch(/procedural|world/iu)
      expect(description).toMatch(/stud/iu)
      expect(description).toMatch(/three\.js/iu)
    } finally { await ctx.fiber.dispose() }
  })

  it('keeps every path the router cites inside the package', async () => {
    const body = await bodyOf(join(router, 'SKILL.md'))
    const cited = [...body.matchAll(/\]\(([^)#\s]+)\)|`(references\/[^`]+)`/gu)]
      .map(match => match[1] ?? match[2])
      .filter((path): path is string => typeof path === 'string' && !/^https?:/u.test(path))
    expect(cited.length).toBeGreaterThan(0)
    for (const path of new Set(cited)) {
      expect(existsSync(join(router, path)), `${path} resolves under the router base directory`).toBe(true)
    }
  })

  it('publishes the shipped scene entry, the reconstruction entry and the router, and nothing else', async () => {
    const ctx = new Context()
    try {
      await ctx.plugin(SkillRegistry)
      await ctx.plugin(SkillThreejs)
      expect((await ctx.skills.list()).map(skill => skill.name))
        .toEqual(['dsh-img2threejs', SHIPPED.id, 'dsh-threejs'])
      expect((await ctx.skills.snapshot()).complete).toBe(true)
    } finally { await ctx.fiber.dispose() }
  })

  it('publishes one entry per manifest row in manifest order', async () => {
    const { root, scenes: sceneRoot } = await relocatedAssets('dsh-threejs-scenes-')
    try {
      await shipTwoScenes(sceneRoot)
      const ctx = new Context()
      try {
        await ctx.plugin(SkillRegistry)
        const order = await registeredProviders(ctx, () => ctx.plugin(SkillThreejs, { assetRoot: root }))
        expect(order).toEqual(['dsh-threejs', 'dsh-img2threejs', ALPHA.id, BETA.id])
        const catalog = await ctx.skills.list()
        expect(catalog.map(skill => skill.name))
          .toEqual(['dsh-img2threejs', 'dsh-scene-alpha', 'dsh-scene-beta', 'dsh-threejs'])
        for (const row of [ALPHA, BETA]) {
          const entry = catalog.find(skill => skill.name === row.id)
          expect(entry).toMatchObject({ source: 'bundled', provider: row.id, upstream: row.upstream })
          expect(entry?.resourceBase).toEqual({ kind: 'directory', path: join(sceneRoot, row.id).split(sep).join('/') })
          expect(entry?.description).toBe(row.description)
        }
      } finally { await ctx.fiber.dispose() }
    } finally { await rm(root, { recursive: true, force: true }) }
  })

  it('loads a scene body naming its own upstream, commit, toolchain and reference material', async () => {
    const { root, scenes: sceneRoot } = await relocatedAssets('dsh-threejs-scene-body-')
    try {
      await shipTwoScenes(sceneRoot)
      const ctx = new Context()
      try {
        await ctx.plugin(SkillRegistry)
        await ctx.plugin(SkillThreejs, { assetRoot: root })
        const loaded = await ctx.skills.get(ALPHA.id)
        const base = join(sceneRoot, ALPHA.id).split(sep).join('/')
        expect(loaded?.content).toContain(ALPHA.upstream)
        expect(loaded?.content).toContain(ALPHA.commit)
        expect(loaded?.content).toContain(`${base}/${ALPHA.referenceMaterial[0]}`)
        expect(loaded?.content).toContain('`three` 0.184.0')
        expect(loaded?.content).toContain(`${ALPHA.installCommand} "three@0.184.0"`)
        expect(loaded?.content).toContain(`cp -R "${base}" ./alpha`)
        expect(loaded?.content).toContain(ALPHA.showcaseCommand)
        expect(loaded?.content).toContain(ALPHA.showcaseUrl)
        expect(loaded?.content).not.toContain(BETA.commit)
        expect(loaded?.content).not.toContain(BETA.showcaseUrl)
      } finally { await ctx.fiber.dispose() }
    } finally { await rm(root, { recursive: true, force: true }) }
  })

  it('states the display chain in order, with the material page first and the open step last', async () => {
    const { root, scenes: sceneRoot } = await relocatedAssets('dsh-threejs-display-')
    try {
      await shipTwoScenes(sceneRoot)
      const ctx = new Context()
      try {
        await ctx.plugin(SkillRegistry)
        await ctx.plugin(SkillThreejs, { assetRoot: root })
        const body = (await ctx.skills.get(ALPHA.id))?.content ?? ''
        const headings = [
          '## Inspect it without running anything',
          '## Display it in the workspace',
          '## If a toolchain package is missing',
          '## The browser requirement',
        ]
        const positions = headings.map(heading => body.indexOf(heading))
        expect(positions.every(position => position >= 0), 'every section heading is present').toBe(true)
        expect([...positions].sort((left, right) => left - right), 'the material page comes before the run').toEqual(positions)
        const base = join(sceneRoot, ALPHA.id).split(sep).join('/')
        const steps = [
          `cp -R "${base}" ./alpha`,
          ALPHA.installCommand,
          ALPHA.showcaseCommand,
          ALPHA.showcaseUrl,
          'right-Sidebar Browser',
        ]
        const stepPositions = steps.map(step => body.indexOf(step))
        expect(stepPositions.every(position => position >= 0), 'every step is present').toBe(true)
        expect([...stepPositions].sort((left, right) => left - right), 'the steps are in copy, install, serve, open order').toEqual(stepPositions)
        expect(body).toContain('npm install "three@0.184.0"')
        expect(body).toContain('npm install "vite@6.0.0"')
        expect(body).toContain('never skip a step')
        expect(body).toContain('Chromium with WebGPU')
        expect(body).toContain('read-only')
        expect(body).toContain('environment gate')
        expect(body).toContain('software adapter')
        expect(body).toContain('run record')
        expect(body).toContain('stops at its missing command or package')

        const beta = (await ctx.skills.get(BETA.id))?.content ?? ''
        expect(beta).toContain('pnpm install "three@0.184.0"')
        expect(beta).toContain(BETA.showcaseUrl)
        expect(beta).not.toContain(ALPHA.showcaseUrl)
      } finally { await ctx.fiber.dispose() }
    } finally { await rm(root, { recursive: true, force: true }) }
  })

  it('refuses a manifest that disagrees with the shipped scene directories, naming it', async () => {
    const { root, scenes: sceneRoot } = await relocatedAssets('dsh-threejs-manifest-')
    try {
      await shipTwoScenes(sceneRoot)
      await mkdir(join(sceneRoot, 'dsh-scene-orphan'))
      expect(() => { SkillThreejs.apply(new Context(), { assetRoot: root }) })
        .toThrow(/has no manifest row/u)
      rmSync(join(sceneRoot, 'dsh-scene-orphan'), { recursive: true })
    } finally { await rm(root, { recursive: true, force: true }) }
  })

  it('refuses a row whose directory, license or pinned commit is missing, naming the field', async () => {
    const cases: { row: unknown; failure: RegExp }[] = [
      { row: { ...ALPHA, commit: undefined }, failure: /scene "dsh-scene-alpha" has no "commit"/u },
      { row: { ...ALPHA, commit: 'abc123' }, failure: /field "commit" must be a full lowercase commit SHA/u },
      { row: { ...ALPHA, license: 'LICENSE-MISSING' }, failure: /scene "dsh-scene-alpha" license file .*LICENSE-MISSING is missing/u },
      { row: { ...ALPHA, id: 'dsh-scene-absent' }, failure: /scene "dsh-scene-absent" names directory .*dsh-scene-absent, which is not shipped/u },
      { row: { ...ALPHA, showcaseCommand: '' }, failure: /has no "showcaseCommand"/u },
      { row: { ...ALPHA, installCommand: '' }, failure: /has no "installCommand"/u },
      { row: { ...ALPHA, showcaseUrl: undefined }, failure: /has no "showcaseUrl"/u },
      { row: { ...ALPHA, showcaseUrl: '' }, failure: /has no "showcaseUrl"/u },
      { row: { ...ALPHA, showcaseUrl: 'http://example.com:5173/' }, failure: /"showcaseUrl" must be an http\(s\) loopback address/u },
      { row: { ...ALPHA, showcaseUrl: 'file:///tmp/showcase.html' }, failure: /"showcaseUrl" must be an http\(s\) loopback address/u },
      { row: { ...ALPHA, showcaseUrl: 'not a url' }, failure: /"showcaseUrl" must be an http\(s\) loopback address/u },
      { row: { ...ALPHA, toolchain: {} }, failure: /declares an empty "toolchain"/u },
      { row: { ...ALPHA, referenceMaterial: ['shots/absent.png'] }, failure: /reference material .*shots\/absent\.png is missing/u },
      { row: { ...ALPHA, referenceMaterial: ['../escape.png'] }, failure: /must stay inside the scene directory/u },
      { row: { ...ALPHA, palette: 'blue' }, failure: /declares unknown field "palette"/u },
    ]
    for (const { row, failure } of cases) {
      const { root, scenes: sceneRoot } = await relocatedAssets('dsh-threejs-row-')
      try {
        await shipTwoScenes(sceneRoot)
        await writeManifest(sceneRoot, [row, BETA])
        expect(() => { SkillThreejs.apply(new Context(), { assetRoot: root }) }).toThrow(failure)
      } finally { await rm(root, { recursive: true, force: true }) }
    }
  })

  it('fails the plugin load itself when the manifest disagrees, before any entry is registered', async () => {
    const { root, scenes: sceneRoot } = await relocatedAssets('dsh-threejs-load-')
    try {
      await shipTwoScenes(sceneRoot)
      await mkdir(join(sceneRoot, 'dsh-scene-orphan'))
      const ctx = new Context()
      try {
        await ctx.plugin(SkillRegistry)
        await expect(ctx.plugin(SkillThreejs, { assetRoot: root })).rejects.toThrow(/has no manifest row/u)
        expect(await ctx.skills.list()).toEqual([])
      } finally { await ctx.fiber.dispose() }
    } finally { await rm(root, { recursive: true, force: true }) }
  })

  it('refuses a row that is not a JSON object and a field that is not a string', async () => {
    const cases: { row: unknown; failure: RegExp }[] = [
      { row: ['not', 'a', 'row'], failure: /row 1 must be a JSON object/u },
      { row: { ...ALPHA, id: 42 }, failure: /row 1 has no "id"/u },
      { row: { ...ALPHA, upstream: 42 }, failure: /has no "upstream"/u },
      { row: { ...ALPHA, installCommand: 42 }, failure: /has no "installCommand"/u },
      { row: { ...ALPHA, showcaseUrl: 42 }, failure: /has no "showcaseUrl"/u },
      { row: { ...ALPHA, id: 'Not_Kebab' }, failure: /is not a kebab-case skill name/u },
      { row: { ...ALPHA, toolchain: 'three' }, failure: /has no "toolchain" mapping/u },
      { row: { ...ALPHA, toolchain: { three: 184 } }, failure: /toolchain entry "three" must be a version string/u },
      { row: { ...ALPHA, referenceMaterial: 'shots/boot.png' }, failure: /has no "referenceMaterial" list/u },
      { row: { ...ALPHA, referenceMaterial: [42] }, failure: /"referenceMaterial" must hold relative paths/u },
      { row: { ...ALPHA, license: '/etc/passwd' }, failure: /license file "\/etc\/passwd" must stay inside the scene directory/u },
    ]
    for (const { row, failure } of cases) {
      const { root, scenes: sceneRoot } = await relocatedAssets('dsh-threejs-row-shape-')
      try {
        await shipTwoScenes(sceneRoot)
        await writeManifest(sceneRoot, [row, BETA])
        expect(() => { SkillThreejs.apply(new Context(), { assetRoot: root }) }).toThrow(failure)
      } finally { await rm(root, { recursive: true, force: true }) }
    }
  })

  it('refuses a stray file beside the scene directories', async () => {
    const { root, scenes: sceneRoot } = await relocatedAssets('dsh-threejs-stray-')
    try {
      await shipTwoScenes(sceneRoot)
      await writeFile(join(sceneRoot, 'notes.md'), 'stray' + '\n')
      expect(() => { SkillThreejs.apply(new Context(), { assetRoot: root }) })
        .toThrow(/notes\.md is neither the manifest nor a scene directory/u)
    } finally { await rm(root, { recursive: true, force: true }) }
  })

  it('refuses a duplicate scene id or an unknown manifest field, naming the id', async () => {
    const { root, scenes: sceneRoot } = await relocatedAssets('dsh-threejs-duplicate-')
    try {
      await shipTwoScenes(sceneRoot)
      await writeManifest(sceneRoot, [ALPHA, { ...ALPHA }])
      expect(() => { SkillThreejs.apply(new Context(), { assetRoot: root }) })
        .toThrow(/scene id "dsh-scene-alpha" appears more than once/u)

      await writeManifest(sceneRoot, [ALPHA, BETA])
      await writeFile(join(sceneRoot, 'manifest.json'), JSON.stringify({ scenes: [ALPHA, BETA], version: 2 }))
      expect(() => { SkillThreejs.apply(new Context(), { assetRoot: root }) })
        .toThrow(/declares unknown field "version"/u)

      await writeFile(join(sceneRoot, 'manifest.json'), '{"scenes": {}}')
      expect(() => { SkillThreejs.apply(new Context(), { assetRoot: root }) })
        .toThrow(/must declare a "scenes" array/u)

      await writeFile(join(sceneRoot, 'manifest.json'), '[]')
      expect(() => { SkillThreejs.apply(new Context(), { assetRoot: root }) })
        .toThrow(/must be a JSON object/u)

      await writeFile(join(sceneRoot, 'manifest.json'), 'not json')
      expect(() => { SkillThreejs.apply(new Context(), { assetRoot: root }) })
        .toThrow(/is not valid JSON/u)

      await rm(join(sceneRoot, 'manifest.json'))
      expect(() => { SkillThreejs.apply(new Context(), { assetRoot: root }) })
        .toThrow(/manifest\.json cannot be read/u)
    } finally { await rm(root, { recursive: true, force: true }) }
  })

  it('refuses a scene id that would shadow an entry this package publishes', async () => {
    const { root, scenes: sceneRoot } = await relocatedAssets('dsh-threejs-shadow-')
    try {
      await shipTwoScenes(sceneRoot)
      await mkdir(join(sceneRoot, 'dsh-threejs', 'reference'), { recursive: true })
      await writeFile(join(sceneRoot, 'dsh-threejs', 'LICENSE'), 'notice\n')
      await writeFile(join(sceneRoot, 'dsh-threejs', 'reference', 'frame.png'), 'frame\n')
      await writeManifest(sceneRoot, [{ ...ALPHA, id: 'dsh-threejs', referenceMaterial: ['reference/frame.png'] }, BETA])
      expect(() => { SkillThreejs.apply(new Context(), { assetRoot: root }) })
        .toThrow(/scene id "dsh-threejs" collides with another entry this package publishes/u)
    } finally { await rm(root, { recursive: true, force: true }) }
  })

  it('leaves every row idle in a composition with no skill registry', async () => {
    const ctx = new Context()
    try {
      const fiber = await ctx.plugin(SkillThreejs)
      expect(ctx.get('skills')).toBeUndefined()
      await fiber.dispose()
    } finally { await ctx.fiber.dispose() }
  })

  it('removes every registration when the plugin is disposed', async () => {
    const { root, scenes: sceneRoot } = await relocatedAssets('dsh-threejs-dispose-')
    try {
      await shipTwoScenes(sceneRoot)
      const ctx = new Context()
      try {
        await ctx.plugin(SkillRegistry)
        const fiber = await ctx.plugin(SkillThreejs, { assetRoot: root })
        expect((await ctx.skills.list()).map(skill => skill.name))
          .toEqual(['dsh-img2threejs', 'dsh-scene-alpha', 'dsh-scene-beta', 'dsh-threejs'])
        await fiber.dispose()
        expect(await ctx.skills.list()).toEqual([])
        expect((await ctx.skills.snapshot()).complete).toBe(true)
      } finally { await ctx.fiber.dispose() }
    } finally { await rm(root, { recursive: true, force: true }) }
  })

  it('rejects a relative asset root before registration', async () => {
    const ctx = new Context()
    try {
      await ctx.plugin(SkillRegistry)
      expect(() => { SkillThreejs.apply(ctx, { assetRoot: 'assets' }) }).toThrow('absolute directory')
      expect(await ctx.skills.list()).toEqual([])
    } finally { await ctx.fiber.dispose() }
  })

  it('loads relocated router resources through a real cordis.yml composition', async () => {
    const externalRoot = await mkdtemp(join(tmpdir(), 'dsh-threejs-relocated-'))
    const { root } = await relocatedAssets('dsh-threejs-skills-')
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
      expect((await ctx.skills.list()).map(skill => skill.name)).toEqual(['dsh-img2threejs', 'dsh-threejs'])
      expect((await ctx.skills.get('dsh-threejs'))?.resourceBase)
        .toEqual({ kind: 'directory', path: join(external, 'dsh-threejs').split(sep).join('/') })
      expect((await ctx.skills.get('dsh-threejs'))?.content)
        .toBe(await bodyOf(join(external, 'dsh-threejs', 'SKILL.md')))
    } finally {
      await ctx.fiber.dispose()
      await rm(root, { recursive: true, force: true })
      await rm(externalRoot, { recursive: true, force: true })
    }
  })

  it('omits a missing or invalid router body from a complete catalog and reports it once', async () => {
    const { root } = await relocatedAssets('dsh-threejs-invalid-')
    const skill = join(root, 'dsh-threejs', 'SKILL.md')
    const ctx = new Context()
    try {
      const warnings = captureWarnings(ctx)
      await ctx.plugin(SkillRegistry)
      const registerProvider = vi.spyOn(ctx.skills, 'registerProvider')
      const fiber = await ctx.plugin(SkillThreejs, { assetRoot: root })
      const control = { signal: new AbortController().signal, invalidate: () => {} }
      const routerProvider: SkillProvider = registerProvider.mock.calls[0]![0](control)
      const original = await readFile(skill, 'utf8')

      await ctx.skills.list()
      await rm(skill)
      expect(await ctx.skills.get('dsh-threejs')).toBeUndefined()
      expect((await ctx.skills.snapshot()).skills.map(entry => entry.name)).not.toContain('dsh-threejs')
      expect(warnings).toEqual([expect.stringMatching(/^skill-threejs: skill "dsh-threejs" is unavailable: Error: ENOENT.*SKILL\.md/u)])
      await observe(routerProvider)
      expect(warnings).toHaveLength(1)

      await writeFile(skill, '---\nname: other\ndescription: 描述\n---\n# Instructions\n')
      expect((await observe(routerProvider)).candidates).toEqual([])
      expect(warnings.at(-1)).toContain('declares name "other", expected "dsh-threejs"')

      await writeFile(skill, original)
      expect((await observe(routerProvider)).candidates.map(entry => entry.name)).toEqual(['dsh-threejs'])
      await fiber.dispose()
    } finally {
      await ctx.fiber.dispose()
      await rm(root, { recursive: true, force: true })
    }
  })

  it('keeps the packaged asset tree in step with the manifest and the router', async () => {
    const assetDirs = (await readdir(assets, { withFileTypes: true })).filter(entry => entry.isDirectory()).map(entry => entry.name)
    expect(assetDirs.sort()).toEqual(['dsh-img2threejs', 'dsh-threejs', 'scenes'])
    const manifest = JSON.parse(await readFile(join(scenes, 'manifest.json'), 'utf8')) as { scenes: unknown[] }
    expect(Array.isArray(manifest.scenes)).toBe(true)
    const sceneDirs = (await readdir(scenes, { withFileTypes: true })).filter(entry => entry.isDirectory()).map(entry => entry.name)
    expect((manifest.scenes as { id: string }[]).map(row => row.id)).toEqual(sceneDirs)
    const raw = await readFile(join(router, 'SKILL.md'), 'utf8')
    expect(raw.startsWith('---\n')).toBe(true)
    expect(raw).toContain('name: dsh-threejs\n')
  })

  it('lists the shipped scene once with the scene repository attribution and its own base directory', async () => {
    const ctx = new Context()
    try {
      await ctx.plugin(SkillRegistry)
      await ctx.plugin(SkillThreejs)
      const catalog = await ctx.skills.list()
      expect(catalog.filter(skill => skill.name === SHIPPED.id)).toHaveLength(1)
      const entry = catalog.find(skill => skill.name === SHIPPED.id)
      expect(entry).toMatchObject({ source: 'bundled', provider: SHIPPED.id, upstream: SHIPPED.upstream })
      const base = join(scenes, SHIPPED.id).split(sep).join('/')
      expect(entry?.resourceBase).toEqual({ kind: 'directory', path: base })
      expect(existsSync(join(scenes, SHIPPED.id))).toBe(true)
    } finally { await ctx.fiber.dispose() }
  })

  it('loads the shipped scene body naming its upstream, pinned commit, license, commands and material', async () => {
    const ctx = new Context()
    try {
      await ctx.plugin(SkillRegistry)
      await ctx.plugin(SkillThreejs)
      const loaded = await ctx.skills.get(SHIPPED.id)
      const base = join(scenes, SHIPPED.id).split(sep).join('/')
      expect(loaded?.content).toContain(SHIPPED.upstream)
      expect(loaded?.content).toContain(SHIPPED.commit)
      expect(loaded?.content).toContain(`${base}/LICENSE`)
      expect(loaded?.content).toContain(`cp -R "${base}" ./laas`)
      expect(loaded?.content).toContain('npm install "three@0.184.0"')
      expect(loaded?.content).toContain('npm run dev')
      expect(loaded?.content).toContain('http://localhost:5173/')
      expect(loaded?.content).toContain('right-Sidebar Browser')
      expect(loaded?.content).toContain('`three` 0.184.0')
      expect(loaded?.content).toContain('WebGPU')
      expect(loaded?.content).toContain('environment gate')
      expect(loaded?.content).not.toContain('$WORKSPACE')
    } finally { await ctx.fiber.dispose() }
  })

  it('resolves every path the shipped scene entry cites inside the package', async () => {
    const ctx = new Context()
    try {
      await ctx.plugin(SkillRegistry)
      await ctx.plugin(SkillThreejs)
      const base = join(scenes, SHIPPED.id).split(sep).join('/')
      const body = (await ctx.skills.get(SHIPPED.id))?.content ?? ''
      const cited = [...body.matchAll(new RegExp(`\`${base}/([^\`]+)\``, 'gu'))]
        .map(match => match[1])
        .filter((path): path is string => path !== undefined)
      expect(cited.length).toBeGreaterThan(0)
      for (const path of new Set(cited)) {
        expect(existsSync(join(scenes, SHIPPED.id, path)), `${path} resolves under the scene base directory`).toBe(true)
      }
    } finally { await ctx.fiber.dispose() }
  })

  it('ships the upstream tree, its tooling, notes, brief, reference frames and gate screenshots', async () => {
    const directory = join(scenes, SHIPPED.id)
    for (const path of [
      'src',
      'tools',
      'STATUS.md',
      'PROJECT_LAAS_v2.md',
      'docs',
      'reference',
      'shots',
      'LICENSE',
    ]) {
      expect(existsSync(join(directory, path)), `${path} ships in the snapshot`).toBe(true)
    }
    const shots = (await readdir(join(directory, 'shots'), { withFileTypes: true }))
      .filter(entry => entry.isDirectory())
      .map(entry => entry.name)
    expect(shots.length).toBeGreaterThan(0)
    for (const phase of shots) {
      const screenshots = (await readdir(join(directory, 'shots', phase))).filter(name => name.endsWith('.png'))
      expect(screenshots.length, `shots/${phase} carries gate screenshots`).toBeGreaterThan(0)
    }
    const license = await readFile(join(directory, 'LICENSE'), 'utf8')
    expect(license).toContain('MIT License')
    expect(license).toContain('Remi Sebastian Kits')
  })

  it('records the excluded upstream-only trees and names the same commit and license as the manifest row', async () => {
    const directory = join(scenes, SHIPPED.id)
    const manifest = JSON.parse(await readFile(join(scenes, 'manifest.json'), 'utf8')) as {
      scenes: {
        id: string
        upstream: string
        commit: string
        license: string
        entryCommand: string
        installCommand: string
        showcaseCommand: string
        showcaseUrl: string
        toolchain: Record<string, string>
        referenceMaterial: string[]
      }[]
    }
    const row = manifest.scenes.find(scene => scene.id === SHIPPED.id)
    expect(row).toMatchObject({ upstream: SHIPPED.upstream, commit: SHIPPED.commit, license: 'LICENSE' })
    expect(row?.entryCommand).toContain('<scene>')
    expect(row?.installCommand.length).toBeGreaterThan(0)
    expect(row?.showcaseCommand.length).toBeGreaterThan(0)
    expect(row?.showcaseUrl).toBe('http://localhost:5173/')
    expect(Object.keys(row?.toolchain ?? {})).toContain('three')
    expect(row?.referenceMaterial.length).toBeGreaterThan(0)

    const record = await readFile(join(directory, 'SNAPSHOT.md'), 'utf8')
    expect(record).toContain(SHIPPED.commit)
    expect(record).toContain(SHIPPED.upstream)
    expect(record).toContain('## The exclusion rule')
    for (const excluded of ['node_modules/', 'dist/', '.github/']) {
      expect(record).toContain(excluded)
      expect(existsSync(join(directory, excluded))).toBe(false)
    }
  })
})
