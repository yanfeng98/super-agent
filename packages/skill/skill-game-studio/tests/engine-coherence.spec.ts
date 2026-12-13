/** Verify static engine comparisons and demonstrate that absent evidence stays unverified. */
import { expect, it } from 'vitest'
import { inspectEngineCoherence } from '../src/engine-coherence.ts'

function game(files: Record<string, string>) {
  return {
    async entries(path: string) {
      const prefix = path ? path + '/' : ''
      return Object.keys(files).filter(file => file.startsWith(prefix) && !file.slice(prefix.length).includes('/'))
        .map(file => ({ name: file.slice(prefix.length), type: 'file' as const }))
    },
    async text(path: string) { return files[path]! },
  }
}

it('compares Godot renderer, physics, preset and runner from the selected Executor command map', async () => {
  const project = game({
    'project.yaml': [
      'engine:', '  name: Godot', '  version: "4.7.2"', '  rendering: Forward+', '  physics: Jolt Physics',
      'commands:', '  build:', '    windows: godot --export-release "Windows Desktop"', '    default: godot --export-release "Linux Desktop"',
      '  test: godot --headless -s res://addons/gdUnit4/test.gd',
    ].join('\n'),
    'project.godot': '[application]\nconfig/features=PackedStringArray("4.7", "GL Compatibility")\n' +
      '[rendering]\nrenderer/rendering_method.mobile="forward_plus"\nrenderer/rendering_method="gl_compatibility"\n' +
      '[physics]\n3d/physics_engine="Jolt Physics"\n',
    'export_presets.cfg': '[preset.0]\nname="Windows Desktop"\n',
    'addons/gdUnit4/test.gd': 'extends SceneTree\n',
  })
  const windows = await inspectEngineCoherence(project, { platform: 'windows', installedVersion: '4.7.2.stable.official' })
  expect(windows).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: 'version.project', result: 'MATCH' }),
    expect.objectContaining({ id: 'version.installed', result: 'MATCH' }),
    expect.objectContaining({ id: 'godot.rendering', result: 'DIFFERS' }),
    expect.objectContaining({ id: 'godot.physics', result: 'MATCH' }),
    expect.objectContaining({ id: 'godot.export', result: 'MATCH' }),
    expect.objectContaining({ id: 'commands.test', result: 'MATCH' }),
  ]))
  const linux = await inspectEngineCoherence(project, { platform: 'linux' })
  expect(linux).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: 'godot.export', result: 'DIFFERS' }),
    expect.objectContaining({ id: 'version.installed', result: 'NOT CHECKED' }),
  ]))
})

it('handles Unity marketing versions, Unreal source associations and the declared Web bundler', async () => {
  const unity = game({
    'project.yaml': 'engine:\n  name: Unity\n  version: "6.3 LTS"\n',
    'ProjectSettings/ProjectVersion.txt': 'm_EditorVersion: 6000.3.26f1\n',
  })
  const unreal = game({
    'project.yaml': 'engine:\n  name: Unreal Engine\n  version: "5.8"\n',
    'Arena.uproject': JSON.stringify({ EngineAssociation: '{a1312a32-d621-452b-a99b-f90950b01bb0}' }),
  })
  const web = game({
    'project.yaml': 'engine:\n  name: Web\n  version: "5.105.1"\ncommands:\n  build: npm run build\n  test: npm test\n',
    'package.json': JSON.stringify({ scripts: { build: 'webpack --mode production' }, devDependencies: { webpack: '^5.105.1', vite: '8.3.4' } }),
    'npm-shrinkwrap.json': JSON.stringify({ packages: { 'node_modules/webpack': { version: '5.105.1' } } }),
  })
  const check = (fixture: ReturnType<typeof game>) => inspectEngineCoherence(fixture, { platform: 'linux' })
  expect(await check(unity)).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'version.project', result: 'MATCH' })]))
  expect(await check(unreal)).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'version.project', result: 'NOT CHECKED' })]))
  const webPackDetail: unknown = expect.stringContaining('for webpack')
  expect(await check(web)).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: 'version.project', result: 'MATCH', detail: webPackDetail }),
    expect.objectContaining({ id: 'commands.build', result: 'MATCH' }),
    expect.objectContaining({ id: 'commands.test', result: 'DIFFERS' }),
  ]))
})

it('reports a tier B engine as recorded but not automatically checked', async () => {
  const project = game({
    'project.yaml': 'engine:\n  name: Ebitengine\n  version: "2.10.6"\ncommands:\n  build: go build ./cmd/game\n',
    'go.mod': 'module game\nrequire github.com/hajimehoshi/ebiten/v2 v2.10.6\n',
  })
  const findings = await inspectEngineCoherence(project, { platform: 'linux' })
  expect(findings).toEqual([
    expect.objectContaining({ id: 'engine', result: 'MATCH' }),
    expect.objectContaining({ id: 'version.project', result: 'NOT CHECKED' }),
    expect.objectContaining({ id: 'commands.build', result: 'NOT CHECKED' }),
    expect.objectContaining({ id: 'commands.test', result: 'NOT CHECKED' }),
  ])
  expect(findings[0]?.detail).toContain('tier B')
})
