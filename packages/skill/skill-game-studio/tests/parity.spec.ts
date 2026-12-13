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
    vendored: { provider: string; commit: string; skills: string[]; workflowPorts: boolean }
  }
  expect(catalog.workflows).toHaveLength(78)
  expect(new Set(catalog.workflows.map(row => row.id)).size).toBe(78)
  expect(catalog.totals.workflows).toBe(78)
  expect(catalog.vendored.provider).toBe('dsh-game-studio-craft')
  expect(catalog.vendored.commit).toBe('def2d5b2525bde4cfc1a4f4be33049f7a09c60c9')
  expect(catalog.vendored.workflowPorts).toBe(false)
  expect(catalog.vendored.skills).toHaveLength(10)
  expect(catalog.workflows.some(row => catalog.vendored.skills.includes(row.id))).toBe(false)
})

it('reports aggregate coverage, every skill and the weakest workflows', async () => {
  const report = await workflowParity()
  expect(report).toMatch(/Workflow parity: \d+\/\d+ substantive upstream phases reflected across 78 workflows\./)
  expect(report).toContain('Vendored craft family: 10 skills under dsh-game-studio-craft from https://github.com/majidmanzarpour/threejs-game-skills at def2d5b2525bde4cfc1a4f4be33049f7a09c60c9; not workflow ports, so excluded from these totals.')
  expect(report).toContain('By skill:')
  expect(report).toContain('- game-studio-content: ')
  expect(report).toContain('Weakest workflows:')
  expect(report).toContain('A missing phase is not a missing capability')
})

it('agrees with the workflow catalog and routing record on every workflow id and owner', async () => {
  const parity = JSON.parse(await readFile(new URL('../assets/workflow-parity.json', import.meta.url), 'utf8')) as {
    workflows: { id: string; dshSkill: string }[]
  }
  const catalog = JSON.parse(await readFile(new URL('../assets/upstream-tree.catalog.json', import.meta.url), 'utf8')) as {
    workflows: { id: string; dshSkill: string }[]
  }
  const routing = JSON.parse(await readFile(new URL('../assets/workflow-routing.json', import.meta.url), 'utf8')) as {
    workflows: { id: string; owner: string }[]
  }
  const parityOwners = new Map(parity.workflows.map(workflow => [workflow.id, workflow.dshSkill]))
  const catalogOwners = new Map(catalog.workflows.map(workflow => [workflow.id, workflow.dshSkill]))
  const routingOwners = new Map(routing.workflows.map(workflow => [workflow.id, workflow.owner]))
  expect(parityOwners.size).toBe(78)
  expect([...catalogOwners.keys()].sort()).toEqual([...parityOwners.keys()].sort())
  expect([...routingOwners.keys()].sort()).toEqual([...parityOwners.keys()].sort())
  for (const [id, owner] of parityOwners) {
    expect(catalogOwners.get(id), id).toBe(owner)
    expect(routingOwners.get(id), id).toBe(owner)
  }
})
