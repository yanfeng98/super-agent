/** Capture a committed playtest when the user accepts a new replay baseline. */
import assert from 'node:assert/strict'
import { lstatSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { buildSnapshot } from './build-snapshot.mjs'
import { acceptedFile, checkout, isCommit, originFile, retainReplay, run } from './growth-revisions.mjs'

const playtest = fileURLToPath(new URL('../game-studio-prototype/examples/one-shot-lean/verify-playtest.mjs', import.meta.url))
let scratch
try {
  const { values } = parseArgs({ options: {
    commit: { type: 'string' }, note: { type: 'string' }, offline: { type: 'boolean' }, playwright: { type: 'string' },
  } })
  const note = values.note?.trim()
  assert.ok(isCommit(values.commit) && note && note.length >= 3 && note.length <= 600,
    'Supply the full approved commit ID and its change description.')
  const cwd = realpathSync('.')
  const repo = checkout(cwd)
  assert.ok(repo.read(repo.head, originFile), 'Run this in the grown game directory after its origin is committed.')
  assert.ok(repo.read(values.commit, 'playtest.json'), 'The proposed baseline commit has no playtest in this game directory.')
  repo.ancestor(values.commit, repo.head, 'The proposed baseline must be committed in this worktree.')
  const file = join(cwd, acceptedFile)
  const recorded = repo.read(repo.head, acceptedFile)
  function unchanged() {
    const info = lstatSync(file, { throwIfNoEntry: false })
    assert.ok(!info || info.isFile(), 'The existing acceptance record must be a regular file.')
    assert.equal(info ? readFileSync(file, 'utf8') : undefined, recorded,
      'Commit or resolve the existing working-tree acceptance record first.')
  }
  unchanged()

  scratch = mkdtempSync(join(tmpdir(), 'game-studio-acceptance-'))
  const build = join(scratch, 'game')
  const evidence = join(scratch, 'evidence')
  const browser = values.playwright ? ['--playwright', resolve(values.playwright)] : []
  buildSnapshot(repo, values.commit, build, values.offline, false)
  run(process.execPath, [playtest, '--head', '--at', values.commit, '--brief', '--build', join(build, 'dist-replay'),
    '--evidence', evidence, ...browser], cwd)
  const replay = retainReplay(JSON.parse(readFileSync(join(evidence, 'replay.json'), 'utf8')))
  const record = { version: 1, commit: values.commit, note, replay }

  assert.equal(checkout(cwd).head, repo.head, 'The worktree head changed during the replay. Run acceptance again.')
  const pending = file + '.pending'
  writeFileSync(pending, JSON.stringify(record, null, 2) + '\n', { flag: 'wx' })
  let published = false
  try {
    unchanged()
    renameSync(pending, file)
    published = true
  } finally {
    if (!published) rmSync(pending, { force: true })
  }
  console.log('GAME_STUDIO_REPLAY_ACCEPTANCE_PREPARED commit=' + record.commit)
} catch (error) {
  if (error.stderr?.length) console.error(error.stderr.toString().trim())
  console.error('GAME_STUDIO_REPLAY_ACCEPTANCE_FAILED ' + error.message.split('\n')[0])
  process.exitCode = 1
} finally {
  if (scratch) rmSync(scratch, { recursive: true, force: true })
}
