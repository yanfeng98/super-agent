/** Create a separate Vite and TypeScript workspace from the approved one-shot commit. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { parseArgs, styleText } from 'node:util'

const original = new URL('../game-studio-prototype/examples/one-shot-lean/', import.meta.url)
const scaffold = new URL('./scaffold/', import.meta.url)
const setup = ['package.json', 'npm-shrinkwrap.json', 'tsconfig.json', 'vite.config.ts',
  'src/main.ts', 'src/simulation.ts', 'tests/simulation.test.mjs']
const gameData = ['assets/data/prototype.json', 'tuning.mjs', 'tune.mjs', 'playtest.json', 'brief.md', 'playtest-brief.json']

function within(root, target) {
  const path = relative(root, target)
  return path !== '' && !isAbsolute(path) && path !== '..' && !path.startsWith('..' + (process.platform === 'win32' ? '\\' : '/'))
}

function checkedPaths(source, destination) {
  assert.ok(source && destination && !isAbsolute(source) && !isAbsolute(destination), 'Provide --source and --dest under the current workspace.')
  const cwd = realpathSync('.')
  const from = resolve(cwd, source)
  const to = resolve(cwd, destination)
  assert.ok(within(cwd, from) && within(cwd, to) && !within(from, to), 'Use two separate locations inside the current workspace.')
  assert.equal(realpathSync(from), from, 'The source must be an ordinary workspace directory.')
  assert.equal(realpathSync(dirname(to)), dirname(to), 'The destination parent must already exist without links.')
  try {
    lstatSync(to)
    throw new Error('Destination already exists: ' + destination)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  return { from, to }
}

function copyPlan(from, revision) {
  const git = (...args) => execFileSync('git', args, {
    cwd: from, maxBuffer: 256 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  })
  const commit = git('rev-parse', '--verify', '--end-of-options', revision + '^{commit}').toString().trim()
  const prefix = git('rev-parse', '--show-prefix').toString().trimEnd()
  function read(path) {
    assert.match(git('ls-tree', commit, '--', path).toString(), /^100(?:644|755) blob /u, 'Expected a committed source file: ' + path)
    return git('show', commit + ':' + prefix + path)
  }
  assert.ok(read('game.mjs').equals(readFileSync(new URL('game.mjs', original))),
    'The runtime differs from the packaged Beacon Field one-shot; migrate its gameplay before swapping to the TypeScript simulation.')
  const html = read('index.html').toString('utf8')
  const entry = '<script type="module" src="game.mjs"></script>'
  assert.equal(html.split(entry).length, 2, 'Expected the original one-shot module entry in index.html.')
  const files = new Map(gameData.map(path => [path, read(path)]))
  for (const path of setup) files.set(path, readFileSync(new URL(path, scaffold)))
  files.set('.gitignore', readFileSync(new URL('gitignore', scaffold)))
  files.set('index.html', html.replace(entry, '<script type="module" src="./src/main.ts"></script>'))
  files.set('project.yaml', 'engine:\n  name: Web\n  version: Vite ' + JSON.parse(files.get('package.json')).devDependencies.vite + '\n')
  files.set('one-shot-origin.json', JSON.stringify({ version: 1, commit, source: prefix.replace(/\/$/u, '') }, null, 2) + '\n')
  return { files, commit }
}

function publish(destination, files) {
  mkdirSync(destination)
  try {
    for (const [name, contents] of files) {
      const file = join(destination, name)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, contents, { flag: 'wx' })
    }
  } catch (error) {
    rmSync(destination, { recursive: true, force: true })
    throw error
  }
}

try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    source: { type: 'string' }, dest: { type: 'string' }, at: { type: 'string', default: 'HEAD' },
  } })
  const [action] = positionals
  if (positionals.length !== 1 || !['guard', 'create'].includes(action)) {
    throw new Error('Use guard|create --source <one-shot-directory> --dest <new-game-directory> [--at <commit>].')
  }
  const [major, minor] = process.versions.node.split('.').map(Number)
  assert.ok(major > 22 || major === 22 && minor >= 12, 'Growth requires Node.js 22.12 or later.')
  const { from, to } = checkedPaths(values.source, values.dest)
  const { files, commit } = copyPlan(from, values.at)
  if (action === 'create') publish(to, files)
  console.log('GAME_STUDIO_GROW_' + action.toUpperCase() + '_OK ' + JSON.stringify({ commit, files: files.size }))
} catch (error) {
  console.error(styleText('red', 'GAME_STUDIO_GROW_FAILED') + ' ' + error.message)
  process.exitCode = 1
}
