import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { formatGameRules, inspectGameRules } from '../src/rules-check.ts'

function reader(cwd: string) {
  return {
    async entries(path: string) {
      const rows = await readdir(path === '' ? cwd : join(cwd, path), { withFileTypes: true })
      return rows.map(row => ({ name: row.name, type: row.isFile() ? 'file' as const : row.isDirectory() ? 'directory' as const : 'other' as const }))
    },
    async text(path: string, maxBytes: number) {
      const body = await readFile(join(cwd, path), 'utf8')
      if (Buffer.byteLength(body) > maxBytes) throw new Error('oversized')
      return body
    },
  }
}

async function workspace(files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-studio-rules-'))
  for (const [path, body] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true })
    await writeFile(join(root, path), body)
  }
  return root
}

it('flags a data asset name, a bare assert and an unowned TODO, and passes clean files', async () => {
  const root = await workspace({
    'assets/sprites/data/PlayerStats.json': '{"hp": 10}\n',
    'assets/sprites/data/player_stats.json': '{"hp": 10}\n',
    'tests/game.test.ts': "import assert from 'node:assert'\nassert(1 === 1)\n",
    'tests/framework.test.ts': "import { expect, it } from 'vitest'\nit('x', () => { expect(1).toBe(1) })\n",
    'src/player.ts': '// TODO refactor this\nexport const speed = 1 // TODO(owner) keep\n',
  })
  try {
    const findings = await inspectGameRules(reader(root))
    expect(findings.filter(finding => finding.rule === 'data-files').map(finding => finding.path))
      .toEqual(['assets/sprites/data/PlayerStats.json'])
    expect(findings.filter(finding => finding.rule === 'test-standards').map(finding => [finding.path, finding.line]))
      .toEqual([['tests/game.test.ts', 2]])
    expect(findings.filter(finding => finding.rule === 'ai-code').map(finding => [finding.path, finding.line]))
      .toEqual([['src/player.ts', 1]])

    const report = await formatGameRules(reader(root))
    expect(report).toContain('Game Studio rule checks: 3 finding(s).')
    expect(report).toContain('- data-files: 1 finding(s)')
    expect(report).toContain('assets/sprites/data/PlayerStats.json — name PlayerStats.json')
    expect(report).toContain('- test-standards: 1 finding(s)')
    expect(report).toContain('- ai-code: 1 finding(s)')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('skips vendored directories and reports PASS when no rule fires', async () => {
  const root = await workspace({
    'node_modules/pkg/bad.json': '{"x": 1}\n',
    'assets/audio/data/clip_01.json': '{"ms": 100}\n',
    'src/game.ts': 'export const ok = true\n',
  })
  try {
    const report = await formatGameRules(reader(root))
    expect(report).toContain('Game Studio rule checks: 0 finding(s).')
    for (const rule of ['data-files', 'test-standards', 'ai-code']) expect(report).toContain(`- ${rule}: PASS`)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
