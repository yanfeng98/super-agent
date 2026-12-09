/** Compare the reviewed Vite build to the worktree's approved replay baseline. */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { tmpdir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { buildSnapshot } from './build-snapshot.mjs'
import { acceptedFile, checkout, isCommit, originFile, readAcceptance, retainReplay, run } from './growth-revisions.mjs'

const playtest = fileURLToPath(new URL('../game-studio-prototype/examples/one-shot-lean/verify-playtest.mjs', import.meta.url))


function readOrigin(repo, revision) {
  const text = repo.read(revision, originFile)
  if (!text) return undefined
  const origin = JSON.parse(text)
  assert.ok(origin.version === 1 && isCommit(origin.commit) && typeof origin.source === 'string' &&
    !isAbsolute(origin.source) && origin.source.split('/').every(part => part && part !== '.' && part !== '..' && !part.includes('\\')),
  'Expected a valid one-shot-origin.json in the reviewed commit')
  return { commit: origin.commit, source: origin.source }
}

function selectReference(repo, base) {
  const origin = readOrigin(repo, repo.head)
  assert.ok(origin, 'The reviewed commit has no one-shot origin.')
  repo.ancestor(origin.commit, repo.head, 'The original prototype commit is not an ancestor of the reviewed commit.')
  const acceptance = readAcceptance(repo.read(repo.head, acceptedFile))
  let changed = false
  if (base !== undefined) {
    repo.ancestor(base, repo.head, 'The Ticket base is not an ancestor of the reviewed commit.')
    const priorOrigin = readOrigin(repo, base)
    const prior = readAcceptance(repo.read(base, acceptedFile))
    if (priorOrigin) assert.deepEqual(origin, priorOrigin, 'The original one-shot receipt changed.')
    if (prior) assert.ok(acceptance, 'The accepted replay reference was removed.')
    changed = Boolean(acceptance) && !isDeepStrictEqual(acceptance, prior)
    if (acceptance && changed) {
      assert.ok(priorOrigin, 'The initial growth must match the original replay before accepting changes.')
      assert.notEqual(acceptance.commit, base, 'A new reference must identify the reviewed change in this Ticket.')
      repo.ancestor(base, acceptance.commit, 'A new reference must identify a commit made in this Ticket.')
    }
  }
  if (acceptance && changed) {
    assert.notEqual(acceptance.commit, repo.head, 'A replay reference must be a separate commit before the acceptance record.')
    assert.deepEqual(readOrigin(repo, acceptance.commit), origin, 'The accepted replay belongs to another one-shot origin.')
  }
  return acceptance ? { kind: 'accepted', ...acceptance, changed } : { kind: 'original', ...origin }
}


let scratch
try {
  const { values } = parseArgs({ options: { playwright: { type: 'string' }, offline: { type: 'boolean' }, base: { type: 'string' } } })
  const cwd = realpathSync('.')
  const repo = checkout(cwd)
  const reviewed = process.env.DSH_SUPERAGENT_CHECK_HEAD
  if (reviewed !== undefined) assert.equal(repo.head, reviewed, 'HEAD differs from the candidate selected by Superagent')
  const reference = selectReference(repo, values.base ?? process.env.DSH_SUPERAGENT_CHECK_BASE)
  scratch = mkdtempSync(join(tmpdir(), 'game-studio-growth-'))
  const evidence = join(scratch, 'reference')
  const packageDir = join(scratch, 'game')
  const browser = values.playwright ? ['--playwright', resolve(values.playwright)] : []
  const flags = ['--head', '--at', reference.commit, '--brief', '--evidence', evidence, ...browser]
  let approved = join(evidence, 'replay.json')

  if (reference.kind === 'original') {
    const source = resolve(repo.top, reference.source)
    assert.equal(realpathSync(source), source, 'The reference source must remain in its original workspace directory')
    run(process.execPath, [playtest, ...flags], source)
  } else if (reference.changed) {
    const previous = join(scratch, 'previous')
    buildSnapshot(repo, reference.commit, previous, values.offline, false)
    run(process.execPath, [playtest, ...flags, '--build', join(previous, 'dist-replay')], cwd)
    assert.ok(isDeepStrictEqual(retainReplay(JSON.parse(readFileSync(approved, 'utf8'))), reference.replay),
      'The new accepted record differs from the replay of its nominated commit.')
  } else {
    approved = join(scratch, 'accepted.json')
    writeFileSync(approved, JSON.stringify(reference.replay))
  }
  buildSnapshot(repo, repo.head, packageDir, values.offline, true)
  const output = run(process.execPath, [playtest, '--head', '--brief', '--build', join(packageDir, 'dist-replay'),
    '--reference', approved, ...browser], cwd)
  const release = run(process.execPath, [playtest, '--head', '--release', '--build', join(packageDir, 'dist'), ...browser], cwd)
  console.log(output.toString().trim())
  console.log(release.toString().trim())
  console.log('GAME_STUDIO_GROW_REPLAY_OK head=' + repo.head + ' reference=' + reference.commit + ' kind=' + reference.kind)
} catch (error) {
  const diagnostics = [error.stdout, error.stderr].filter(Boolean).map(value => value.toString().trim()).filter(Boolean)
  if (diagnostics.length) console.error(diagnostics.join('\n'))
  console.error('GAME_STUDIO_GROW_REPLAY_FAILED ' + error.message.split('\n')[0])
  process.exitCode = 1
} finally {
  if (scratch) rmSync(scratch, { recursive: true, force: true })
}
