/** Validate the named-check contract without requiring a Unity installation on test hosts. */
import { spawnSync } from 'node:child_process'
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const example = fileURLToPath(new URL('../assets/game-studio-engine/examples/unity-combat', import.meta.url))
const passed = 'GAME_STUDIO_UNITY_OK unity=6000.3.26f1 bones=2 attacks=2 hits=2'

it('fails closed in a different checkout or with an unavailable Unity editor', () => {
  const executable = join(tmpdir(), 'missing-game-studio-editor', 'Unity')
  const runner = join(example, 'verify.mjs')
  const env = { ...process.env, UNITY_EDITOR: executable }
  const outside = spawnSync(process.execPath, [runner], { cwd: tmpdir(), env, encoding: 'utf8' })
  expect(outside.status).toBe(1)
  expect(outside.stderr).toContain('from the Unity game directory')
  const missing = spawnSync(process.execPath, [runner], { cwd: example, env, encoding: 'utf8' })
  expect(missing.status).toBe(1)
  expect(missing.stderr).toContain('ENOENT')
})

it.skipIf(process.platform === 'win32')('uses the Ticket directory and requires both editor success and a complete marker', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'game-studio-unity-'))
  const ticket = join(temp, 'unity ticket')
  const editor = join(temp, 'verified editor fixture')
  try {
    await cp(example, ticket, { recursive: true })
    await writeFile(editor, `#!/bin/sh
[ "$1" = "-batchmode" ] && [ "$2" = "-nographics" ] && [ "$3" = "-quit" ] || exit 8
[ "$4" = "-projectPath" ] && [ "$5" = "$PWD" ] || exit 9
[ "$6" = "-executeMethod" ] && [ "$7" = "GameStudio.Combat.StudioCombatSmoke.Run" ] || exit 10
[ "$8" = "-logFile" ] || exit 11
printf '%s\\n' "$STUDIO_EDITOR_RESULT" > "$9"
exit "$STUDIO_EDITOR_CODE"
`, { mode: 0o700 })
    function run(marker: string, code = '0') {
      return spawnSync(process.execPath, ['verify.mjs'], {
        cwd: ticket, encoding: 'utf8',
        env: { ...process.env, UNITY_EDITOR: editor, STUDIO_EDITOR_RESULT: marker, STUDIO_EDITOR_CODE: code },
      })
    }
    expect(run(passed)).toMatchObject({ status: 0, stdout: `${passed}\n` })
    expect(run('Editor opened without running the smoke')).toMatchObject({ status: 1 })
    expect(run(passed, '5')).toMatchObject({ status: 1 })
    expect(run(passed.replace('hits=2', 'hits=1'))).toMatchObject({ status: 1 })
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
})
