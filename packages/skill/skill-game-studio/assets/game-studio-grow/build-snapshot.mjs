/** Materialize and build only regular files from a reviewed Vite snapshot. */
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { run } from './growth-revisions.mjs'

const inputs = /^(?:index\.html|package\.json|npm-shrinkwrap\.json|tsconfig\.json|vite\.config\.ts|tune\.mjs|tuning\.mjs|(?:src|assets|tests|public)\/.+)$/u

export function buildSnapshot(repo, revision, destination, offline, release) {
  const rows = repo.git('ls-tree', '-r', '-z', '--full-tree', revision).toString().split('\0').filter(Boolean)
  let total = 0
  let count = 0
  for (const row of rows) {
    const tab = row.indexOf('\t')
    const path = row.slice(tab + 1)
    if (!path.startsWith(repo.prefix)) continue
    const file = path.slice(repo.prefix.length)
    if (!inputs.test(file)) continue
    assert.ok(!file.includes('\\') && file.split('/').every(part => part && part !== '..' && part !== '.'),
      'Invalid committed growth path ' + file)
    assert.match(row.slice(0, tab), /^100(?:644|755) blob [a-f0-9]+$/u, 'Invalid committed growth input ' + file)
    const content = repo.git('show', revision + ':' + path)
    total += content.length
    assert.ok(++count <= 128 && total <= 8 * 1024 * 1024, 'The committed growth inputs exceed the build budget')
    const target = join(destination, file)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, content, { flag: 'wx' })
  }
  run('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund', ...offline ? ['--offline'] : []], destination)
  const tasks = release ? ['check', 'test', 'build', 'build:replay'] : ['build:replay']
  for (const task of tasks) run('npm', ['run', task], destination)
}
