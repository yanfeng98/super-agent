/** Verify the vendored three.js craft snapshot against the record and its addressing contract. */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

/** The packaged record of the vendored snapshot. */
interface CraftRecord {
  readonly provider: string
  readonly classification: string
  readonly workflowPorts: boolean
  readonly repository: string
  readonly commit: string
  readonly license: { readonly spdx: string; readonly file: string; readonly copyright: string }
  readonly skillRoot: string
  readonly skills: readonly string[]
  readonly adapted: readonly string[]
  readonly files: readonly string[]
  readonly excluded: { readonly rule: string; readonly paths: readonly string[] }
  readonly resync: readonly string[]
}

const assets = fileURLToPath(new URL('../assets/', import.meta.url))
const root = join(assets, 'threejs-craft')
const skillsRoot = join(root, 'skills')
const record = JSON.parse(readFileSync(join(root, 'upstream.json'), 'utf8')) as CraftRecord

/** Skill directories the record lists. */
const skills = record.skills

/** Paths inside the vendored tree, relative to its root, excluding the record itself. */
function shippedFiles(directory: string, prefix = ''): string[] {
  const files: string[] = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`
    if (entry.isDirectory()) files.push(...shippedFiles(join(directory, entry.name), path))
    else if (path !== 'upstream.json') files.push(path)
  }
  return files
}

/** Absolute paths of every markdown resource one skill ships, its body included. */
function markdownFiles(directory: string): string[] {
  return (readdirSync(directory, { recursive: true, withFileTypes: true }))
    .filter(entry => entry.isFile() && entry.name.endsWith('.md'))
    .map(entry => join(entry.parentPath, entry.name))
}

/**
 * Paths a craft text cites as packaged resources. `<base>` is the base directory
 * the catalog reports for the owning skill; `references/` and `scripts/` are
 * relative to it. Metavariable examples such as `<base>/../<sibling-name>/` and
 * a trailing `...` are convention text, not files.
 * @param text - one skill body or reference.
 * @returns the cited paths, as written.
 */
function citedPaths(text: string): string[] {
  const cited = new Set<string>()
  for (const match of text.matchAll(/<base>[^\s`'")\]]*/gu)) {
    const token = match[0]
    if (token.includes('...') || token.slice('<base>'.length).includes('<')) continue
    cited.add(token)
  }
  for (const match of text.matchAll(/`((?:references|scripts)\/[^`\n]+)`/gu)) {
    if (match[1] !== undefined) cited.add(match[1])
  }
  return [...cited]
}

/** Resolve one citation against the base directory the catalog reports for the citing skill. */
function resolveCitation(base: string, cited: string): string {
  const rest = cited.startsWith('<base>') ? cited.slice('<base>'.length) : `/${cited}`
  return resolve(base, `.${rest}`)
}

/** The description field of one packaged skill body. */
function descriptionOf(skill: string): string {
  const body = readFileSync(join(skillsRoot, skill, 'SKILL.md'), 'utf8')
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/u.exec(body)?.[1] ?? ''
  return /^description:[ \t]*"?(.*?)"?[ \t]*$/mu.exec(frontmatter)?.[1] ?? ''
}

it('records the pinned upstream, the license, the shipped tree and the adaptations', () => {
  expect(record.provider).toBe('dsh-game-studio-craft')
  expect(record.classification).toBe('vendored')
  expect(record.workflowPorts).toBe(false)
  expect(record.repository).toBe('https://github.com/majidmanzarpour/threejs-game-skills')
  expect(record.commit).toMatch(/^[0-9a-f]{40}$/u)
  expect(record.commit).toBe('def2d5b2525bde4cfc1a4f4be33049f7a09c60c9')
  expect(record.license.spdx).toBe('MIT')
  expect(record.license.file).toBe('LICENSE')
  expect(record.license.copyright).toBe('Copyright (c) 2026 Majid Manzarpour')
  expect(record.skillRoot).toBe('skills')
  expect(skills).toHaveLength(10)
  expect(record.excluded.paths.length).toBeGreaterThan(0)
  expect(record.adapted.length).toBeGreaterThan(0)
  expect(record.adapted.join(' ')).toContain('base directory')
  expect(record.adapted.join(' ')).toContain('Web craft route')
  expect(record.resync.length).toBeGreaterThan(0)
  expect(shippedFiles(root).sort()).toEqual([...record.files].sort())
  execFileSync(process.execPath,
    [fileURLToPath(new URL('../scripts/generate-craft-record.mjs', import.meta.url)), '--check'])
})

it('ships the MIT notice the record names', () => {
  const license = readFileSync(join(root, record.license.file), 'utf8')
  expect(license).toContain('MIT License')
  expect(license).toContain(record.license.copyright)
  expect(license).toContain('Permission is hereby granted, free of charge')
})

it('omits the excluded upstream-only files', () => {
  for (const exclusion of record.excluded.paths) {
    if (exclusion.includes('*')) {
      const suffix = exclusion.slice('skills/*/'.length)
      for (const directory of skills) {
        expect(existsSync(join(root, 'skills', directory, suffix)), `${directory}/${suffix}`).toBe(false)
      }
    } else {
      expect(existsSync(join(root, exclusion)), exclusion).toBe(false)
    }
  }
  for (const directory of skills) expect(existsSync(join(root, 'skills', directory, 'SKILL.md')), directory).toBe(true)
})

it('resolves every path a craft entry or reference cites from its catalog-reported base directory', () => {
  for (const skill of skills) {
    const base = join(skillsRoot, skill)
    expect(citedPaths(readFileSync(join(base, 'SKILL.md'), 'utf8')).length, skill).toBeGreaterThan(0)
    for (const file of markdownFiles(base)) {
      for (const citation of citedPaths(readFileSync(file, 'utf8'))) {
        const path = resolveCitation(base, citation)
        expect(path.startsWith(skillsRoot), `${skill}/${file} cites ${citation} outside the pack`).toBe(true)
        expect(existsSync(path), `${skill}/${file} cites ${citation}`).toBe(true)
      }
    }
  }
})

it('rejects a citation that leaves the packaged tree or names no shipped file', () => {
  const base = join(skillsRoot, 'threejs-game-director')
  expect(existsSync(resolveCitation(base, '<base>/references/missing.md'))).toBe(false)
  expect(resolveCitation(base, '<base>/../../outside.md').startsWith(skillsRoot)).toBe(false)
})

it('reaches every cited sibling by its published name beside the loaded base directory', () => {
  const published = new Set(skills)
  for (const skill of skills) {
    const base = join(skillsRoot, skill)
    const body = readFileSync(join(base, 'SKILL.md'), 'utf8')
    const siblings = new Set([...body.matchAll(/threejs-[a-z0-9-]+/gu)].map(match => match[0])
      .filter(name => name !== skill && published.has(name)))
    for (const sibling of siblings) {
      expect(existsSync(resolve(base, '..', sibling, 'SKILL.md')), `${skill} cites ${sibling}`).toBe(true)
    }
  }
})

it('addresses the craft entries from the base directory without a runner install root', () => {
  for (const skill of skills) {
    const body = readFileSync(join(skillsRoot, skill, 'SKILL.md'), 'utf8')
    expect(body, skill).toContain("Game Studio's Web craft route")
    expect(body, skill).toContain('## Skill base directory')
    expect(body, skill).toContain("The catalog entry reports this skill's base directory.")
    for (const file of markdownFiles(join(skillsRoot, skill))) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/skill-dir|~\/|install location|runner's|discovered path|globally installed skill/iu)
    }
  }
})

it("describes the director as Game Studio's Web craft route and maps its phases onto studio workflows", () => {
  const director = readFileSync(join(skillsRoot, 'threejs-game-director', 'SKILL.md'), 'utf8')
  expect(descriptionOf('threejs-game-director')).toContain("Game Studio's Web craft route")
  expect(director).toContain("This entry is Game Studio's Web craft route, not a second studio")
  expect(director).toContain('Game Studio owns the project')
  expect(director).not.toMatch(/Own the end-to-end game outcome|Entrypoint for building/u)
  const rows = director.split('\n').filter(line => /^\| `game-studio-/u.test(line))
  expect(rows.length).toBeGreaterThanOrEqual(6)
  const mapped = new Set<string>()
  for (const row of rows) {
    const cells = row.split('|').map(cell => cell.trim())
    const workflows = [...(cells[1] ?? '').matchAll(/`(game-studio-[a-z-]+)`/gu)].map(match => match[1]!)
    expect(workflows.length, row).toBeGreaterThan(0)
    for (const workflow of workflows) {
      mapped.add(workflow)
      expect(existsSync(join(assets, workflow, 'SKILL.md')), workflow).toBe(true)
    }
    const specialist = (cells[3] ?? '').replaceAll('`', '')
    expect(skills, row).toContain(specialist)
  }
  for (const workflow of [
    'game-studio-start',
    'game-studio-design',
    'game-studio-prototype',
    'game-studio-polish',
    'game-studio-review',
    'game-studio-verify',
    'game-studio-release',
  ]) expect(mapped.has(workflow), workflow).toBe(true)
})

it('classifies the craft entries as vendored rather than upstream workflow ports', () => {
  const catalog = JSON.parse(readFileSync(join(assets, 'upstream-tree.catalog.json'), 'utf8')) as {
    workflows: { id: string }[]
    entries: { path: string }[]
    vendored: { provider: string; repository: string; revision: string; skills: string[]; workflowPorts: boolean }[]
  }
  const parity = JSON.parse(readFileSync(join(assets, 'workflow-parity.json'), 'utf8')) as {
    workflows: { id: string }[]
    totals: { workflows: number }
    vendored: { provider: string; commit: string; skills: string[]; workflowPorts: boolean }
  }
  expect(catalog.vendored).toHaveLength(1)
  expect(catalog.vendored[0]!.provider).toBe(record.provider)
  expect(catalog.vendored[0]!.repository).toBe(record.repository)
  expect(catalog.vendored[0]!.revision).toBe(record.commit)
  expect(catalog.vendored[0]!.workflowPorts).toBe(false)
  expect([...catalog.vendored[0]!.skills].sort()).toEqual([...skills].sort())
  expect(parity.totals.workflows).toBe(78)
  expect(parity.workflows).toHaveLength(78)
  expect(parity.vendored.provider).toBe(record.provider)
  expect(parity.vendored.commit).toBe(record.commit)
  expect(parity.vendored.workflowPorts).toBe(false)
  expect([...parity.vendored.skills].sort()).toEqual([...skills].sort())
  const workflowIds = new Set([...catalog.workflows.map(row => row.id), ...parity.workflows.map(row => row.id)])
  for (const skill of skills) {
    expect(workflowIds.has(skill), skill).toBe(false)
    expect(catalog.entries.some(entry => entry.path.startsWith(skill)), skill).toBe(false)
  }
})
