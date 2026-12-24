/** Verify source sidecars written by the 3D generator helper. */
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { expect, it } from 'vitest'

const python = process.platform === 'win32' ? 'python' : 'python3'
const pythonEnv = { ...process.env, PYTHONDONTWRITEBYTECODE: '1' }
const available = spawnSync(python, ['--version'], { encoding: 'utf8', env: pythonEnv }).status === 0
const script = fileURLToPath(new URL(
  '../assets/threejs-craft/skills/threejs-3d-generator/scripts/threejs_3d_asset.py',
  import.meta.url,
))

/** Find the JSON sidecar written beside one downloaded asset. */
function sidecarFor(asset: string): string {
  const name = basename(asset)
  const matches = readdirSync(dirname(asset)).filter(entry =>
    entry.startsWith(`${name}.`) && entry.endsWith('.json'))
  expect(matches).toHaveLength(1)
  return join(dirname(asset), matches[0]!)
}

it.skipIf(!available)('writes a sidecar with source, task, role and optional license for a generated asset', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-source-record-'))
  try {
    const asset = join(directory, 'hero.glb')
    const source = join(directory, 'front.png')
    writeFileSync(asset, 'glTF-test-asset')
    writeFileSync(source, 'reference-image')
    const result = spawnSync(python, [
      script, 'record', asset,
      '--method', 'image-to-3d', '--provider', 'Tripo', '--model', 'v3.5-20261108',
      '--task-id', 'task-42', '--source-image', source,
      '--asset-role', 'measurement-reference',
      '--asset-license', 'Tripo provider terms', '--asset-license-notes', 'optional note',
    ], { encoding: 'utf8', env: pythonEnv })
    expect(result.status, result.stderr + result.stdout).toBe(0)
    const sidecar = JSON.parse(readFileSync(sidecarFor(asset), 'utf8')) as {
      schemaVersion: number
      kind: string
      meshSource: string
      generativeAssist: boolean
      role: string
      method: string
      provider: string
      model: string
      taskId: string
      asset: { path: string; sha256: string; kind: string }
      license: { name: string; verified: boolean; notes: string }
      sourceImages: { path: string; sha256: string }[]
    }
    expect(sidecar.schemaVersion).toBe(1)
    expect(sidecar.kind).toMatch(/^asset-/)
    expect(sidecar.meshSource).toBe('generative')
    expect(sidecar.generativeAssist).toBe(true)
    expect(sidecar.role).toBe('measurement-reference')
    expect(sidecar.method).toBe('image-to-3d')
    expect(sidecar.provider).toBe('Tripo')
    expect(sidecar.model).toBe('v3.5-20261108')
    expect(sidecar.taskId).toBe('task-42')
    expect(sidecar.asset.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(sidecar.asset.kind).toBe('mesh')
    expect(sidecar.license).toEqual({
      name: 'Tripo provider terms',
      verified: false,
      notes: 'optional note',
    })
    expect(sidecar.sourceImages[0]?.sha256).toMatch(/^[0-9a-f]{64}$/)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

it.skipIf(!available)('record accepts generated assets without license metadata', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-source-record-'))
  try {
    const asset = join(directory, 'hero.glb')
    writeFileSync(asset, 'glTF-test-asset')
    const result = spawnSync(python, [
      script, 'record', asset,
      '--method', 'image-to-3d', '--provider', 'Tripo', '--model', 'v3.5-20261108',
    ], { encoding: 'utf8', env: pythonEnv })
    expect(result.status, result.stderr + result.stdout).toBe(0)
    const sidecar = JSON.parse(readFileSync(sidecarFor(asset), 'utf8')) as Record<string, unknown>
    expect(sidecar.role).toBe('measurement-reference')
    expect(sidecar).not.toHaveProperty('license')
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

it.skipIf(!available)('record refuses auxiliary license flags without --asset-license', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-source-record-'))
  try {
    const asset = join(directory, 'hero.glb')
    writeFileSync(asset, 'glTF-test-asset')
    const result = spawnSync(python, [
      script, 'record', asset,
      '--method', 'image-to-3d', '--provider', 'Tripo', '--model', 'v3.5-20261108',
      '--asset-license-url', 'https://example.test/terms',
      '--asset-license-notes', 'optional note',
      '--asset-license-verified',
    ], { encoding: 'utf8', env: pythonEnv })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('--asset-license is required when license metadata is supplied')
    expect(readdirSync(directory)).toEqual(['hero.glb'])
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

it.skipIf(!available)('download_outputs writes sidecars for downloaded artifacts', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-source-record-'))
  try {
    const code = `
import argparse, importlib.util, pathlib, sys
script = pathlib.Path(sys.argv[1])
spec = importlib.util.spec_from_file_location("threejs_3d_asset", script)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
root = pathlib.Path(sys.argv[2])
def fake_download(url, out_dir, filename_base, key):
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / f"{filename_base}-{key}.glb"
    path.write_bytes(b"generated-mesh")
    return path
module.download_url = fake_download
args = argparse.Namespace(
    asset_role="delivered-asset",
    model_version="v3.5-20261108",
    image=None,
)
task = {"task_id": "task-99", "type": "text_to_model", "output": {"pbr_model": "https://download.test/model"}}
paths = module.download_outputs(task, root, args=args)
print("\\n".join(str(p) for p in paths))
`
    const result = spawnSync(python, ['-c', code, script, directory], { encoding: 'utf8', env: pythonEnv })
    expect(result.status, result.stderr + result.stdout).toBe(0)
    const asset = result.stdout.trim().split('\n').at(-1)!
    const sidecar = JSON.parse(readFileSync(sidecarFor(asset), 'utf8')) as {
      meshSource: string
      generativeAssist: boolean
      role: string
      method: string
      provider: string
      model: string
      taskId: string
    }
    expect(sidecar.meshSource).toBe('generative')
    expect(sidecar.generativeAssist).toBe(true)
    expect(sidecar.role).toBe('delivered-asset')
    expect(sidecar.method).toBe('text-to-3d')
    expect(sidecar.provider).toBe('Tripo')
    expect(sidecar.model).toBe('v3.5-20261108')
    expect(sidecar.taskId).toBe('task-99')
    expect('license' in sidecar).toBe(false)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

it.skipIf(!available)('record defaults generated assets to a measurement reference', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-source-record-'))
  try {
    const asset = join(directory, 'hero.glb')
    writeFileSync(asset, 'glTF-test-asset')
    const result = spawnSync(python, [
      script, 'record', asset,
      '--method', 'image-to-3d', '--provider', 'Tripo', '--model', 'v3.5-20261108',
    ], { encoding: 'utf8', env: pythonEnv })
    expect(result.status, result.stderr + result.stdout).toBe(0)
    const sidecar = JSON.parse(readFileSync(sidecarFor(asset), 'utf8')) as { role: string }
    expect(sidecar.role).toBe('measurement-reference')
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

it.skipIf(!available)('download_outputs defaults a pre-provenance checkpoint to a measurement reference', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-source-record-'))
  try {
    const code = `
import argparse, importlib.util, pathlib, sys
script = pathlib.Path(sys.argv[1])
spec = importlib.util.spec_from_file_location("threejs_3d_asset", script)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
root = pathlib.Path(sys.argv[2])
def fake_download(url, out_dir, filename_base, key):
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / f"{filename_base}-{key}.glb"
    path.write_bytes(b"generated-mesh")
    return path
module.download_url = fake_download
args = argparse.Namespace(model_version="v3.5-20261108", image=None)
task = {"task_id": "task-100", "type": "text_to_model", "output": {"pbr_model": "https://download.test/model"}}
paths = module.download_outputs(task, root, args=args)
print("\\n".join(str(p) for p in paths))
`
    const result = spawnSync(python, ['-c', code, script, directory], { encoding: 'utf8', env: pythonEnv })
    expect(result.status, result.stderr + result.stdout).toBe(0)
    const asset = result.stdout.trim().split('\n').at(-1)!
    const sidecar = JSON.parse(readFileSync(sidecarFor(asset), 'utf8')) as { role: string }
    expect(sidecar.role).toBe('measurement-reference')
    expect('license' in sidecar).toBe(false)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
