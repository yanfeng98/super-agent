import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { workflowParity } from '../src/parity.ts'

it('keeps the generated parity record in sync and covers every workflow', async () => {
  execFileSync(process.execPath,
    [fileURLToPath(new URL('../scripts/generate-workflow-parity.mjs', import.meta.url)), '--check'])
  const catalog = JSON.parse(await readFile(new URL('../assets/workflow-parity.json', import.meta.url), 'utf8')) as {
    totals: { workflows: number }
    workflows: { id: string; dshSkill: string }[]
  }
  expect(catalog.workflows).toHaveLength(78)
  expect(new Set(catalog.workflows.map(row => row.id)).size).toBe(78)
  expect(catalog.totals.workflows).toBe(78)
})

it('reports aggregate coverage, every skill and the weakest workflows', async () => {
  const report = await workflowParity()
  expect(report).toMatch(/Workflow parity: \d+\/\d+ substantive upstream phases reflected across 78 workflows\./)
  expect(report).toContain('By skill:')
  expect(report).toContain('- game-studio-content: ')
  expect(report).toContain('Weakest workflows:')
  expect(report).toContain('A missing phase is not a missing capability')
})
