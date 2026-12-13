/** Verify the reviewed content corrections that ship as kit overrides. */
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const references = fileURLToPath(new URL(
  '../assets/implementation-kit/skills/game-studio-implementation/references/',
  import.meta.url,
))
const kit = fileURLToPath(new URL('../assets/implementation-kit/', import.meta.url))

/** Read one kit reference file. */
async function read(...parts: string[]): Promise<string> {
  return readFile(join(references, ...parts), 'utf8')
}

it('K2 checks the backup rename before the main save is replaced', async () => {
  const guide = await read('disciplines', 'save-systems', 'guide.md')
  expect(guide).toContain('var backup := DirAccess.rename_absolute')
  expect(guide).toContain('if backup != OK:')
  expect(guide).toContain('save backup failed')
})

it('K3 sets the camera rotation flag the roll depends on', async () => {
  const guide = await read('disciplines', 'game-feel', 'guide.md')
  expect(guide).toContain('ignore_rotation = false')
})

it('K4 completes the manifest and separates generation timing', async () => {
  const manifest = JSON.parse(await read('disciplines', 'create-game-assets', 'assets', 'asset-manifest.json')) as {
    schema_version: number
    art_direction_brief: string
    assets: {
      state: string
      variant: string
      collision: string
      palette: string[]
      source: { origin: string; generation_timing: string }
    }[]
  }
  expect(manifest.schema_version).toBe(2)
  expect(manifest.art_direction_brief).toBe('assets/art-direction-brief.md')
  const asset = manifest.assets[0]!
  expect(asset.state.length).toBeGreaterThan(0)
  expect(asset.variant.length).toBeGreaterThan(0)
  expect(asset.collision.length).toBeGreaterThan(0)
  expect(asset.palette.length).toBeGreaterThan(0)
  expect(asset.source.origin.length).toBeGreaterThan(0)
  expect(asset.source.generation_timing).toBe('pre-generated')
  const guide = await read('disciplines', 'create-game-assets', 'guide.md')
  expect(guide).toContain('pre-generated (created before the build)')
  expect(guide).toContain('live-generated')
})

it('K6 supplies the required key argument and the current package versions', async () => {
  const guide = await read('engines', 'unity', 'unity-input-system', 'guide.md')
  expect(guide).toContain('simulate_key Space')
  expect(guide).toContain('`key` is required')
  expect(guide).not.toContain('--query')
  expect(guide).toContain('1.20.2')
  expect(guide).toContain('com.unity.pipeline@1.1')
})

it('K7 stops contradicting itself about the build account permissions', async () => {
  const guide = await read('workflows', 'steam-publish', 'guide.md')
  expect(guide).not.toContain('can do without')
  expect(guide).toContain('grant it to the account')
})

it('C1 documents the Godot 4.7 stretch default without erasing older projects', async () => {
  const guide = await read('engines', 'godot', 'godot-ui-control', 'guide.md')
  expect(guide).toContain('canvas_items')
  expect(guide).toContain('older project can still record')
})

it('C2 makes the attack range consistent with the code', async () => {
  const guide = await read('disciplines', 'audio-design', 'guide.md')
  expect(guide).toContain('20-2000 µs; 2 ms is the maximum')
  expect(guide).not.toContain('up to ~10 ms')
})

it('C3 hands deckbuilder map generation to the owning topic', async () => {
  const guide = await read('genres', 'card-game', 'guide.md')
  expect(guide).toContain('**Handoff:**')
  expect(guide).toContain('procedural-gen')
})

it('C4 keeps Physics2D.OverlapCollider as the supported API', async () => {
  const guide = await read('engines', 'unity', 'unity-physics', 'guide.md')
  expect(guide).toContain('not obsolete in 6000.3')
  expect(guide).toContain('keep `OverlapCollider`')
})

it('keeps every override represented in the catalog and the file record', async () => {
  const catalog = JSON.parse(await readFile(join(kit, 'upstream', 'catalog.json'), 'utf8')) as {
    topics: { id: string; modified?: boolean }[]
  }
  const record = JSON.parse(await readFile(join(kit, 'upstream', 'upstream.json'), 'utf8')) as {
    files: { path: string; modified?: boolean }[]
  }
  const modifiedTopics = new Set(catalog.topics.filter(topic => topic.modified === true).map(topic => topic.id))
  const modifiedFiles = record.files.filter(file => file.modified === true).map(file => file.path)
  expect(modifiedFiles.length).toBeGreaterThan(10)
  for (const topic of ['save-systems', 'game-feel', 'create-game-assets', 'unity-input-system', 'steam-publish', 'unity-physics', 'godot-ui-control', 'audio-design', 'card-game']) {
    expect(modifiedTopics.has(topic), topic).toBe(true)
  }
  expect(modifiedFiles).toContain('references/disciplines/create-game-assets/scripts/asset_report.py')
  const overrides = (record as unknown as { overrides: { path: string }[] }).overrides
  expect(overrides).toHaveLength(13)
  for (const override of overrides) expect(modifiedFiles, override.path).toContain(override.path)
})

it('resolves every scripts/ path a guide names, including sibling topics', async () => {
  const files = (await readdir(references, { recursive: true })).map(file => file.replaceAll('\\', '/'))
  let checked = 0
  for (const file of files.filter(entry => entry.endsWith('guide.md'))) {
    const body = await readFile(join(references, file), 'utf8')
    for (const match of body.matchAll(/(?<![\w/.-])(scripts\/[A-Za-z0-9_./-]+\.(?:py|mjs|sh))/gu)) {
      const target = join(dirname(join(references, file)), match[1]!)
      expect(existsSync(target), `${file} -> ${match[1]}`).toBe(true)
      checked++
    }
  }
  expect(checked).toBeGreaterThan(5)
})
