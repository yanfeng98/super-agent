/** A temporary scene library with two manifest rows, shared by the threejs package specs. */

import { cp, mkdir, mkdtemp, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Packaged assets root of this package. */
const assets = fileURLToPath(new URL('../assets/', import.meta.url))

/** One-image PNG: enough for the manifest and endpoint to recognize a browser-supported image. */
export const TINY_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

/** One manifest row, as a scene library packages it. */
export interface Row {
  id: string
  description: string
  upstream: string
  commit: string
  license: string
  preview: string
  entryCommand: string
  installCommand: string
  showcaseCommand: string
  showcaseUrl: string
  toolchain: Record<string, string>
  referenceMaterial: string[]
}

export const ALPHA: Row = {
  id: 'dsh-scene-alpha',
  description: 'Reuse the alpha showcase world: copy it into the workspace and open its loopback page.',
  upstream: 'example/alpha',
  commit: 'a'.repeat(40),
  license: 'LICENSE',
  preview: 'reference/preview.png',
  entryCommand: 'cp -R "<scene>" ./alpha',
  installCommand: 'npm install',
  showcaseCommand: 'npm run dev',
  showcaseUrl: 'http://localhost:5173/',
  toolchain: { three: '0.184.0', vite: '6.0.0' },
  referenceMaterial: ['reference/frame-01.png', 'reference/frame-02.png', 'shots/'],
}

export const BETA: Row = {
  id: 'dsh-scene-beta',
  description: 'Study the beta showcase world: its passes, phase order and verification battery.',
  upstream: 'example/beta',
  commit: 'b'.repeat(40),
  license: 'LICENSE',
  preview: 'reference/preview.png',
  entryCommand: 'cp -R "<scene>" ./beta',
  installCommand: 'pnpm install',
  showcaseCommand: 'npm run serve',
  showcaseUrl: 'https://127.0.0.1:4173/',
  toolchain: { three: '0.184.0' },
  referenceMaterial: ['reference/frame-01.png', 'shots/'],
}

/**
 * Copy the packaged entries into a temporary root with an empty scene library.
 *
 * The shipped scene snapshot is 175 MB, so a test that edits the manifest starts from the router and the
 * reconstruction skill and ships the scene directories it needs; only the shipped-catalog tests read the
 * packaged library.
 */
export async function relocatedAssets(prefix: string): Promise<{ root: string; scenes: string }> {
  const root = await mkdtemp(join(tmpdir(), prefix))
  const entries = (await readdir(assets, { withFileTypes: true })).filter(entry => entry.isDirectory() && entry.name !== 'scenes')
  for (const entry of entries) await cp(join(assets, entry.name), join(root, entry.name), { recursive: true })
  await mkdir(join(root, 'scenes'), { recursive: true })
  await writeFile(join(root, 'scenes', 'manifest.json'), '{\n  "scenes": []\n}\n')
  return { root, scenes: join(root, 'scenes') }
}

/** Write one manifest document holding the given rows. */
export async function writeManifest(sceneRoot: string, rows: readonly unknown[]): Promise<void> {
  await writeFile(join(sceneRoot, 'manifest.json'), `${JSON.stringify({ scenes: rows }, null, 2)}\n`)
}

/**
 * Ship one scene directory with the files its row names.
 *
 * Image material carries PNG bytes and a declared directory ships two phase directories with one
 * screenshot and one metric file each; every other declared file is plain text.
 */
export async function shipScene(sceneRoot: string, row: Row): Promise<void> {
  const directory = join(sceneRoot, row.id)
  await mkdir(directory, { recursive: true })
  await writeFile(join(directory, row.license), 'Upstream license notice.\n')
  for (const material of row.referenceMaterial) {
    const target = join(directory, material)
    if (material.endsWith('/')) {
      for (const phase of ['phase-2', 'phase-1']) {
        await mkdir(join(target, phase), { recursive: true })
        await writeFile(join(target, phase, `${phase}-gate.png`), TINY_PNG)
        await writeFile(join(target, phase, `${phase}-metrics.json`), '{}\n')
      }
      continue
    }
    await mkdir(join(target, '..'), { recursive: true })
    await writeFile(target, material.endsWith('.png') ? TINY_PNG : 'material\n')
  }
  await mkdir(join(directory, row.preview, '..'), { recursive: true })
  await writeFile(join(directory, row.preview), TINY_PNG)
}

/** Ship two manifest rows and their directories. */
export async function shipTwoScenes(sceneRoot: string): Promise<void> {
  await shipScene(sceneRoot, ALPHA)
  await shipScene(sceneRoot, BETA)
  await writeManifest(sceneRoot, [ALPHA, BETA])
}
