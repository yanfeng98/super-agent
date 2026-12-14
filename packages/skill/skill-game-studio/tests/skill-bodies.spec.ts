/** Validate every bundled skill body with the parser the catalog uses. */
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { strictSkillParser } from '@deepseek-ai/dsh-skill/bundled-provider'

const assets = fileURLToPath(new URL('../assets/', import.meta.url))
const craftAssets = join(assets, 'threejs-craft', 'skills')
const implementationAssets = join(assets, 'implementation-kit', 'skills')

it('parses all thirty packaged bodies and publishes only the entry', async () => {
  const studioDirectories = (await readdir(assets, { withFileTypes: true }))
    .filter(entry => entry.isDirectory() && entry.name.startsWith('game-studio'))
    .map(entry => entry.name)
  const craftDirectories = (await readdir(craftAssets, { withFileTypes: true }))
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
  const implementationDirectories = (await readdir(implementationAssets, { withFileTypes: true }))
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
  expect(studioDirectories).toHaveLength(19)
  expect(craftDirectories).toHaveLength(10)
  expect(implementationDirectories).toEqual(['game-studio-implementation'])
  const parse = strictSkillParser('skill-game-studio')
  const entries = [
    ...studioDirectories.map(directory => join(assets, directory)),
    ...craftDirectories.map(directory => join(craftAssets, directory)),
    ...implementationDirectories.map(directory => join(implementationAssets, directory)),
  ]
  expect(entries).toHaveLength(30)
  for (const root of entries) {
    const directory = root.split(/[\\/]/u).at(-1)!
    const body = await readFile(join(root, 'SKILL.md'), 'utf8')
    // The parser rejects a frontmatter name that differs from the directory.
    const skill = parse(directory, body, `${directory}/SKILL.md`)
    expect(skill.description.length, directory).toBeGreaterThan(20)
    expect(skill.content.length, directory).toBeGreaterThan(200)
    const entry = directory === 'game-studio'
    // Only the entry is a command or a model entry; every other body is a packaged reference.
    expect(skill.invocation.userInvocable, directory).toBe(entry)
    expect(skill.invocation.modelInvocable, directory).toBe(entry)
    expect(/^user-invocable: false$/mu.test(body), directory).toBe(!entry)
    expect(/^disable-model-invocation: true$/mu.test(body), directory).toBe(!entry)
  }
})

it('names every routed workflow in its own heading', async () => {
  const catalog = JSON.parse(await readFile(join(assets, 'upstream-tree.catalog.json'), 'utf8')) as {
    workflows: { id: string; dshSkill: string }[]
  }
  const bodies = new Map<string, string>()
  for (const skill of new Set(catalog.workflows.map(workflow => workflow.dshSkill))) {
    bodies.set(skill, await readFile(join(assets, skill, 'SKILL.md'), 'utf8'))
  }
  for (const workflow of catalog.workflows) {
    const body = bodies.get(workflow.dshSkill) ?? ''
    expect(body, `${workflow.dshSkill}:${workflow.id}`).toContain(`## ${workflow.id}\n`)
  }
})
