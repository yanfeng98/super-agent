/** Verify a /game-studio session reaches the Web craft route, the packaged scaffold and the evidence chain. */
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import { afterEach, expect, it } from 'vitest'
import * as GameStudio from '../src/index.ts'

const assets = fileURLToPath(new URL('../assets/', import.meta.url))
const starter = join(assets, 'game-studio-engine/web-starter/create-web-starter.mjs')
const director = join(assets, 'threejs-craft/skills/threejs-game-director')
const python = process.platform === 'win32' ? 'python' : 'python3'
const temporary: string[] = []

interface WrittenManifest {
  scripts: Record<string, string>
  dependencies: Record<string, string>
  devDependencies: Record<string, string>
}

afterEach(() => {
  for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true })
})

/** Mount the studio providers and return their catalog. */
async function catalog(): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(SkillRegistry)
  await ctx.plugin(GameStudio)
  return ctx
}

it('routes a /game-studio session to the Web craft route, the scaffold and the evidence chain', async () => {
  const ctx = await catalog()
  try {
    const router = (await ctx.skills.get('game-studio'))?.content ?? ''
    expect(router).toContain('`threejs-game-director`')
    expect(router).toContain('../game-studio-engine/web-starter/create-web-starter.mjs')
    expect(router).toContain('production/qa/evidence/')
    expect(router).toContain('production/qa/smoke-<date>-<runId>.md')
    expect(router).toContain('`game-studio-implementation`')
    expect((await ctx.skills.get('game-studio-engine'))?.content).toContain('`game-studio-implementation`')
    expect((await ctx.skills.get('threejs-game-director'))?.content)
      .toContain("This entry is Game Studio's Web craft route")
    const verify = (await ctx.skills.get('game-studio-verify'))?.content ?? ''
    expect(verify).toContain('verify_evidence.py')
    expect(verify).toContain('production/qa/evidence/<runId>/')
    expect(verify).toContain('production/qa/smoke-<date>-<runId>.md')
  } finally {
    await ctx.fiber.dispose()
  }
})

it('names the Web route, the scaffold and the evidence chain in the engine and verify workflows', async () => {
  const ctx = await catalog()
  try {
    const engine = (await ctx.skills.get('game-studio-engine'))?.content ?? ''
    expect(engine).toContain('`threejs-game-director`')
    expect(engine).toContain('0.186.1')
    expect(engine).toContain('web-starter/create-web-starter.mjs')
    expect(engine).toContain('production/qa/')
    const verify = (await ctx.skills.get('game-studio-verify'))?.content ?? ''
    expect(verify).toContain('`threejs-game-director`')
    expect(verify).toContain('production/qa/evidence/evidence.json')
    expect(verify).toContain('production/qa/smoke-<date>-<runId>.md')
  } finally {
    await ctx.fiber.dispose()
  }
})

it('cites the starter and evidence scripts relative to the base directory each skill reports', async () => {
  const ctx = await catalog()
  try {
    const citations: [string, string][] = [
      ['game-studio', '../game-studio-engine/web-starter/create-web-starter.mjs'],
      ['game-studio-engine', 'web-starter/create-web-starter.mjs'],
      ['game-studio-verify', '../threejs-craft/skills/threejs-game-director/scripts/'],
    ]
    for (const [skillName, citation] of citations) {
      const skill = await ctx.skills.get(skillName)
      expect(skill?.content, skillName).toContain(citation)
      if (skill?.resourceBase?.kind !== 'directory') throw new Error(`${skillName} has no packaged base directory`)
      expect(existsSync(join(skill.resourceBase.path, citation)), `${skillName} cites ${citation}`).toBe(true)
    }
  } finally {
    await ctx.fiber.dispose()
  }
})

it('reaches the packaged scaffold and the shipped evidence locations from the documented commands', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'dsh-studio-routing-'))
  temporary.push(workspace)
  execFileSync(process.execPath, [starter, '--renderer', 'three', '--title', 'Relay Run', '--output', 'game'], {
    cwd: workspace,
    stdio: 'pipe',
  })
  const game = join(workspace, 'game')
  const manifest = JSON.parse(readFileSync(join(game, 'package.json'), 'utf8')) as WrittenManifest
  expect(manifest.scripts.smoke).toBe('playwright test tests/visual.spec.ts')
  expect(manifest.scripts['inspect:canvas']).toBe('node scripts/inspect-threejs-canvas.mjs')
  expect(manifest.dependencies.three).toBe('0.186.1')
  expect(manifest.devDependencies['@types/three']).toBe('0.186.0')
  expect(readFileSync(join(game, 'project.yaml'), 'utf8')).toContain('  smoke: npm run smoke\n')
  expect(readFileSync(join(game, 'scripts/inspect-threejs-canvas.mjs'), 'utf8'))
    .toContain("out: 'production/qa/evidence/canvas-inspection'")
  expect(readFileSync(join(game, 'verify-starter.mjs'), 'utf8')).toContain('Use --head to verify the committed game')

  // The documented evidence locations are the path constants the verification run and the studio read.
  const driver = readFileSync(join(director, 'scripts/verify_evidence.py'), 'utf8')
  expect(driver).toContain('EVIDENCE_DIR = Path("production/qa/evidence")')
  expect(driver).toContain('SMOKE_DIR = Path("production/qa")')
  const help = spawnSync(python, [join(director, 'scripts/verify_evidence.py'), '--help'], { encoding: 'utf8' })
  expect(help.status).toBe(0)
  expect(help.stdout).toContain('production/qa/evidence/')
})
