import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { ToolArgsError } from '@deepseek-ai/dsh-tools'
import { gameStudioReference } from '../src/reference.ts'

const assets = new URL('../assets/', import.meta.url)
const signal = new AbortController().signal

it('lists every upstream area and every workflow by DSH skill', async () => {
  const listing = await gameStudioReference(assets, {}, signal)
  expect(listing).toContain('https://github.com/Donchitos/Claude-Code-Game-Studios at abc0de79d6ceb0b5d7aa693945849b3937afbe6a')
  expect(listing).toContain('Areas:')
  expect(listing).toContain('Workflows (78) by DSH skill:')
  for (const area of ['skill: 209', 'role: 49', 'hook: 18', 'rule: 14', 'genre: 74', 'studioTest: 130']) {
    expect(listing).toContain(area)
  }
  expect(listing).toContain('game-studio-content: ')
})

it('opens one workflow instruction by id', async () => {
  const body = await gameStudioReference(assets, { reference: 'workflow:setup-engine' }, signal)
  expect(body).toContain('Game Studio reference .claude/skills/setup-engine/SKILL.md (upstream ')
  expect(body).toContain('Sets up and pins the engine version')
})

it('opens an indexed file by path', async () => {
  const body = await gameStudioReference(assets, { reference: '.claude/rules/engine-code.md' }, signal)
  expect(body).toContain('Game Studio reference .claude/rules/engine-code.md')
})

it('returns headings for a long document and one section on request', async () => {
  const outline = await gameStudioReference(assets, { reference: '.claude/skills/team-combat/SKILL.md' }, signal)
  expect(outline).toContain('Select a heading title with the section parameter.')
  expect(outline).toContain('- Team Composition')
  const section = await gameStudioReference(assets,
    { reference: '.claude/skills/team-combat/SKILL.md', section: 'Team Composition' }, signal)
  expect(section).toContain('## Team Composition')
})

it('refuses an unknown reference and a section without one', async () => {
  await expect(gameStudioReference(assets, { reference: 'workflow:no-such-command' }, signal))
    .rejects.toThrow(ToolArgsError)
  await expect(gameStudioReference(assets, { reference: '../package.json' }, signal))
    .rejects.toThrow(ToolArgsError)
  await expect(gameStudioReference(assets, { section: 'Team Combat' }, signal))
    .rejects.toThrow(ToolArgsError)
})

it('keeps the generated catalog in sync with the extracted tree', () => {
  execFileSync(process.execPath,
    [fileURLToPath(new URL('../scripts/generate-upstream-catalog.mjs', import.meta.url)), '--check'])
})

it('points every skill at workflows that exist and belong to it', async () => {
  const catalog = JSON.parse(await readFile(new URL('../assets/upstream-tree.catalog.json', import.meta.url), 'utf8')) as {
    workflows: { id: string; path: string; dshSkill: string }[]
  }
  const bySkill = new Map(catalog.workflows.map(workflow => [`${workflow.dshSkill}:${workflow.id}`, workflow.path]))
  expect(bySkill.size).toBe(78)
  for (const [key, path] of bySkill) {
    expect(existsSync(new URL(`../assets/upstream-tree/${path}`, import.meta.url)), path).toBe(true)
    const skill = key.slice(0, key.lastIndexOf(':'))
    const body = await readFile(new URL(`../assets/${skill}/SKILL.md`, import.meta.url), 'utf8')
    expect(body, `${skill} names ${key}`).toContain(`\`workflow:${key.slice(key.lastIndexOf(':') + 1)}\``)
  }
})

it('keeps the extracted tree byte-identical to the pinned archive', async () => {
  const work = mkdtempSync(join(tmpdir(), 'dsh-upstream-tree-'))
  try {
    execFileSync('tar', ['-xzf', fileURLToPath(new URL('../upstream/game-studios.tar.gz', import.meta.url)),
      '-C', work])
    const tree = fileURLToPath(new URL('../assets/upstream-tree', import.meta.url))
    const files = readdirSync(tree, { recursive: true, withFileTypes: true })
      .filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name))
    expect(files.length).toBe(794)
    for (const file of files) {
      const rel = relative(tree, file)
      expect(readFileSync(file).equals(readFileSync(join(work, rel))), rel).toBe(true)
    }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
})

it.each([
  ['game-studio-content', 13],
  ['game-studio-production', 13],
  ['game-studio-polish', 12],
  ['game-studio-review', 11],
  ['game-studio-maintain', 6],
  ['game-studio-settings', 4],
  ['game-studio-story', 3],
  ['game-studio-release', 3],
  ['game-studio', 2],
  ['game-studio-design', 2],
  ['game-studio-engine', 2],
  ['game-studio-start', 2],
  ['game-studio-verify', 2],
  ['game-studio-prototype', 1],
  ['game-studio-combat', 1],
  ['game-studio-cut', 1],
] as const)('carries a native procedure for every workflow %s routes', async (skill, expected) => {
  const body = await readFile(new URL(`../assets/${skill}/SKILL.md`, import.meta.url), 'utf8')
  const catalog = JSON.parse(await readFile(new URL('../assets/upstream-tree.catalog.json', import.meta.url), 'utf8')) as {
    workflows: { id: string; dshSkill: string }[]
  }
  const ids = catalog.workflows.filter(workflow => workflow.dshSkill === skill).map(workflow => workflow.id)
  expect(ids.length).toBe(expected)
  for (const id of ids) expect(body, id).toMatch(new RegExp(`^## ${id}$`, 'mu'))
})

it('resolves the genre and engine shorthands to the pinned reference files', async () => {
  const chipsets = await gameStudioReference(assets, { reference: 'genre:chipsets' }, signal)
  expect(chipsets).toContain('.claude/genres/chipsets.yaml')
  const genre = await gameStudioReference(assets, { reference: 'genre:action-roguelite' }, signal)
  expect(genre).toContain('.claude/genres/chipsets/action-roguelite.md')
  expect(genre).toContain('pick-a-boon')
  const art = await gameStudioReference(assets, { reference: 'genre:art-direction' }, signal)
  expect(art).toContain('.claude/genres/art-direction.md')
  const engine = await gameStudioReference(assets, { reference: 'engine:godot' }, signal)
  expect(engine).toContain('docs/engine-reference/godot/VERSION.md')
  const module = await gameStudioReference(assets, { reference: 'engine:godot/modules/networking.md' }, signal)
  expect(module).toContain('docs/engine-reference/godot/modules/networking.md')
})

it('names only genre and engine references that exist in the pinned tree', async () => {
  const catalog = JSON.parse(await readFile(new URL('../assets/upstream-tree.catalog.json', import.meta.url), 'utf8')) as {
    workflows: { id: string }[]
  }
  const paths = new Set((catalog as unknown as { entries: { path: string }[] }).entries.map(entry => entry.path))
  const skills = ['game-studio', 'game-studio-content', 'game-studio-production', 'game-studio-polish',
    'game-studio-review', 'game-studio-start', 'game-studio-design', 'game-studio-engine',
    'game-studio-verify', 'game-studio-release', 'game-studio-maintain', 'game-studio-prototype',
    'game-studio-combat', 'game-studio-cut', 'game-studio-story', 'game-studio-settings']
  const shorthands = new Set<string>()
  for (const skill of skills) {
    const body = await readFile(new URL(`../assets/${skill}/SKILL.md`, import.meta.url), 'utf8')
    for (const match of body.matchAll(/`(genre:[a-z0-9/-]+|engine:[a-z0-9/._-]+)`/gu)) shorthands.add(match[1] as string)
  }
  expect(shorthands.size).toBeGreaterThan(0)
  for (const shorthand of shorthands) {
    const [kind, rest] = shorthand.split(/:(.+)/u) as [string, string]
    const candidates = kind === 'genre'
      ? (rest.includes('/') ? [`.claude/genres/${rest}`] : [`.claude/genres/chipsets/${rest}.md`, `.claude/genres/${rest}.md`, `.claude/genres/${rest}.yaml`])
      : [`docs/engine-reference/${rest.includes('/') ? rest : `${rest}/VERSION.md`}`]
    expect(candidates.some(candidate => paths.has(candidate)), shorthand).toBe(true)
  }
})
