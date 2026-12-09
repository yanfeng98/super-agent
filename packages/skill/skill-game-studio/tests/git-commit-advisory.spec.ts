/** Game Studio reports source and design advisories from the reviewed Git snapshot. */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const checker = fileURLToPath(new URL('../assets/game-studio-verify/check-assets.mjs', import.meta.url))

it('uses Git snapshots for workflow-specific design and source advisories without failing review', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'game-studio-commit-advisories-'))
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Studio Test', '-c', 'user.email=studio@example.test', ...args],
    { cwd: directory, stdio: ['ignore', 'pipe', 'pipe'] })
  const check = (...args: string[]) => spawnSync(process.execPath, [checker, ...args], { cwd: directory, encoding: 'utf8' })
  const design = 'design/gdd/combat.md'
  const source = 'src/combat.gd'
  try {
    git('init', '-q')
    for (const folder of ['design/gdd', 'src', 'tools']) await mkdir(join(directory, folder), { recursive: true })
    await writeFile(join(directory, 'project.godot'), '; Fixture engine marker\n')
    await writeFile(join(directory, design), [
      '# Combat', '## Overview', '## Detailed Rules', '## Edge Cases', '## Dependencies',
      '~~~~md', '## Acceptance Criteria', '~~~~', '',
    ].join('\n'))
    await writeFile(join(directory, source), 'var damage = 10\n# TODO write a fixture\n')
    await writeFile(join(directory, 'tools/ignored.gd'), '# FIXME excludes this path\n')
    await writeFile(join(directory, 'design/gdd/entity-registry.md'), '# Entity Registry\n')
    git('add', '--', '.')
    await writeFile(join(directory, source), 'var damage = values.damage\n# TODO(qa) inspect the hit\n')

    const standard = check('--staged')
    expect(standard.status).toBe(0)
    expect(standard.stdout).toContain('"design/gdd/combat.md" lacks standard design headings: acceptance criteria.')
    expect(standard.stdout).toContain('"src/combat.gd" may contain a hardcoded gameplay value')
    expect(standard.stdout).toContain('"src/combat.gd" has a TODO')
    expect(standard.stdout).not.toContain('entity-registry')
    expect(standard.stdout).not.toContain('tools/ignored')
    expect(standard.stdout).not.toContain('detailed')

    git('commit', '-qm', 'Record fixture game sources')
    const minimal = check('--head', '--workflow', 'minimal')
    expect(minimal.status).toBe(0)
    expect(minimal.stdout).not.toContain('design headings')
    expect(minimal.stdout).toContain('hardcoded gameplay value')
    const full = check('--head', '--workflow', 'full', '--code-root', 'tools')
    expect(full.status).toBe(0)
    expect(full.stdout).toContain('player fantasy, formulas, tuning knobs, acceptance criteria')
    expect(full.stdout).toContain('"tools/ignored.gd" has a TODO')
    expect(full.stdout).not.toContain('"src/combat.gd"')
    expect(check('--staged', '--code-root', '../outside').status).toBe(2)

    git('add', '--', source)
    const fixed = check('--staged')
    expect(fixed.status).toBe(0)
    expect(fixed.stdout).not.toContain(source)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
