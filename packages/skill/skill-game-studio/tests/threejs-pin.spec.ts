/** Verify the vendored three.js game pack targets the repository's pinned Web baseline. */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

/** The Web build baseline the studio's engine note and the pack scaffold declare. */
const BASELINE = { three: '0.186.1', types: '0.186.0' } as const

/** The packaged scaffold, whose manifest and lock must carry the baseline exactly. */
const scaffold = fileURLToPath(new URL(
  '../assets/threejs-craft/skills/threejs-gameplay-systems/assets/threejs-vite-game/',
  import.meta.url,
))

/** The vendored pack root, whose references and code must not claim an older baseline. */
const pack = fileURLToPath(new URL('../assets/threejs-craft/', import.meta.url))

/** One scaffold manifest or lock root section. */
interface DependencySection {
  readonly dependencies?: Record<string, string>
  readonly devDependencies?: Record<string, string>
}

/** The lock's resolved package entries. */
interface ScaffoldLock {
  readonly packages: Record<string, DependencySection & { readonly version?: string }>
}

/**
 * Version claims naming a three.js release older than the pinned baseline. A
 * claim is the package name (`three`, `three.js`, `@types/three`) within one
 * line of a version below 0.186, so a historical API note such as `r184:` is
 * not a claim. Ranges (`^`, `~`, `>=`) count because their resolved version can
 * drift below the baseline.
 * @param text - one packaged file's contents.
 * @returns every matching claim, as written.
 */
function olderThreeClaims(text: string): string[] {
  const claims: string[] = []
  for (const match of text.matchAll(
    /\bthree(?:\.js)?\b[^\n]{0,60}?(?:\^|~|>=?|<=?)?\s*(0\.1(?:[0-7]\d|8[0-5]))(?:\.\d+)?\b/giu,
  )) claims.push(match[0])
  return claims
}

/** Every packaged text file, excluding the JPEG scorecard anchors. */
function packagedTextFiles(): string[] {
  return readdirSync(pack, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && !entry.name.endsWith('.jpg'))
    .map(entry => join(entry.parentPath, entry.name))
}

it('declares the scaffold baseline exactly', () => {
  const manifest = JSON.parse(readFileSync(join(scaffold, 'package.json'), 'utf8')) as DependencySection
  expect(manifest.dependencies?.three).toBe(BASELINE.three)
  expect(manifest.devDependencies?.['@types/three']).toBe(BASELINE.types)
  for (const version of [manifest.dependencies?.three, manifest.devDependencies?.['@types/three']]) {
    expect(version).not.toMatch(/^[\^~]/u)
  }
})

it('commits a lock that resolves exactly the scaffold baseline', () => {
  const lock = JSON.parse(readFileSync(join(scaffold, 'package-lock.json'), 'utf8')) as ScaffoldLock
  expect(lock.packages['']?.dependencies?.three).toBe(BASELINE.three)
  expect(lock.packages['']?.devDependencies?.['@types/three']).toBe(BASELINE.types)
  expect(lock.packages['node_modules/three']?.version).toBe(BASELINE.three)
  expect(lock.packages['node_modules/@types/three']?.version).toBe(BASELINE.types)
  expect(JSON.stringify(lock)).toContain(`three-${BASELINE.three}.tgz`)
  expect(JSON.stringify(lock)).toContain(`three-${BASELINE.types}.tgz`)
})

it('rejects any older three.js baseline claim in the packaged tree', () => {
  for (const file of packagedTextFiles()) {
    expect(olderThreeClaims(readFileSync(file, 'utf8')), relative(pack, file)).toEqual([])
  }
  for (const old of [
    '"three": "^0.184.0"',
    '"@types/three": "^0.184.1"',
    'targeting `three ^0.184`',
    'Three.js 0.184.0',
    'three ~0.185.2',
  ]) expect(olderThreeClaims(old), old).toHaveLength(1)
  for (const current of [
    `"three": "${BASELINE.three}"`,
    `"@types/three": "${BASELINE.types}"`,
    'targeting `three 0.186.1`',
    'since r184: RoomEnvironment() takes no args',
  ]) expect(olderThreeClaims(current), current).toEqual([])
})
