/** The native WorkBuddy connector is part of the shipped Web bundle, not an optional per-profile install. */

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'
import { describe, expect, it } from 'vitest'

const bundleRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repositoryRoot = resolve(bundleRoot, '../../..')
const pluginRoot = resolve(repositoryRoot, 'apps/web/native/dsh-connect-workbuddy')
const ROW_ID = 'dsh-connect-workbuddy'

interface Manifest {
  name?: string
  private?: boolean
  icon?: string
  exports?: Record<string, unknown>
  dependencies?: Record<string, string>
  dsh?: { client?: { platform?: string } }
}

interface PatchRow {
  id?: string
  name?: string
  group?: boolean
  config?: unknown
  disabled?: unknown
}

function manifestOf(directory: string): Manifest {
  return JSON.parse(readFileSync(resolve(directory, 'package.json'), 'utf8')) as Manifest
}

/** Every row one patch file inserts, including children of inserted groups. */
function insertedRows(patchPath: string): PatchRow[] {
  const flatten = (rows: readonly PatchRow[]): PatchRow[] => rows.flatMap(row => [
    row,
    ...row.group === true && Array.isArray(row.config) ? flatten(row.config as PatchRow[]) : [],
  ])
  return loadOverlayPatches('workbuddy-bundle', patchPath)
    .flatMap(patch => flatten((patch.insert ?? []) as PatchRow[]))
}

describe('built-in WorkBuddy connector', () => {
  it('declares the vendored plugin as a Web bundle dependency', () => {
    expect(manifestOf(bundleRoot).dependencies?.[ROW_ID]).toBe('workspace:*')
  })

  it('inserts the row once with the package defaults and no configuration override', () => {
    const rows = insertedRows(resolve(bundleRoot, 'cordis.patch.yml')).filter(row => row.id === ROW_ID)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toEqual({ id: ROW_ID, name: ROW_ID })
  })

  it('ships a native Host and browser package under the same module identity as the row', () => {
    const manifest = manifestOf(pluginRoot)
    expect(manifest.name).toBe(ROW_ID)
    expect(manifest.private).toBe(true)
    expect(manifest.exports?.['./client']).toBe('./lib/client.js')
    expect(manifest.dsh?.client?.platform).toBe('web')
    expect(manifest.icon).toMatch(/\.png$/)
    const pluginRows = insertedRows(resolve(pluginRoot, 'cordis.patch.yml')).filter(row => row.id === ROW_ID)
    expect(pluginRows).toEqual([{ id: ROW_ID, name: ROW_ID }])
  })

  it.each(['base', 'headless', 'sdk-app', 'sdk-minimal', 'acp-app'])(
    'leaves the %s bundle without the connector, so no other shipped profile selects it',
    (bundle) => {
      const directory = resolve(repositoryRoot, 'packages/bundle', bundle)
      expect(manifestOf(directory).dependencies ?? {}).not.toHaveProperty(ROW_ID)
      expect(insertedRows(resolve(directory, 'cordis.patch.yml')).some(row => row.name === ROW_ID)).toBe(false)
    },
  )
})
