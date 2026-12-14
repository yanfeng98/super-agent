/** Verify hidden bodies resolve one another as packaged files and report a missing reference. */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const assets = fileURLToPath(new URL('../assets/', import.meta.url))
const craft = join(assets, 'threejs-craft', 'skills')
const implementation = join(assets, 'implementation-kit', 'skills')

/** One model-hidden body and the directory its relative references resolve from. */
interface HiddenBody {
  readonly name: string
  readonly file: string
  readonly base: string
}

/** Every body the model cannot load, from all three Game Studio providers. */
function hiddenBodies(): HiddenBody[] {
  const studio = readdirSync(assets, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && entry.name.startsWith('game-studio') && entry.name !== 'game-studio')
    .map(entry => ({ name: entry.name, file: join(assets, entry.name, 'SKILL.md'), base: join(assets, entry.name) }))
  const craftBodies = readdirSync(craft, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => ({ name: entry.name, file: join(craft, entry.name, 'SKILL.md'), base: join(craft, entry.name) }))
  const kit = {
    name: 'game-studio-implementation',
    file: join(implementation, 'game-studio-implementation', 'SKILL.md'),
    base: join(implementation, 'game-studio-implementation'),
  }
  return [...studio, ...craftBodies, kit]
}

/**
 * Package references a body cites as backticked relative paths, as written.
 * Placeholder paths such as `<base>/../<sibling-name>/SKILL.md` are conventions,
 * not files, so they are skipped.
 * @param body - one skill body.
 * @returns the cited paths, without their `#` headings.
 */
function citedReferences(body: string): { path: string; heading?: string }[] {
  const cited: { path: string; heading?: string }[] = []
  for (const match of body.matchAll(/`([^`\n]+)`/gu)) {
    const token = match[1]!
    if (!token.startsWith('../') && !token.startsWith('./') && !token.startsWith('<base>/')) continue
    if (token.includes('<') || token.includes('*')) continue
    const [path, heading] = token.split('#')
    cited.push(heading === undefined
      ? { path: path!.replace('<base>', '.') }
      : { path: path!.replace('<base>', '.'), heading })
  }
  return cited
}

/** The cited paths a base directory cannot resolve into a shipped file. */
function missingReferences(body: string, base: string): string[] {
  return citedReferences(body)
    .filter(reference => !existsSync(resolve(base, reference.path)))
    .map(reference => reference.path)
}

it('states the file-reference rule in every reference body so a direct read stays complete', () => {
  const bodies = hiddenBodies()
  expect(bodies).toHaveLength(29)
  for (const body of bodies) {
    const content = readFileSync(body.file, 'utf8')
    expect(content, body.name).toMatch(/packaged file, not a skill to load|instead of loading the sibling as a skill/u)
    expect(content, body.name).toContain('missing reference')
    expect(content, body.name).toContain('directory containing this file')
    expect(content, body.name).toContain('not call the `skill` tool')
  }
})

it('never tells the model to load or invoke a hidden skill', () => {
  for (const body of hiddenBodies()) {
    const content = readFileSync(body.file, 'utf8')
    expect(content, body.name).not.toMatch(/\b(?:load|loads|invoke|invokes)\b[^\n]{0,80}`(?:game-studio|threejs)-[a-z0-9-]+`/u)
    expect(content, body.name).not.toMatch(/\bskill\b[^\n]{0,40}`(?:game-studio|threejs)-[a-z0-9-]+`/u)
    expect(content, body.name).not.toContain('Sibling craft entries load by their published names')
  }
})

it('resolves every package reference a hidden body cites', () => {
  let references = 0
  for (const body of hiddenBodies()) {
    const content = readFileSync(body.file, 'utf8')
    expect(missingReferences(content, body.base), body.name).toEqual([])
    for (const reference of citedReferences(content)) {
      const target = resolve(body.base, reference.path)
      if (reference.heading === undefined) continue
      expect(readFileSync(target, 'utf8'), `${body.name}: ${reference.path}`)
        .toContain(`## ${reference.heading}\n`)
    }
    references += citedReferences(content).length
  }
  // The bodies do cite one another as files, not only describe the rule.
  expect(references).toBeGreaterThan(20)
})

it("resolves the craft director's base directory when the director is read as a reference", () => {
  const base = join(craft, 'threejs-game-director')
  const director = readFileSync(join(base, 'SKILL.md'), 'utf8')
  expect(director).toContain('directory containing this file')
  expect(director).toContain('`<base>/../<sibling-name>/SKILL.md`')
  expect(director).not.toContain('Sibling craft entries load by their published names')
  // Reading the director as a file gives every sibling reference a packaged target.
  for (const sibling of ['threejs-gameplay-systems', 'threejs-aaa-graphics-builder', 'threejs-aaa-vfx-builder',
    'threejs-game-ui-designer', 'threejs-debug-profiler', 'threejs-qa-release']) {
    expect(director).toContain(`../${sibling}/SKILL.md`)
    expect(existsSync(join(base, '..', sibling, 'SKILL.md')), sibling).toBe(true)
  }
})

it('resolves the implementation kit and its studio references from the entry', () => {
  const entry = join(assets, 'game-studio', 'SKILL.md')
  const entryBody = readFileSync(entry, 'utf8')
  const kit = '../implementation-kit/skills/game-studio-implementation/SKILL.md'
  expect(entryBody).toContain(kit)
  expect(existsSync(resolve(join(assets, 'game-studio'), kit))).toBe(true)
  const kitBody = readFileSync(resolve(join(assets, 'game-studio'), kit), 'utf8')
  for (const reference of [
    '../../../game-studio-engine/SKILL.md',
    '../../../threejs-craft/skills/threejs-game-director/SKILL.md',
    '../../../game-studio-start/SKILL.md',
    '../../../game-studio-design/SKILL.md',
    '../../../game-studio-release/SKILL.md',
  ]) {
    expect(kitBody, reference).toContain(reference)
    expect(existsSync(resolve(implementation, 'game-studio-implementation', reference)), reference).toBe(true)
  }
})

it('reports a missing reference instead of falling back to another skill', () => {
  const base = join(assets, 'game-studio')
  const body = 'Read `../game-studio-missing/SKILL.md` and `../game-studio-start/SKILL.md#start`.'
  expect(missingReferences(body, base)).toEqual(['../game-studio-missing/SKILL.md'])
  for (const hidden of hiddenBodies()) {
    expect(readFileSync(hidden.file, 'utf8'), hidden.name)
      .toMatch(/report the path and stop the workflow, and do not substitute/u)
  }
})
