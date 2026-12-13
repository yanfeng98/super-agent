/** Run the packaged Python checkers against small fixtures, including the reviewed K1/K5 corrections. */
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, expect, it } from 'vitest'

const root = fileURLToPath(new URL('../assets/', import.meta.url))
const python = process.platform === 'win32' ? 'python' : 'python3'
const available = spawnSync(python, ['--version'], { encoding: 'utf8' }).status === 0
const godotCheck = join(root, 'game-studio-engine/checks/check_godot_project.py')
const unityCheck = join(root, 'game-studio-engine/checks/check_unity_project.py')
const unitySizeCheck = join(root, 'game-studio-engine/checks/check_unity_build_size.py')
const docsCheck = join(root, 'game-studio-design/checks/check_docs.py')
const steamCheck = join(root, 'game-studio-release/checks/check_steam_build.py')
const kitGodotCheck = join(root, 'implementation-kit/skills/game-studio-implementation/references/engines/godot/godot-nodes-scenes/scripts/check_godot_project.py')
const assetReport = join(root, 'implementation-kit/skills/game-studio-implementation/references/disciplines/create-game-assets/scripts/asset_report.py')
const directories: string[] = []

afterEach(async () => {
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true })
})

/** Make one temporary fixture directory. */
async function fixture(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-studio-check-'))
  directories.push(directory)
  return directory
}

/** Write one fixture file, creating its parents. */
async function put(directory: string, path: string, contents: string | Uint8Array): Promise<void> {
  const target = join(directory, path)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, contents)
}

/** Run one checker. */
function run(script: string, args: string[]) {
  return spawnSync(python, [script, ...args], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 })
}

it.skipIf(!available)('reports a missing preload() as an error, not a warning', async () => {
  const project = await fixture()
  await put(project, 'project.godot', 'config_version=5\n\n[application]\nconfig/name="Fixture"\nrun/main_scene="res://main.tscn"\n')
  await put(project, 'main.tscn', '[gd_scene load_steps=1 format=3]\n\n[node name="Main" type="Node2D"]\n')
  await put(project, 'player.gd', 'extends Node2D\nconst Missing = preload("res://missing.tscn")\n')
  const result = run(godotCheck, [project, '--json'])
  expect(result.status, result.stderr).toBe(1)
  const report = JSON.parse(result.stdout) as { errors: { code: string; message: string }[]; error_count: number }
  expect(report.error_count).toBeGreaterThan(0)
  expect(report.errors.some(item => item.code === 'script-path-missing' && item.message.includes('preload'))).toBe(true)

  const kit = run(kitGodotCheck, [project, '--json'])
  expect(kit.status, kit.stderr).toBe(1)
  expect(kit.stdout).toContain('preload')
})

it.skipIf(!available)('rejects a fully transparent PNG that only passes size and alpha checks', async () => {
  const directory = await fixture()
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAAJ0lEQVR4nO3BAQ0AAADCoPdPbQ43oAAAAAAAAAAAAAAAAAAAAIB3A0BAAAGP8slRAAAAAElFTkSuQmCC',
    'base64',
  )
  await put(directory, 'blank.png', png)
  const result = run(assetReport, [join(directory, 'blank.png'), '--expect-size', '64x64', '--require-alpha'])
  expect(result.status, result.stderr).toBe(1)
  expect(result.stdout).toContain('content bounds')
})

it.skipIf(!available)('fails a Steam build with no depots', async () => {
  const directory = await fixture()
  await put(directory, 'app_build_123456.vdf', '"AppBuild"\n{\n  "AppID" "123456"\n  "Depots"\n  {\n  }\n}\n')
  const result = run(steamCheck, [join(directory, 'app_build_123456.vdf')])
  expect(result.status, result.stderr).toBe(1)
  expect(result.stdout).toContain('no depots')
})

it.skipIf(!available)('turns a docs warning into a failure only in strict mode', async () => {
  const directory = await fixture()
  await put(directory, 'GDD.md', '# Game\n\n| Feature | Status |\n| --- | --- |\n| Combat | design |\n')
  const relaxed = run(docsCheck, [directory])
  expect(relaxed.status, relaxed.stderr).toBe(0)
  const strict = run(docsCheck, [directory, '--strict'])
  expect(strict.status, strict.stderr).toBe(1)
  expect(strict.stdout).toContain('WARNING')
})

it.skipIf(!available)('documents usage for the Unity checkers', () => {
  for (const script of [unityCheck, unitySizeCheck]) {
    const result = run(script, ['--help'])
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain('usage')
  }
})
