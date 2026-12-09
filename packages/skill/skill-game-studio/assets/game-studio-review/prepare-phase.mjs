/** Apply a user-approved next stage to the two worktree files without staging them. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { lstat, readFile, readdir, realpath } from 'node:fs/promises'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { prepareGamePhase } from '../../lib/types/checks.js'

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const cwd = await realpath('.')
const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).replace(/\r?\n$/u, '')
const missing = error => error.code === 'ENOENT'

async function regularPath(file) {
  assert.ok(file === '' || file.split('/').every(part => part && part !== '.' && part !== '..' && !/[:\\\p{Cc}]/u.test(part)),
    'Invalid game-relative path.')
  const path = resolve(cwd, file)
  assert.equal(await realpath(path), path, 'Linked paths are outside stage preparation.')
  return path
}

const tree = {
  async entries(file) {
    try {
      return (await readdir(await regularPath(file), { withFileTypes: true })).map(entry => ({
        name: entry.name, type: entry.isFile() ? 'file' : entry.isDirectory() ? 'directory' : 'other',
      }))
    } catch (error) {
      if (missing(error)) return []
      throw error
    }
  },
  async text(file, maxBytes) {
    const path = await regularPath(file)
    const info = await lstat(path)
    assert.ok(info.isFile() && info.size <= maxBytes, 'Cannot read stage evidence ' + file)
    const bytes = await readFile(path)
    assert.ok(bytes.length <= maxBytes, 'Stage evidence grew while reading ' + file)
    return decoder.decode(bytes)
  },
}

function lines(value, mark) {
  if (!value) return { count: 0, body: '' }
  const parts = value.split('\n')
  const terminated = parts.at(-1) === ''
  if (terminated) parts.pop()
  const body = parts.map(part => mark + part + '\n').join('')
  return { count: parts.length, body: body + (terminated ? '' : '\\ No newline at end of file\n') }
}

function patchFor({ path, before, after }) {
  const original = lines(before, '-')
  const revised = lines(after, '+')
  const source = before === undefined ? '/dev/null' : 'a/' + path
  return 'diff --git a/' + path + ' b/' + path + '\n' +
    (before === undefined ? 'new file mode 100644\n' : '') +
    '--- ' + source + '\n+++ b/' + path + '\n' +
    '@@ -' + (original.count ? 1 : 0) + ',' + original.count + ' +1,' + revised.count + ' @@\n' +
    original.body + revised.body
}

try {
  const { values: { base, to, apply } } = parseArgs({ options: {
    base: { type: 'string' }, to: { type: 'string' }, apply: { type: 'boolean' },
  } })
  assert.ok(to, 'Select the next approved stage with --to. Add --apply after approval.')
  const plan = await prepareGamePhase({
    cwd, base: base ?? process.env.DSH_SUPERAGENT_CHECK_BASE ?? git('rev-parse', '--verify', 'HEAD'),
    target: to, tree, signal: new AbortController().signal,
  })
  if (apply && plan.changes.length) {
    const root = git('rev-parse', '--show-toplevel')
    const prefix = git('rev-parse', '--show-prefix').replace(/\/$/u, '')
    const patch = plan.changes.map(patchFor).join('')
    const args = ['apply', '--unidiff-zero', '--whitespace=nowarn', ...(prefix ? ['--directory=' + prefix] : [])]
    const options = { cwd: root, input: patch, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }
    execFileSync('git', [...args, '--check', '-'], options)
    assert.equal(git('rev-parse', '--verify', 'HEAD'), plan.head, 'The worktree revision changed. Prepare the advance again.')
    execFileSync('git', [...args, '-'], options)
    for (const change of plan.changes) {
      assert.equal(await tree.text(change.path, 64 * 1024), change.after, 'The saved stage file changed during preparation.')
    }
  }
  console.log((apply ? 'GAME_STUDIO_PHASE_PREPARED ' : 'GAME_STUDIO_PHASE_PLAN ') +
    JSON.stringify({ base: plan.base, from: plan.from, to: plan.to, files: plan.changes.map(item => item.path) }) + '\n' + plan.report)
} catch (error) {
  // Git stderr can include stage file contents when a patch fails. Only the error headline is needed here.
  const message = error.stderr ? 'Could not apply the scoped stage patch. Check both stage files and rerun the preview.' : error.message
  console.error('GAME_STUDIO_PHASE_PREPARATION_BLOCKED ' + message)
  process.exitCode = 1
}
