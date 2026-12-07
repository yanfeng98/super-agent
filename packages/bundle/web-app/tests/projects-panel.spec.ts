/** The Projects panel ships in the Web bundle beside the scene library provider it reads. */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'
import { expect, it } from 'vitest'

const bundleRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const PROJECTS_ROW = { id: 'ui-projects', name: '@deepseek-ai/dsh-client-ui-projects' }
const SCENE_LIBRARY_ROW = { id: 'skill-threejs', name: '@deepseek-ai/dsh-skill-threejs' }

interface PatchRow {
  readonly id: string
  readonly name: string
  readonly disabled?: unknown
}

/** Plugin rows of the Web bundle's profile-wide patch layer. */
function bundleRows(): PatchRow[] {
  return loadOverlayPatches('projects-panel', fileURLToPath(new URL('../cordis.patch.yml', import.meta.url)))
    .flatMap(patch => patch.insert ?? [])
}

/**
 * Read one workspace package manifest from the bundle.
 * @param relative - package directory below `packages/`.
 * @returns the parsed manifest.
 */
function manifest(relative: string): { dependencies?: Record<string, string>; dsh?: { client?: { platform?: string } } } {
  return JSON.parse(readFileSync(resolve(bundleRoot, '../../..', 'packages', relative, 'package.json'), 'utf8')) as never
}

it('mounts the Projects panel row and its scene library provider in every Web profile', () => {
  const rows = bundleRows()
  // The bundle patch is the layer every Web profile (including Desktop) starts from.
  expect(rows.filter(row => row.id === PROJECTS_ROW.id)).toEqual([PROJECTS_ROW])
  expect(rows.filter(row => row.id === SCENE_LIBRARY_ROW.id)).toEqual([SCENE_LIBRARY_ROW])
  // Nothing disables the row for a profile: an entry that cannot work without the Remote is the
  // panel plugin's own concern, not a profile switch.
  expect(rows.find(row => row.id === PROJECTS_ROW.id)?.disabled).toBeUndefined()
})

it('declares the client row package as a Web bundle dependency with a browser face', () => {
  const bundle = manifest('bundle/web-app')
  expect(bundle.dependencies?.[PROJECTS_ROW.name]).toBe('workspace:*')
  const client = manifest('client/ui-projects')
  expect(client.dsh?.client?.platform).toBe('web')
})
