/** Run the packaged Unity smoke from the current project directory. */
import { spawnSync } from 'node:child_process'
import { closeSync, existsSync, fstatSync, mkdtempSync, openSync, readSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const project = process.cwd()
const editor = process.env.UNITY_EDITOR || (process.platform === 'win32' ? 'Unity.exe' : 'Unity')
const entry = 'GameStudio.Combat.StudioCombatSmoke.Run'

function logTail(path) {
  if (!existsSync(path)) return ''
  const file = openSync(path, 'r')
  try {
    const size = fstatSync(file).size
    const buffer = Buffer.alloc(Math.min(size, 128 * 1024))
    const read = readSync(file, buffer, 0, buffer.length, size - buffer.length)
    return buffer.toString('utf8', 0, read)
  } finally {
    closeSync(file)
  }
}

function verify() {
  if (!existsSync(join(project, 'ProjectSettings/ProjectVersion.txt'))
    || !existsSync(join(project, 'Assets/Editor/StudioCombatSmoke.cs'))) {
    console.error('Run this check from the Unity game directory containing the installed StudioCombatSmoke example.')
    return 1
  }

  const temporary = mkdtempSync(join(tmpdir(), 'game-studio-unity-'))
  const log = join(temporary, 'Unity.log')
  try {
    const result = spawnSync(editor, [
      '-batchmode', '-nographics', '-quit', '-projectPath', project, '-executeMethod', entry, '-logFile', log,
    ], { timeout: 480_000, encoding: 'utf8', windowsHide: true, maxBuffer: 2 * 1024 * 1024 })
    const output = logTail(log)
    const marker = /^GAME_STUDIO_UNITY_OK unity=\d+\.\d+\.\d+[a-z]\d+ bones=2 attacks=2 hits=2\r?$/mu.exec(output)?.[0]
    if (result.status === 0 && marker) {
      console.log(marker.trim())
      return 0
    }

    if (output) console.error(output.slice(-10_000).trim())
    if (result.stderr?.trim()) console.error(result.stderr.trim())
    if (result.error?.code === 'ENOENT') {
      console.error(`Unity smoke unverified (${result.error.message}). Set UNITY_EDITOR to the licensed editor executable.`)
    } else {
      const detail = result.error?.message ?? (result.signal || `exit ${result.status}`)
      console.error(`Unity smoke failed (${detail}). A successful editor exit and complete verification marker are both required.`)
    }
    return 1
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
}

process.exitCode = verify()
