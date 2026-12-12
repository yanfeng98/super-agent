/** Materialize the selected Web starter in a new directory of the current workspace. */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const variants = ['canvas', 'phaser', 'pixi', 'three']
const boilerplate = [
  '.gitignore', 'assets/provenance.yaml', 'data/config.json', 'index.html', 'playwright.config.ts',
  'src/game/rules.ts', 'src/hook.ts', 'tests/integration/boot.spec.ts', 'tests/unit/rules.test.ts',
  'tsconfig.json', 'vite.config.ts',
]
const variantFiles = ['package.json', 'npm-shrinkwrap.json', 'src/main.ts']
// The Three.js variant is the vendored pack scaffold rather than template files, so the starter
// carries the same worked game the craft skills describe.
const scaffoldRoot = fileURLToPath(new URL(
  '../../../assets/threejs-craft/skills/threejs-gameplay-systems/assets/threejs-vite-game/', import.meta.url,
))
const scaffoldLicense = new URL('../../../assets/threejs-craft/LICENSE', import.meta.url)
const scaffoldSkipped = new Set(['node_modules', 'dist', 'test-results', 'playwright-report', 'artifacts', 'coverage', '.DS_Store'])

function scaffoldFiles(directory, prefix = '') {
  const found = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = prefix + entry.name
    if (entry.isDirectory()) {
      if (!scaffoldSkipped.has(entry.name)) found.push(...scaffoldFiles(join(directory, entry.name), file + '/'))
    } else {
      assert.ok(entry.isFile(), 'Use committed regular scaffold files: ' + file)
      if (!scaffoldSkipped.has(entry.name)) found.push(file)
    }
  }
  return found.sort()
}

function withTitle(bytes, title) {
  const html = bytes.toString('utf8')
  assert.match(html, /<title>[^<]*<\/title>/u, 'The Three.js scaffold index.html must declare one title.')
  return html.replace(/<title>[^<]*<\/title>/u, () => '<title>' + title + '</title>')
}

function publish(directory, files) {
  const folders = new Set()
  const written = []
  function ensure(folder) {
    if (folders.has(folder)) return
    if (folder !== directory) ensure(dirname(folder))
    mkdirSync(folder)
    folders.add(folder)
  }
  try {
    ensure(directory)
    for (const [file, bytes] of files) {
      const path = resolve(directory, file)
      ensure(dirname(path))
      writeFileSync(path, bytes, { flag: 'wx' })
      written.push(path)
    }
  } catch (error) {
    for (const file of written.reverse()) unlinkSync(file)
    for (const folder of [...folders].reverse()) rmdirSync(folder)
    throw error
  }
}

try {
  const { values: { renderer, output, title } } = parseArgs({ options: {
    renderer: { type: 'string' }, output: { type: 'string' }, title: { type: 'string' },
  } })
  assert.ok(renderer && variants.includes(renderer), 'Choose --renderer canvas, phaser, pixi or three.')
  assert.ok(title?.trim() && title.length <= 100 && !/[\p{Cc}\p{Cf}]/u.test(title), 'Provide a title of up to 100 characters.')
  assert.ok(output && !isAbsolute(output) && output.split('/').every(part => part && part !== '.' && part !== '..' && !/[:\\\p{Cc}]/u.test(part)),
    'Choose a fresh workspace-relative directory with --output.')
  const root = realpathSync('.')
  const directory = resolve(root, output)
  assert.equal(realpathSync(dirname(directory)), dirname(directory), 'The output parent must exist without directory links.')
  const escaped = title.trim().replace(/[&<>"']/gu, character => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]
  ))
  const files = new Map()
  if (renderer === 'three') {
    assert.ok(existsSync(scaffoldRoot), 'The packaged Three.js scaffold is missing: ' + scaffoldRoot)
    for (const file of scaffoldFiles(scaffoldRoot)) {
      const bytes = readFileSync(join(scaffoldRoot, file))
      files.set(file === 'package-lock.json' ? 'npm-shrinkwrap.json' : file,
        file === 'index.html' ? withTitle(bytes, escaped) : bytes)
    }
    files.set('LICENSE', readFileSync(scaffoldLicense))
    files.set('README.md', readFileSync(new URL('./GAME-README-THREE.md', import.meta.url)))
  } else {
    for (const [variant, filenames] of [['canvas', boilerplate], [renderer, variantFiles]]) {
      for (const file of filenames) {
        const bytes = readFileSync(new URL('./templates/' + variant + '/' + file + '.tmpl', import.meta.url))
        files.set(file, file === 'index.html' ? bytes.toString('utf8').replaceAll('@TITLE@', () => escaped) : bytes)
      }
    }
    files.set('LICENSE', readFileSync(new URL('./LICENSE', import.meta.url)))
    files.set('README.md', readFileSync(new URL('./GAME-README.md', import.meta.url)))
  }
  files.set('project.yaml', [
    'engine:', '  name: Web', '  language: TypeScript', '  code_root: src', '  test_root: tests',
    'platform:', '  targets: [Web]', '  primary_input: keyboard',
    'commands:', '  run: npm run dev', '  build: npm run build', '  test: npm test', '  smoke: npm run smoke',
    '',
  ].join('\n'))
  files.set('verify-starter.mjs', readFileSync(new URL('./verify-starter.mjs', import.meta.url)))
  publish(directory, files)
  console.log('GAME_STUDIO_WEB_STARTER_OK ' + JSON.stringify({ renderer, output: relative(root, directory) }))
} catch (error) {
  console.error('GAME_STUDIO_WEB_STARTER_FAILED ' + error.message.split('\n')[0])
  process.exitCode = 1
}
