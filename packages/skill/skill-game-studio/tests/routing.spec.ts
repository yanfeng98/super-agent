/** Verify the generated routing record, its stage alignment and its failure modes. */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { readWorkflowRouting, validateWorkflowRouting } from '../src/routing.ts'
import type { RoutingCatalog, WorkflowRouting } from '../src/routing.ts'

const assets = new URL('../assets/', import.meta.url)
const catalogPath = fileURLToPath(new URL('../assets/upstream-tree.catalog.json', import.meta.url))
const stageCatalogPath = fileURLToPath(new URL('../assets/game-studio-review/artifact-catalog.json', import.meta.url))
const script = fileURLToPath(new URL('../scripts/generate-workflow-routing.mjs', import.meta.url))

interface WorkflowCatalog {
  workflows: { id: string; dshSkill: string }[]
}

interface StageCatalog {
  phases: Record<string, { label: string; steps: { id: string; name: string; artifact?: unknown }[] }>
}

/** Read the shipped record, the workflow catalog and the stage catalog. */
async function records(): Promise<{ record: WorkflowRouting; catalog: RoutingCatalog; stages: StageCatalog }> {
  const record = await readWorkflowRouting(assets)
  const workflows = JSON.parse(readFileSync(catalogPath, 'utf8')) as WorkflowCatalog
  const stages = JSON.parse(readFileSync(stageCatalogPath, 'utf8')) as StageCatalog
  return { record, catalog: { workflows: workflows.workflows, phases: stages.phases }, stages }
}

/** Deep-copy the record so one test case cannot affect another. */
function copy(record: WorkflowRouting): WorkflowRouting {
  return JSON.parse(JSON.stringify(record)) as WorkflowRouting
}

it('keeps the generated routing record in sync with the catalogs', () => {
  execFileSync(process.execPath, [script, '--check'])
})

it('lists every workflow once with its owner, route and packaged reference', async () => {
  const { record, catalog } = await records()
  const owners = new Map(catalog.workflows.map(workflow => [workflow.id, workflow.dshSkill]))
  expect(record.workflows).toHaveLength(78)
  expect(new Set(record.workflows.map(route => route.id)).size).toBe(78)
  for (const route of record.workflows) {
    expect(owners.get(route.id), route.id).toBe(route.owner)
    expect(['stage-step', 'cross-cutting', 'post-release']).toContain(route.kind)
    expect(route.reference.startsWith('assets/'), route.id).toBe(true)
    const [path, heading] = route.reference.split('#')
    expect(heading).toBe(route.aliasOf ?? route.id)
    expect(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'), route.id)
      .toContain(`## ${heading}\n`)
    if (route.kind === 'stage-step') {
      expect(route.stage, route.id).toBeTruthy()
      expect(route.step, route.id).toBeTruthy()
      expect(route.point, route.id).toBeUndefined()
    } else {
      expect(route.point, route.id).toBeTruthy()
      expect(route.stage, route.id).toBeUndefined()
      expect(route.step, route.id).toBeUndefined()
    }
  }
  expect(record.aliases).toEqual([
    { id: 'help', workflow: 'next-step' },
    { id: 'settings', workflow: 'project-settings' },
    { id: 'changelog', workflow: 'write-changelog' },
  ])
  const routes = new Map(record.workflows.map(route => [route.id, route]))
  for (const alias of record.aliases) {
    const published = routes.get(alias.id)
    const canonical = routes.get(alias.workflow)
    expect(published?.aliasOf, alias.id).toBe(alias.workflow)
    expect(published?.reference, alias.id).toBe(canonical?.reference)
    expect(published?.kind, alias.id).toBe(canonical?.kind)
    expect(published?.point, alias.id).toBe(canonical?.point)
    expect(published?.stage, alias.id).toBe(canonical?.stage)
    expect(published?.step, alias.id).toBe(canonical?.step)
  }
})

it('aligns stage steps with the stage catalog and keeps artifact-only steps unowned', async () => {
  const { record, stages } = await records()
  expect(record.stages.map(stage => stage.id)).toEqual(Object.keys(stages.phases))
  const routes = new Map(record.workflows.map(route => [route.id, route]))
  for (const stage of record.stages) {
    const phase = stages.phases[stage.id]
    expect(phase, stage.id).toBeDefined()
    expect(stage.label).toBe(phase?.label)
    expect(stage.steps.map(step => step.id)).toEqual(phase?.steps.map(step => step.id))
    expect(stage.steps.map(step => step.name)).toEqual(phase?.steps.map(step => step.name))
    const owned = new Map<string, string>()
    for (const step of stage.steps) {
      if (step.workflow === null) {
        expect(step.satisfiedBy, `${stage.id}/${step.id}`).toBeDefined()
        continue
      }
      expect(routes.get(step.workflow)?.kind, step.workflow).toBe('stage-step')
      if (owned.has(step.workflow)) throw new Error(`${step.workflow} owns two steps in ${stage.id}`)
      owned.set(step.workflow, step.id)
    }
    // A step with an artifact and no separate workflow is completed by the artifact, not by another route.
    for (const step of stage.steps) {
      if (step.satisfiedBy !== 'artifact') continue
      expect(record.workflows.some(route => route.stage === stage.id && route.step === step.id), `${stage.id}/${step.id}`).toBe(false)
    }
  }
  const artifactOnly = record.stages.flatMap(stage => stage.steps
    .filter(step => step.satisfiedBy === 'artifact')
    .map(step => `${stage.id}/${step.id}`))
  expect(artifactOnly).toEqual([
    'concept/game-concept',
    'technical-setup/accessibility-doc',
    'technical-setup/interaction-patterns',
    'pre-production/entity-inventory',
    'pre-production/sprint-plan',
  ])
  expect(record.stages.find(stage => stage.id === 'production')?.steps.find(step => step.id === 'team-feature'))
    .toMatchObject({ workflow: null, satisfiedBy: 'delegation' })
})

it('passes its own validation and rejects a missing, duplicated, outside or unowned entry', async () => {
  const { record, catalog } = await records()
  expect(await validateWorkflowRouting(record, catalog, assets)).toEqual([])

  const missing = copy(record)
  expect((await validateWorkflowRouting({
    ...missing,
    workflows: missing.workflows.slice(1),
  }, catalog, assets)).join('\n')).toMatch(/is missing from the routing record/)

  const duplicated = copy(record)
  expect((await validateWorkflowRouting({
    ...duplicated,
    workflows: [...duplicated.workflows, duplicated.workflows[0]!],
  }, catalog, assets)).join('\n')).toMatch(/is listed more than once/)

  const outside = copy(record)
  expect((await validateWorkflowRouting({
    ...outside,
    workflows: outside.workflows.map(route => route.id === 'brainstorm'
      ? { ...route, reference: 'assets/../../outside.md#brainstorm' }
      : route),
  }, catalog, assets)).join('\n')).toMatch(/points outside the package/)

  const unknown = copy(record)
  expect((await validateWorkflowRouting({
    ...unknown,
    workflows: unknown.workflows.map(route => route.id === 'brainstorm'
      ? { ...route, owner: 'no-such-skill' }
      : route),
  }, catalog, assets)).join('\n')).toMatch(/names unknown owner/)

  const ownedArtifact = copy(record)
  expect((await validateWorkflowRouting({
    ...ownedArtifact,
    stages: ownedArtifact.stages.map(stage => stage.id !== 'concept' ? stage : {
      ...stage,
      steps: stage.steps.map(step => step.id === 'game-concept' ? { ...step, workflow: 'brainstorm' } : step),
    }),
  }, catalog, assets)).join('\n')).toMatch(/satisfied by its artifact/)
})

it('fails generation on a missing, duplicated, unresolved or outside-package catalog entry', () => {
  const work = mkdtempSync(join(tmpdir(), 'dsh-workflow-routing-'))
  try {
    const original = JSON.parse(readFileSync(catalogPath, 'utf8')) as WorkflowCatalog
    const cases: [string, WorkflowCatalog, RegExp][] = [
      ['missing', { ...original, workflows: original.workflows.filter(workflow => workflow.id !== 'brainstorm') }, /unknown workflow/],
      ['duplicated', { ...original, workflows: [...original.workflows, original.workflows[0]!] }, /duplicates adopt/],
      ['unknown owner', {
        ...original,
        workflows: original.workflows.map(workflow => workflow.id === 'brainstorm' ? { ...workflow, dshSkill: 'no-such-skill' } : workflow),
      }, /does not exist/],
      ['outside package', {
        ...original,
        workflows: original.workflows.map(workflow => workflow.id === 'brainstorm' ? { ...workflow, dshSkill: '../../outside' } : workflow),
      }, /Unsafe owner skill name/],
    ]
    for (const [name, catalog, message] of cases) {
      const input = join(work, `${name}.json`)
      writeFileSync(input, JSON.stringify(catalog))
      let stderr = ''
      try {
        execFileSync(process.execPath, [script, '--catalog', input, '--output', join(work, `${name}-record.json`)], { stdio: 'pipe' })
      } catch (error) {
        stderr = String((error as { stderr?: Buffer }).stderr ?? '')
      }
      expect(stderr, name).toMatch(message)
    }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
})
