import { execFileSync } from 'node:child_process'
import { closeSync, openSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { applyPatch, validateConfig } from './tuning.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const relative = 'assets/data/prototype.json'
const baseline = join(root, relative)
const maxBytes = 64 * 1024

function json(buffer) {
  if (buffer.length > maxBytes) throw new Error('Tuning JSON exceeds 64 KiB.')
  return JSON.parse(buffer.toString('utf8'))
}

function readBaseline() {
  if (realpathSync(baseline) !== baseline) throw new Error('Expected a regular baseline inside the starter.')
  return validateConfig(json(readFileSync(baseline)))
}

function git(...args) {
  return execFileSync('git', args, { cwd: root, maxBuffer: maxBytes, stdio: ['ignore', 'pipe', 'pipe'] })
}

function publish(patch) {
  const temporary = baseline + '.pending'
  const fd = openSync(temporary, 'wx')
  let published = false
  try {
    const updated = applyPatch(readBaseline(), patch)
    writeFileSync(fd, JSON.stringify(updated, null, 2) + '\n')
    renameSync(temporary, baseline)
    published = true
  } finally {
    closeSync(fd)
    if (!published) rmSync(temporary, { force: true })
  }
}

try {
  const [action, argument, ...extra] = process.argv.slice(2)
  if (extra.length || !['--check', '--apply'].includes(action) || (action === '--apply' && (!argument || argument.startsWith('--')))) {
    throw new Error('Use --check [--head | PATCH.json] or --apply PATCH.json.')
  }
  if (action === '--apply') {
    publish(json(readFileSync(argument)))
    console.log('GAME_STUDIO_TUNING_APPLIED')
  } else if (argument === '--head') {
    const head = git('rev-parse', '--verify', 'HEAD').toString().trim()
    const prefix = git('rev-parse', '--show-prefix').toString().trimEnd()
    if (!/^100(?:644|755) blob /u.test(git('ls-tree', head, '--', relative).toString())) {
      throw new Error('Expected a committed regular tuning baseline.')
    }
    const config = validateConfig(json(git('show', head + ':' + prefix + relative)))
    console.log('GAME_STUDIO_TUNING_OK seed=' + config.seed + ' head=' + head)
  } else {
    const config = readBaseline()
    if (argument) applyPatch(config, json(readFileSync(argument)))
    console.log('GAME_STUDIO_TUNING_OK seed=' + config.seed)
  }
} catch (error) {
  console.error('GAME_STUDIO_TUNING_FAILED ' + error.message)
  process.exitCode = 1
}
