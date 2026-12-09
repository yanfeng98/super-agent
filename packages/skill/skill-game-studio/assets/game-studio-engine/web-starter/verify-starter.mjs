/** Build and play the selected game from an isolated copy of the reviewed Git commit. */
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { parseArgs, stripVTControlCharacters } from 'node:util'

const byteLimit = 128 * 1024 * 1024
const git = (...args) => execFileSync('git', args, { maxBuffer: byteLimit, stdio: ['ignore', 'pipe', 'pipe'] })
const decoder = new TextDecoder('utf-8', { fatal: true })

function reviewedFiles(head, directory) {
  const prefix = decoder.decode(git('rev-parse', '--show-prefix')).replace(/\r?\n$/u, '')
  const rows = decoder.decode(git('ls-tree', '-r', '-l', '-z', '--full-tree', head)).split('\0').filter(Boolean)
  const found = new Set()
  let remaining = byteLimit
  for (const row of rows) {
    const tab = row.indexOf('\t')
    const full = row.slice(tab + 1)
    if (!full.startsWith(prefix)) continue
    const file = full.slice(prefix.length)
    const [mode, type, object, size] = row.slice(0, tab).split(/\s+/u)
    assert.ok(type === 'blob' && (mode === '100644' || mode === '100755'), 'Use committed regular files for the Web starter: ' + JSON.stringify(file))
    assert.ok(file.split('/').every(part => part && !/^(?:\.{1,2}|\.git)$/iu.test(part) && !/[:\\\p{Cc}]/u.test(part)),
      'Invalid reviewed file path: ' + JSON.stringify(file))
    assert.ok(Number.isSafeInteger(Number(size)) && Number(size) <= remaining && found.size < 4096, 'The game snapshot exceeds the verification budget')
    remaining -= Number(size)
    const target = join(directory, file)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, git('cat-file', 'blob', object), { flag: 'wx', mode: mode === '100755' ? 0o755 : 0o644 })
    found.add(file)
  }
  for (const required of ['package.json', 'npm-shrinkwrap.json', 'src/main.ts']) {
    assert.ok(found.has(required), 'Missing committed Web starter file: ' + required)
  }
}

function npm(cwd, args) {
  const result = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, {
    cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 4 * 1024 * 1024,
    shell: process.platform === 'win32', timeout: 300_000,
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    const output = [result.stdout, result.stderr].map(value => stripVTControlCharacters(value).trim().slice(-4000))
      .filter(Boolean).join('\n')
    throw new Error('npm ' + args[0] + ' failed' + (output ? '\n' + output : ''))
  }
  process.stdout.write(result.stdout)
  process.stderr.write(result.stderr)
}

let temporary
try {
  const { values } = parseArgs({ options: { head: { type: 'boolean' } } })
  assert.ok(values.head, 'Use --head to verify the committed game, or npm test for local changes.')
  const head = decoder.decode(git('rev-parse', '--verify', 'HEAD')).trim()
  const expected = process.env.DSH_SUPERAGENT_CHECK_HEAD
  if (expected !== undefined) assert.equal(head, expected, 'The reviewed worktree revision changed')
  temporary = mkdtempSync(join(tmpdir(), 'dsh-web-starter-'))
  reviewedFiles(head, temporary)
  const offline = process.env.DSH_GAME_STUDIO_NPM_OFFLINE === '1'
  npm(temporary, ['ci', '--ignore-scripts', '--no-audit', '--no-fund', ...(offline ? ['--offline'] : [])])
  npm(temporary, ['run', 'build'])
  npm(temporary, ['test'])
  console.log('GAME_STUDIO_WEB_STARTER_VERIFIED head=' + head)
} catch (error) {
  console.error('GAME_STUDIO_WEB_STARTER_BLOCKED ' + error.message)
  process.exitCode = 1
} finally {
  if (temporary) rmSync(temporary, { recursive: true, force: true })
}
