/** Verify the vendored implementation kit: its catalog, files, attribution and one reference body. */
import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import * as GameStudio from '@deepseek-ai/dsh-skill-game-studio'
import { expect, it } from 'vitest'

const kit = fileURLToPath(new URL('../assets/implementation-kit/', import.meta.url))
const skillRoot = join(kit, 'skills', 'game-studio-implementation')

interface Topic {
  readonly id: string
  readonly family: 'engine' | 'discipline' | 'genre' | 'workflow'
  readonly engine?: string
  readonly path: string
  readonly upstreamPath: string
  readonly sha256: string
  readonly summary: string
  readonly modified?: boolean
}

interface Catalog {
  readonly upstream: { readonly repository: string; readonly commit: string; readonly license: string }
  readonly topics: readonly Topic[]
}

interface UpstreamRecord {
  readonly repository: string
  readonly commit: string
  readonly license: { readonly spdx: string; readonly licenseFile: string; readonly noticeFile: string }
  readonly files: readonly { readonly path: string; readonly sha256: string }[]
}

const digest = (value: string | Uint8Array): string => createHash('sha256').update(value).digest('hex')

async function catalog(): Promise<Catalog> {
  return JSON.parse(await readFile(join(kit, 'upstream', 'catalog.json'), 'utf8')) as Catalog
}

it('indexes 76 topics across the four families with unique ids and intact hashes', async () => {
  const { topics } = await catalog()
  expect(topics).toHaveLength(76)
  expect(new Set(topics.map(topic => topic.id)).size).toBe(76)
  const count = (family: Topic['family']) => topics.filter(topic => topic.family === family).length
  expect(count('engine')).toBe(47)
  expect(count('discipline')).toBe(15)
  expect(count('genre')).toBe(9)
  expect(count('workflow')).toBe(5)
  expect(new Set(topics.filter(topic => topic.family === 'engine').map(topic => topic.engine))).toEqual(
    new Set(['godot', 'unity', 'unreal', 'ebitengine', 'bevy', 'defold', 'love2d', 'pygame', 'roblox', 'phaser', 'pixijs']),
  )
  for (const topic of topics) {
    const body = await readFile(join(skillRoot, topic.path), 'utf8')
    expect(digest(body), topic.id).toBe(topic.sha256)
    expect(body.startsWith('<!-- Vendored from gamedev-skills/awesome-gamedev-agent-skills'), topic.id).toBe(true)
    expect(body.startsWith('---'), topic.id).toBe(false)
    expect(topic.summary.length, topic.id).toBeGreaterThan(20)
  }
})

it('rewrites the excluded router and three.js names and keeps installer text out', async () => {
  const { topics } = await catalog()
  for (const topic of topics) {
    const body = await readFile(join(skillRoot, topic.path), 'utf8')
    expect(body, topic.id).not.toContain('$router')
    expect(body, topic.id).not.toContain('threejs-scene-setup')
    expect(body, topic.id).not.toContain('threejs-gltf-loading')
    expect(body, topic.id).not.toContain('threejs-materials-lighting')
    expect(body, topic.id).not.toContain('npx skills')
    expect(body, topic.id).not.toContain('claude plugin')
    expect(body, topic.id).not.toContain('.claude/')
  }
  const modified = topics.filter(topic => topic.modified === true).map(topic => topic.id).sort()
  expect(modified).toEqual([
    'audio-design',
    'card-game',
    'create-game-assets',
    'game-docs',
    'game-feel',
    'godot-physics',
    'godot-resources',
    'godot-shaders',
    'godot-signals-groups',
    'godot-tilemap',
    'godot-ui-control',
    'pixijs-rendering',
    'save-systems',
    'shader-programming',
    'steam-publish',
    'unity-input-system',
    'unity-physics',
  ])
})

it('lists every vendored file with a matching hash and ships the Apache license and notice', async () => {
  const record = JSON.parse(await readFile(join(kit, 'upstream', 'upstream.json'), 'utf8')) as UpstreamRecord
  expect(record.repository).toBe('https://github.com/gamedev-skills/awesome-gamedev-agent-skills')
  expect(record.license.spdx).toBe('Apache-2.0')
  expect(record.files).toHaveLength(220)
  for (const file of record.files) {
    const body = await readFile(join(skillRoot, file.path))
    expect(digest(body), file.path).toBe(file.sha256)
  }
  const license = await readFile(join(kit, 'upstream', 'LICENSE'), 'utf8')
  expect(license).toContain('Apache License')
  const notice = await readFile(join(kit, 'upstream', 'NOTICE'), 'utf8')
  expect(notice).toContain('awesome-gamedev-agent-skills')
  expect((await stat(join(kit, 'upstream', 'MODIFICATIONS.md'))).isFile()).toBe(true)
  expect((await stat(join(kit, 'upstream', 'KNOWN-ISSUES.md'))).isFile()).toBe(true)
})

it('gives every engine and family an index that names each topic guide', async () => {
  const { topics } = await catalog()
  const engines = [...new Set(topics.filter(topic => topic.family === 'engine').map(topic => topic.engine!))]
  for (const engine of engines) {
    const index = await readFile(join(skillRoot, 'references', 'engines', engine, 'README.md'), 'utf8')
    for (const topic of topics.filter(entry => entry.engine === engine)) {
      expect(index, `${engine}/${topic.id}`).toContain(`./${topic.id}/guide.md`)
    }
  }
  for (const family of ['disciplines', 'genres', 'workflows'] as const) {
    const index = await readFile(join(skillRoot, 'references', family, 'README.md'), 'utf8')
    for (const topic of topics.filter(entry => entry.path.startsWith(`references/${family}/`))) {
      expect(index, `${family}/${topic.id}`).toContain(`./${topic.id}/guide.md`)
    }
  }
})

it('registers exactly one reference body with the Apache upstream and the packaged base directory', async () => {
  const ctx = new Context()
  try {
    await ctx.plugin(SkillRegistry)
    await ctx.plugin(GameStudio)
    const skills = await ctx.skills.list()
    expect(skills).toHaveLength(30)
    const entry = skills.find(skill => skill.provider === 'dsh-game-studio-implementation')
    if (entry === undefined) throw new Error('implementation entry missing')
    expect(entry.name).toBe('game-studio-implementation')
    expect(entry.upstream).toBe('gamedev-skills/awesome-gamedev-agent-skills')
    expect(entry.source).toBe('bundled')
    expect(entry.description.length).toBeLessThanOrEqual(500)
    expect(entry.invocation).toEqual({ modelInvocable: false, userInvocable: false })
    if (entry.resourceBase?.kind !== 'directory') throw new Error('implementation entry has no base directory')
    expect(entry.resourceBase.path).toBe(skillRoot.split(sep).join('/'))

    const skill = await ctx.skills.get('game-studio-implementation')
    expect(skill?.content).toContain('## Engine routes')
    expect(skill?.content).toContain('## Ownership')
    expect(skill?.content).toContain('references/engines/godot/README.md')
    expect(skill?.content).toContain('threejs-game-director')
    expect(skill?.content).toContain("that file's own folder")
    expect(skill?.content.length).toBeGreaterThan(1000)
  } finally {
    await ctx.fiber.dispose()
  }
})
