/** Exercise the Unreal check wrapper with separate build-tool and editor fixtures. */
import { spawnSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const example = fileURLToPath(new URL('../assets/game-studio-engine/examples/unreal-combat', import.meta.url))
const containing = (text: string): unknown => expect.stringContaining(text)
const runner = join(example, 'verify.mjs')
const marker = 'GAME_STUDIO_UNREAL_OK unreal=5.8.3 joints=2 attacks=2 hits=2'

it('refuses to run the check without a workspace and configured Unreal installation', () => {
  const env = { ...process.env, UNREAL_ENGINE_ROOT: '' }
  const outside = spawnSync(process.execPath, [runner], { cwd: tmpdir(), env, encoding: 'utf8' })
  expect(outside).toMatchObject({ status: 1, stderr: containing('from the Unreal game directory') })
  const missing = spawnSync(process.execPath, [runner], { cwd: example, env, encoding: 'utf8' })
  expect(missing).toMatchObject({ status: 1, stderr: containing('UNREAL_ENGINE_ROOT') })
})

it.skipIf(process.platform !== 'linux' || process.arch !== 'x64')('builds the current worktree before requiring fresh commandlet evidence', async () => {
  const root = await mkdtemp(join(tmpdir(), 'unreal-smoke-'))
  const ticket = join(root, 'combat worktree')
  const engine = join(root, 'engine installation')
  const binaries = join(engine, 'Engine', 'Binaries')
  const dotnet = join(binaries, 'ThirdParty/DotNet/10.0/linux-x64/dotnet')
  const editor = join(binaries, 'Linux', 'UnrealEditor')
  const ubt = join(binaries, 'DotNET/UnrealBuildTool/UnrealBuildTool.dll')
  try {
    await cp(example, ticket, { recursive: true })
    for (const directory of [dirname(dotnet), dirname(editor), dirname(ubt)]) await mkdir(directory, { recursive: true })
    await writeFile(ubt, 'UnrealBuildTool fixture')
    await writeFile(dotnet, `#!/bin/sh
[ -f "$1" ] && [ "$2" = StudioCombatEditor ] && [ "$3" = Linux ] && [ "$4" = Development ] || exit 8
[ "$5" = "-Project=$(pwd -P)/StudioCombat.uproject" ] || exit 9
echo "Starting build"
exit "$SMOKE_BUILD_CODE"
`, { mode: 0o700 })
    await writeFile(editor, `#!/bin/sh
[ "$1" = "$(pwd -P)/StudioCombat.uproject" ] && [ "$2" = "-run=StudioCombatSmoke" ] || exit 10
echo "Starting commandlet"
if [ -n "$SMOKE_MARKER" ]; then printf '%s' "$SMOKE_MARKER" > "$DSH_STUDIO_UNREAL_EVIDENCE"; fi
exit "$SMOKE_EDITOR_CODE"
`, { mode: 0o700 })
    function run(build: number, commandlet: number, evidence: string) {
      return spawnSync(process.execPath, ['verify.mjs'], {
        cwd: ticket, encoding: 'utf8', env: {
          ...process.env, UNREAL_ENGINE_ROOT: engine, UNREAL_DOTNET: '',
          SMOKE_BUILD_CODE: String(build), SMOKE_EDITOR_CODE: String(commandlet), SMOKE_MARKER: evidence,
        },
      })
    }
    expect(run(3, 0, marker)).toMatchObject({ status: 1, stderr: containing('UnrealBuildTool failed') })
    expect(run(0, 8, marker)).toMatchObject({ status: 1, stderr: containing('Unreal commandlet failed') })
    expect(run(0, 0, '')).toMatchObject({ status: 1, stderr: containing('did not produce complete') })
    expect(run(0, 0, marker.replace('5.8.3', '5.7.0'))).toMatchObject({ status: 1 })
    expect(run(0, 0, marker)).toMatchObject({ status: 0, stdout: `${marker}\n` })
    expect(run(0, 0, '')).toMatchObject({ status: 1 })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
