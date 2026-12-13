/** Verify the Web starter materializes the vendored Three.js scaffold and the studio's file contract. */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, expect, it } from 'vitest'

const starter = fileURLToPath(new URL('../assets/game-studio-engine/web-starter/create-web-starter.mjs', import.meta.url))
const starterRoot = fileURLToPath(new URL('../assets/game-studio-engine/web-starter/', import.meta.url))
const scaffold = fileURLToPath(new URL(
  '../assets/threejs-craft/skills/threejs-gameplay-systems/assets/threejs-vite-game/', import.meta.url,
))
const studioFiles = ['LICENSE', 'README.md', 'project.yaml', 'verify-starter.mjs']
const temporary: string[] = []

afterEach(() => {
  for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true })
})

/** Generate one starter into a fresh temporary workspace. */
function create(renderer: string, title: string): string {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'dsh-web-starter-'))
  temporary.push(root)
  execFileSync(process.execPath, [starter, '--renderer', renderer, '--title', title, '--output', 'game'], {
    cwd: root, stdio: 'pipe',
  })
  return join(root, 'game')
}

/** Every file under a directory, relative to it. */
function tree(directory: string, prefix = ''): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = prefix + entry.name
    return entry.isDirectory() ? tree(join(directory, entry.name), file + '/') : [file]
  })
}

it('writes the complete vendored scaffold with the studio project files', () => {
  const game = create('three', 'Relay Run')
  const expected = tree(scaffold).map(file => file === 'package-lock.json' ? 'npm-shrinkwrap.json' : file)
  const written = tree(game)
  expect(written.filter(file => !studioFiles.includes(file)).sort()).toEqual(expected.sort())
  expect(written.filter(file => studioFiles.includes(file)).sort()).toEqual([...studioFiles].sort())
  expect(written).not.toContain('package-lock.json')
  expect(written).not.toContain('src/game/rules.ts')
  expect(written).not.toContain('src/hook.ts')
})

it('declares the starter command contract and the pinned baseline', () => {
  const game = create('three', 'Relay Run')
  const manifest = JSON.parse(readFileSync(join(game, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>
    dependencies: Record<string, string>
    devDependencies: Record<string, string>
  }
  expect(manifest.scripts.build).toBe('tsc && vite build')
  expect(manifest.scripts.test).toBe('playwright test')
  expect(manifest.scripts.smoke).toBe('playwright test tests/visual.spec.ts')
  expect(manifest.dependencies.three).toBe('0.186.1')
  expect(manifest.devDependencies['@types/three']).toBe('0.186.0')
  const lock = JSON.parse(readFileSync(join(game, 'npm-shrinkwrap.json'), 'utf8')) as {
    packages: Record<string, { version?: string }>
  }
  expect(lock.packages['node_modules/three']?.version).toBe('0.186.1')
  expect(lock.packages['node_modules/@types/three']?.version).toBe('0.186.0')
  const project = readFileSync(join(game, 'project.yaml'), 'utf8')
  expect(project).toContain('  name: Web\n')
  expect(project).toContain('  run: npm run dev\n')
  expect(project).toContain('  build: npm run build\n')
  expect(project).toContain('  test: npm test\n')
  expect(project).toContain('  smoke: npm run smoke\n')
  expect(readFileSync(join(game, 'src/main.ts'), 'utf8')).toContain('new Game(canvas)')
  expect(readFileSync(join(game, 'verify-starter.mjs'), 'utf8'))
    .toBe(readFileSync(join(starterRoot, 'verify-starter.mjs'), 'utf8'))
})

it('attributes the pack and substitutes the requested title', () => {
  const game = create('three', 'A & B')
  expect(readFileSync(join(game, 'README.md'), 'utf8')).toContain('majidmanzarpour/threejs-game-skills')
  expect(readFileSync(join(game, 'README.md'), 'utf8')).toContain('npm run smoke')
  expect(readFileSync(join(game, 'LICENSE'), 'utf8')).toContain('Majid Manzarpour')
  expect(readFileSync(join(game, 'index.html'), 'utf8')).toContain('<title>A &amp; B</title>')
})

it('removes the thin Three.js template instead of keeping it beside the scaffold', () => {
  expect(existsSync(join(starterRoot, 'templates/three'))).toBe(false)
  const game = create('three', 'Relay Run')
  expect(existsSync(join(game, 'data/config.json'))).toBe(false)
  expect(existsSync(join(game, 'scripts/inspect-threejs-canvas.mjs'))).toBe(true)
})

it('documents only the browser override the generated scaffold reads', () => {
  const game = create('three', 'Relay Run')
  const readme = readFileSync(join(game, 'README.md'), 'utf8')
  expect(readme).toContain('npx playwright install chromium')
  const config = readFileSync(join(game, 'playwright.config.ts'), 'utf8')
  for (const variable of readme.match(/\bPLAYWRIGHT_[A-Z_]+\b/gu) ?? []) {
    expect(config, `README names ${variable} but the scaffold does not read it`).toContain(variable)
  }
})
