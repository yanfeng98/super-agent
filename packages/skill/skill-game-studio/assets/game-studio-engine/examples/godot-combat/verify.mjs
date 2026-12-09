/** Verify the Godot combat sample against the installed native engine. */
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const { values } = parseArgs({ options: { head: { type: 'boolean' } } })
const project = process.cwd()
const godot = process.env.GODOT_BIN || (process.platform === 'win32' ? 'godot.exe' : 'godot')
const marker = 'GAME_STUDIO_GODOT_OK bones=2 attacks=2 hits=2'
const git = (...args) => execFileSync('git', args, { cwd: project, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

function reviewedHead() {
  const files = ['project.godot', 'main.tscn', 'combat.gd']
  const script = relative(project, fileURLToPath(import.meta.url))
  if (script && script !== '..' && !script.startsWith('..' + sep)) files.push(script)
  try {
    const head = git('rev-parse', '--verify', 'HEAD').trim()
    for (const file of files) git('cat-file', '-e', `HEAD:./${file.split(sep).join('/')}`)
    git('diff', '--no-ext-diff', '--quiet', 'HEAD', '--', ...files)
    return head
  } catch {
    throw new Error('Commit the Godot combat inputs and keep their worktree copies clean before checking HEAD.')
  }
}

function run(args) {
  const result = spawnSync(godot, args, { cwd: project, encoding: 'utf8', timeout: 60_000, windowsHide: true })
  if (result.error) throw result.error
  return result
}

function verify() {
  if (!['project.godot', 'main.tscn', 'combat.gd'].every(path => existsSync(path))) {
    throw new Error('Run the Godot combat check from the fixture project directory.')
  }
  const head = values.head ? reviewedHead() : undefined
  const version = run(['--version'])
  if (version.status !== 0 || !/^4\.\d+\.\d+\.[\w.]+$/u.test(version.stdout.trim())) {
    throw new Error('A compatible Godot 4 editor executable is required.')
  }

  const result = run(['--headless', '--path', project, '--', '--verify-studio'])
  const errors = result.stderr.trim()
  if (result.status !== 0 || /SCRIPT ERROR|^ERROR:/mu.test(errors) || !result.stdout.split(/\r?\n/u).includes(marker)) {
    if (result.stdout.trim()) console.error(result.stdout.trim())
    if (errors) console.error(errors)
    throw new Error('Godot combat verification failed. A successful editor exit and complete smoke marker are required.')
  }

  if (head && reviewedHead() !== head) throw new Error('The reviewed commit changed during the Godot smoke test.')
  console.log(`${marker} godot=${version.stdout.trim()}${head ? ` head=${head}` : ''}`)
}

try {
  verify()
} catch (error) {
  console.error(error.message)
  if (error.code === 'ENOENT') console.error('Set GODOT_BIN to the installed Godot executable.')
  process.exitCode = 1
}
