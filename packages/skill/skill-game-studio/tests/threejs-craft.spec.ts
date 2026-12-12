/** Verify the vendored three.js craft snapshot against the record that ships with it. */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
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
  readonly files: readonly string[]
  readonly excluded: { readonly rule: string; readonly paths: readonly string[] }
  readonly resync: readonly string[]
}

const assets = fileURLToPath(new URL('../assets/', import.meta.url))
const root = join(assets, 'threejs-craft')
const record = JSON.parse(readFileSync(join(root, 'upstream.json'), 'utf8')) as CraftRecord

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

/** Skill directories the record lists, and the scaffold a skill cites as its own asset. */
const skills = record.skills
const scaffold = join(root, 'skills', 'threejs-gameplay-systems', 'assets', 'threejs-vite-game')

/** Resolve one skill directory a citation names by alias, such as `director`. */
function skillOf(alias: string): string | undefined {
  if (alias === 'director') return 'threejs-game-director'
  return skills.find(skill => skill === alias || skill === `threejs-${alias}`)
}

/** Resolve one path a craft entry cites to the packaged file or directory it names. */
function citedPath(skill: string, cited: string): string | undefined {
  const placeholder = /^<([a-z0-9-]+)-skill-dir>(?:\/(.*))?$/u.exec(cited)
  if (placeholder !== null) {
    const [, alias = '', rest = ''] = placeholder
    const target = alias === 'this' ? skill : skillOf(alias)
    return target === undefined ? undefined : join(root, 'skills', target, rest)
  }
  const sibling = /^\.\.\/(threejs-[a-z0-9-]+)(?:\/(.*))?$/u.exec(cited)
  if (sibling !== null) {
    const [, name = '', rest = ''] = sibling
    return join(root, 'skills', name, rest)
  }
  const named = /^(threejs-[a-z0-9-]+)(?:\/(.*))?$/u.exec(cited)
  if (named !== null) {
    const [, name = '', rest = ''] = named
    if (skills.includes(name)) return join(root, 'skills', name, rest)
  }
  if (cited.startsWith('tests/')) return join(scaffold, cited)
  return join(root, 'skills', skill, cited)
}

/** Paths a craft entry body cites as packaged resources rather than as workspace output. */
function citedPaths(body: string): string[] {
  const paths = new Set<string>()
  for (const match of body.matchAll(/`([^`\n]+)`/gu)) {
    const cited = (match[1] ?? '').trim()
    if (/^<[a-z0-9-]+-skill-dir>/u.test(cited)
      || /^\.\.\/threejs-/u.test(cited)
      || /^threejs-[a-z0-9-]+\//u.test(cited)
      || /^(?:references|scripts|tests)\//u.test(cited)) paths.add(cited)
  }
  return [...paths]
}

it('records the pinned upstream, the license and the shipped tree', () => {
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

it('resolves every packaged path a craft entry cites inside the vendored tree', () => {
  for (const skill of skills) {
    const body = readFileSync(join(root, 'skills', skill, 'SKILL.md'), 'utf8')
    const cited = citedPaths(body)
    expect(cited.length, skill).toBeGreaterThan(0)
    for (const citation of cited) {
      const resolved = citedPath(skill, citation)
      if (resolved === undefined) throw new Error(`${skill} cites ${citation}, which names no packaged skill`)
      expect(resolved.startsWith(root), `${skill} cites ${citation} outside the package`).toBe(true)
      expect(existsSync(resolved), `${skill} cites ${citation}`).toBe(true)
    }
  }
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
