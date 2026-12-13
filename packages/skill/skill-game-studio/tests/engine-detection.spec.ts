/** Verify the workspace engine fingerprint table, its ambiguity rules and its detection report. */
import { expect, it } from 'vitest'
import { detectEngines, ENGINE_LABELS, engineTier, formatEngineDetections, VERSION_SOURCES } from '../src/engine-detection.ts'

/** Build workspace-contained readers over an in-memory file tree. */
function tree(files: Record<string, string>) {
  const directories = new Set<string>([''])
  for (const path of Object.keys(files)) {
    const parts = path.split('/')
    for (let index = 1; index < parts.length; index++) directories.add(parts.slice(0, index).join('/'))
  }
  const children = new Map<string, Set<string>>()
  for (const directory of directories) children.set(directory, new Set())
  for (const directory of directories) {
    if (directory === '') continue
    const parent = directory.includes('/') ? directory.slice(0, directory.lastIndexOf('/')) : ''
    children.get(parent)?.add(directory.slice(directory.lastIndexOf('/') + 1))
  }
  for (const path of Object.keys(files)) {
    const parent = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
    children.get(parent)?.add(path.slice(path.lastIndexOf('/') + 1))
  }
  return {
    entries: async (path: string) => [...(children.get(path) ?? [])].map(name => ({
      name,
      type: files[path === '' ? name : `${path}/${name}`] === undefined ? 'directory' : 'file',
    })),
    text: async (path: string) => {
      const value = files[path]
      if (value === undefined) throw new Error(`missing ${path}`)
      return value
    },
  }
}

it('detects each engine family from its primary marker and names the evidence', async () => {
  const cases: [Record<string, string>, string, string][] = [
    [{ 'project.godot': '' }, 'godot', 'project.godot'],
    [{ 'Game.uproject': '{}' }, 'unreal', 'Game.uproject'],
    [{ 'Config/DefaultEngine.ini': '' }, 'unreal', 'Config/DefaultEngine.ini'],
    [{ 'Assets/.keep': '', 'ProjectSettings/ProjectVersion.txt': 'm_EditorVersion: 6000.3.29f1\n' }, 'unity', 'ProjectSettings/ProjectVersion.txt'],
    [{ 'Assets/.keep': '', 'ProjectSettings/notes.txt': '' }, 'unity', 'Assets/ and ProjectSettings/'],
    [{ 'go.mod': 'module game\n\nrequire github.com/hajimehoshi/ebiten/v2 v2.10.6\n' }, 'ebitengine', 'go.mod'],
    [{ 'Cargo.toml': '[dependencies]\nbevy = "0.20"\n' }, 'bevy', 'Cargo.toml'],
    [{ 'package.json': '{"dependencies":{"phaser":"^4.2.1"}}' }, 'web', 'package.json'],
    [{ 'game.project': '' }, 'defold', 'game.project'],
    [{ 'conf.lua': 'function love.conf(t) end\n' }, 'love2d', 'conf.lua'],
    [{ 'main.lua': 'function love.draw() end\n' }, 'love2d', 'main.lua'],
    [{ 'requirements.txt': 'pygame-ce==2.5.8\n' }, 'pygame', 'requirements.txt'],
    [{ 'pyproject.toml': '[project]\ndependencies = ["pygame-ce==2.5.8"]\n' }, 'pygame', 'pyproject.toml'],
    [{ 'game.py': 'import pygame\npygame.init()\n' }, 'pygame', 'game.py'],
    [{ 'place.rbxlx': '<roblox/>' }, 'roblox', 'place.rbxlx'],
    [{ 'default.project.json': '{}' }, 'roblox', 'default.project.json'],
  ]
  for (const [files, family, evidence] of cases) {
    const [detection] = await detectEngines(tree(files))
    expect(detection?.family, JSON.stringify(files)).toBe(family)
    expect(detection?.evidence, JSON.stringify(files)).toContain(evidence)
  }
})

it('applies the disambiguation rules instead of trusting a shared file extension', async () => {
  const godotCsharp = await detectEngines(tree({ 'project.godot': '', 'Game.csproj': '<Project/>' }))
  expect(godotCsharp.map(detection => detection.family)).toEqual(['godot'])

  const unity = await detectEngines(tree({ 'Assets/.keep': '', 'ProjectSettings/ProjectVersion.txt': '' }))
  expect(unity.map(detection => detection.family)).toEqual(['unity'])

  const partialUnity = await detectEngines(tree({ 'Assets/.keep': '', 'Game.csproj': '<Project/>' }))
  expect(partialUnity).toEqual([])

  const defoldWithLua = await detectEngines(tree({ 'game.project': '', 'main.lua': 'function love.draw() end\n' }))
  expect(defoldWithLua.map(detection => detection.family)).toEqual(['defold'])

  const genericGo = await detectEngines(tree({ 'go.mod': 'module service\n' }))
  expect(genericGo).toEqual([])

  const rustCrate = await detectEngines(tree({ 'Cargo.toml': '[dependencies]\nserde = "1"\n' }))
  expect(rustCrate).toEqual([])
})

it('reports every Web renderer the manifest names and asks instead of picking one', async () => {
  const [detection] = await detectEngines(tree({
    'package.json': '{"dependencies":{"three":"^0.187.0","pixi.js":"^8.23.0"}}',
  }))
  expect(detection?.family).toBe('web')
  expect(detection?.renderers).toEqual(['three', 'pixijs'])
  const report = formatEngineDetections([detection!])
  expect(report).toContain('three, pixijs declared')
  expect(report).toContain('ask')
})

it('renders a single Web renderer and a Babylon manifest', async () => {
  const [phaser] = await detectEngines(tree({ 'package.json': '{"dependencies":{"phaser":"^4.2.1"}}' }))
  expect(formatEngineDetections([phaser!])).toContain('Web (phaser)')
  const [babylon] = await detectEngines(tree({ 'package.json': '{"dependencies":{"@babylonjs/core":"^8"}}' }))
  expect(babylon?.renderer).toBe('babylon')
  expect(formatEngineDetections([babylon!])).toContain('Web (babylon)')
  expect(await detectEngines(tree({ 'Config/other.ini': '' }))).toEqual([])
})

it('reports no marker without guessing', async () => {
  expect(await detectEngines(tree({ 'src/main.ts': 'export {}\n' }))).toEqual([])
  expect(formatEngineDetections([])).toContain('none at the workspace root')
})

it('publishes a tier and a version source for every family', () => {
  for (const family of Object.keys(ENGINE_LABELS) as (keyof typeof ENGINE_LABELS)[]) {
    expect(ENGINE_LABELS[family].length).toBeGreaterThan(1)
    expect(VERSION_SOURCES[family].length).toBeGreaterThan(10)
    expect(['A', 'B']).toContain(engineTier(family))
  }
  expect(engineTier('godot')).toBe('A')
  expect(engineTier('web')).toBe('A')
  expect(engineTier('ebitengine')).toBe('B')
  const report = formatEngineDetections([{ family: 'ebitengine', label: 'Ebitengine', evidence: 'go.mod' }])
  expect(report).toContain('tier B')
  expect(report).toContain('go.mod')
})

it('treats unreadable or malformed manifests as no signal', async () => {
  const readable = tree({
    'go.mod': 'module game\nrequire github.com/hajimehoshi/ebiten/v2 v2.10.6\n',
    'game.py': 'import pygame\n',
    'package.json': '{"dependencies":{"three":"^0.187.0"}}',
  })
  const unreadable = {
    entries: readable.entries,
    text: async () => { throw new Error('unreadable') },
  }
  expect(await detectEngines(unreadable)).toEqual([])
  expect(await detectEngines(tree({ 'package.json': '{not json' }))).toEqual([])
  expect(await detectEngines(tree({ 'package.json': 'null' }))).toEqual([])
  expect(await detectEngines(tree({ 'package.json': '{"dependencies":"three"}' }))).toEqual([])
  expect(await detectEngines(tree({ 'package.json': '{"dependencies":{"lodash":"1"}}' }))).toEqual([])
})
