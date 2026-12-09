import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { validateConfig } from './tuning.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const files = ['index.html', 'game.mjs', 'tuning.mjs', 'assets/data/prototype.json']

function git(...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1024 * 1024 })
}

function releaseGame(source) {
  const boundaries = [
    ['// Development replay start', '// Development replay end'],
    ['// Development panel start', '// Development panel end'],
  ]
  for (const [start, end] of boundaries) {
    const first = source.indexOf(start)
    const last = source.indexOf(end)
    if (first < 0 || last < first || first !== source.lastIndexOf(start) || last !== source.lastIndexOf(end)) {
      throw new Error('Expected one marked block for each development control.')
    }
    source = source.slice(0, first) + source.slice(last + end.length).replace(/^\r?\n/u, '')
  }
  return source
}

function prepare(head, prefix) {
  const exported = new Map()
  for (const file of files) {
    const entry = git('ls-tree', head, '--', file)
    if (!/^100(?:644|755) blob /u.test(entry)) throw new Error('Expected a committed regular file for ' + file)
    let content = git('show', head + ':' + prefix + file)
    if (file === 'game.mjs') content = releaseGame(content)
    if (file.endsWith('.json')) validateConfig(JSON.parse(content))
    if (/\btune(?:-config)?\.mjs\b|\bwindow\.game\b/u.test(content)) {
      throw new Error('Development controls remain in ' + file)
    }
    exported.set(file, content)
  }
  return exported
}

function writeExport(head, exported) {
  const directory = mkdtempSync(join(root, 'dist-' + head.slice(0, 12) + '-'))
  try {
    const hashes = {}
    for (const [name, content] of exported) {
      const path = join(directory, name)
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, content)
      hashes[name] = createHash('sha256').update(content).digest('hex')
    }
    writeFileSync(join(directory, 'build.json'), JSON.stringify({ head, files: hashes }, null, 2) + '\n')
    return directory
  } catch (error) {
    rmSync(directory, { recursive: true, force: true })
    throw error
  }
}

try {
  const [action, ...extra] = process.argv.slice(2)
  if (extra.length || !['--check', '--export'].includes(action)) throw new Error('Use --check or --export.')
  const head = git('rev-parse', '--verify', 'HEAD').trim()
  const prefix = git('rev-parse', '--show-prefix').trimEnd()
  const exported = prepare(head, prefix)
  if (action === '--export') console.log('dir=' + writeExport(head, exported))
  console.log('GAME_STUDIO_SHARE_OK head=' + head + ' files=' + exported.size)
} catch (error) {
  console.error('GAME_STUDIO_SHARE_FAILED ' + error.message)
  process.exitCode = 1
}
