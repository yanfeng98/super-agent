/** Git object access and replay baseline records for the DSH growth workflow. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'

export const originFile = 'one-shot-origin.json'
export const acceptedFile = 'one-shot-accepted.json'
export const isCommit = value => typeof value === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u.test(value)

export function run(program, args, cwd) {
  return execFileSync(program, args, { cwd, timeout: 120_000, maxBuffer: 2 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
}

export function checkout(directory) {
  const git = (...args) => run('git', args, directory)
  const head = git('rev-parse', '--verify', 'HEAD').toString().trim()
  const prefix = git('rev-parse', '--show-prefix').toString().trimEnd()
  const top = git('rev-parse', '--show-toplevel').toString().trimEnd()
  function read(revision, file) {
    assert.ok(isCommit(revision), 'Use a full Git commit ID.')
    const entry = git('ls-tree', revision, '--', file).toString()
    if (!entry) return undefined
    assert.match(entry, /^100(?:644|755) blob /u, 'Expected a committed regular file for ' + file)
    return git('show', revision + ':' + prefix + file).toString('utf8')
  }
  function ancestor(base, commit, message) {
    assert.ok(isCommit(base) && isCommit(commit), 'Use full Git commit IDs.')
    try {
      git('merge-base', '--is-ancestor', base, commit)
    } catch {
      throw new Error(message)
    }
  }
  return { git, head, prefix, top, read, ancestor }
}

export function retainReplay(value) {
  assert.ok(Number.isSafeInteger(value?.seed) && value.seed >= 0 && value.seed <= 0xffffffff &&
    Array.isArray(value.active) && Array.isArray(value.passive) &&
    value.active.length > 0 && value.active.length <= 24 && value.active.length === value.passive.length,
  'Expected complete active and passive replay traces.')
  return { seed: value.seed, active: value.active, passive: value.passive }
}

export function readAcceptance(text) {
  if (text === undefined) return undefined
  assert.ok(Buffer.byteLength(text) <= 256 * 1024, 'The accepted replay record exceeds its read budget.')
  const data = JSON.parse(text)
  assert.ok(data?.version === 1 && isCommit(data.commit) && typeof data.note === 'string' &&
    data.note.trim().length >= 3 && data.note.length <= 600,
  'The accepted replay record needs a full commit ID and the approved change description.')
  return { version: 1, commit: data.commit, note: data.note.trim(), replay: retainReplay(data.replay) }
}
