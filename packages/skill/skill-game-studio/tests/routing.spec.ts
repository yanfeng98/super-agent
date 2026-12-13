/** Verify the generated routing record, its stage alignment and its failure modes. */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { readWorkflowRouting, validateWorkflowRouting } from '../src/routing.ts'
import type { RoutingCatalog, RoutingPoint, WorkflowRoute, WorkflowRouting } from '../src/routing.ts'

const assets = new URL('../assets/', import.meta.url)
const catalogPath = fileURLToPath(new URL('../assets/upstream-tree.catalog.json', import.meta.url))
const stageCatalogPath = fileURLToPath(new URL('../assets/game-studio-review/artifact-catalog.json', import.meta.url))
const script = fileURLToPath(new URL('../scripts/generate-workflow-routing.mjs', import.meta.url))
const entryPath = fileURLToPath(new URL('../assets/game-studio/SKILL.md', import.meta.url))

/** Markers the generator owns inside the studio entry. */
const ENTRY_BEGIN = '<!-- BEGIN ROUTING TABLE -->'
const ENTRY_END = '<!-- END ROUTING TABLE -->'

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

/** Read the studio entry's generated selection-table region. */
function entryRegion(): string {
  const body = readFileSync(entryPath, 'utf8')
  const begin = body.indexOf(ENTRY_BEGIN)
  const end = body.indexOf(ENTRY_END)
  if (begin === -1 || end < begin) throw new Error('the studio entry has no ordered routing-table markers')
  return body.slice(begin + ENTRY_BEGIN.length, end)
}

/** Render one packaged reference as the entry-relative path the entry cites. */
function entryReference(reference: string): string {
  const [path, heading] = reference.split('#')
  const relative = posix.relative('assets/game-studio', path!)
  return heading === undefined ? relative : relative + '#' + heading
}

/** Read the text under one second-level heading in a packaged body. */
function section(body: string, heading: string): string {
  const match = new RegExp('^## ' + heading.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&') + '$', 'mu').exec(body)
  if (match === null) return ''
  const rest = body.slice(match.index + match[0].length)
  const next = /^## /mu.exec(rest)
  return next === null ? rest : rest.slice(0, next.index)
}

/** Split the generated region into its section headings and table rows. */
function entryRows(region: string): Map<string, string[][]> {
  const sections = new Map<string, string[][]>()
  let section = ''
  for (const line of region.split('\n')) {
    const heading = /^### (.+)$/u.exec(line)
    if (heading) {
      section = heading[1]!
      sections.set(section, [])
      continue
    }
    const row = /^\| (.+) \| (.+) \| (.+) \|$/u.exec(line)
    if (!row || row[1] === 'Step' || row[1] === 'Point' || row[1] === '---') continue
    sections.get(section)!.push([row[1]!, row[2]!, row[3]!])
  }
  return sections
}

/** The rows the record's stage, point and alias view must produce in the entry table. */
function expectedEntryRows(record: WorkflowRouting): Map<string, string[][]> {
  const routes = new Map(record.workflows.map(route => [route.id, route]))
  const aliases = record.workflows.filter(route => route.aliasOf !== undefined)
  const expected = new Map<string, string[][]>()
  for (const [index, stage] of record.stages.entries()) {
    const cells: string[][] = []
    for (const step of stage.steps) {
      if (step.workflow === null) {
        cells.push([step.name, step.satisfiedBy!, '—'])
        continue
      }
      const owner = routes.get(step.workflow)!
      cells.push([step.name, '`' + owner.id + '`', '`' + entryReference(owner.reference) + '`'])
      for (const alias of aliases.filter(route => route.stage === stage.id && route.step === step.id)) {
        cells.push([step.name + ' (alias)', `\`${alias.id}\` (alias of \`${alias.aliasOf}\`)`,
          '`' + entryReference(alias.reference) + '`'])
      }
    }
    expected.set(`${index + 1}. ${stage.label}`, cells)
  }
  const pointSections: [string, readonly RoutingPoint[]][] = [
    ['Cross-cutting points', record.points.filter(point => point.kind === 'cross-cutting')],
    ['Post-release points', record.points.filter(point => point.kind === 'post-release')],
  ]
  for (const [section, points] of pointSections) {
    const cells: string[][] = []
    for (const point of points) {
      if (point.body !== undefined) cells.push([point.label, '—', '`' + entryReference(point.body) + '`'])
      for (const id of point.workflows) {
        const owner = routes.get(id)!
        cells.push([point.label, '`' + owner.id + '`', '`' + entryReference(owner.reference) + '`'])
        for (const alias of aliases.filter(route => route.point === point.id && route.aliasOf === id)) {
          cells.push([point.label, `\`${alias.id}\` (alias of \`${alias.aliasOf}\`)`,
            '`' + entryReference(alias.reference) + '`'])
        }
      }
    }
    expected.set(section, cells)
  }
  return expected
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

it('gives every verification verdict, the delegation surface and the authoring split one owner', async () => {
  const { record, catalog } = await records()
  expect(await validateWorkflowRouting(record, catalog, assets)).toEqual([])
  const routes = new Map(record.workflows.map(route => [route.id, route]))

  const chain = record.ownership.verification
  expect(chain.map(verdict => verdict.id)).toEqual([
    'story-acceptance', 'qa-plan', 'smoke-gate', 'evidence-review', 'release-check', 'stage-check',
  ])
  const owners = new Set<string>()
  for (const verdict of chain) {
    const route = routes.get(verdict.owner)
    expect(route, verdict.id).toBeDefined()
    expect(owners.has(verdict.owner), verdict.id).toBe(false)
    owners.add(verdict.owner)
    const [path, heading] = route!.reference.split('#')
    const body = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
    expect(section(body, heading!), verdict.id).toContain(`<!-- verdict: ${verdict.id} -->`)
  }

  const delegation = record.ownership.delegation
  expect(delegation.surface).toBe('assets/game-studio-team/SKILL.md')
  expect(delegation.pipelines).toEqual([
    'team-audio', 'team-combat', 'team-level', 'team-narrative', 'team-qa', 'team-ui',
    'team-polish', 'team-release', 'team-live-ops',
  ])
  const surface = readFileSync(new URL(`../${delegation.surface}`, import.meta.url), 'utf8')
  for (const pipeline of delegation.pipelines) {
    const route = routes.get(pipeline)
    expect(route, pipeline).toBeDefined()
    const [path, heading] = route!.reference.split('#')
    const relative = posix.relative(posix.dirname(delegation.surface), path!)
    expect(surface, pipeline).toContain(`\`${relative}${heading === undefined ? '' : '#' + heading}\``)
  }

  const authorSkills = new Set(record.ownership.separation.authorSkills)
  expect([...authorSkills]).toEqual(['game-studio-design', 'game-studio-content'])
  expect(record.ownership.separation.reviewers).toEqual([
    'design-review', 'review-all-gdds', 'story-readiness', 'architecture-review',
  ])
  for (const reviewer of record.ownership.separation.reviewers) {
    const route = routes.get(reviewer)
    expect(route, reviewer).toBeDefined()
    expect(authorSkills.has(route!.owner), reviewer).toBe(false)
  }
})

it('orders the verification chain, the ownership rules and the stage mismatch in the studio entry', () => {
  const region = entryRegion()
  const body = readFileSync(entryPath, 'utf8')
  const chain = region.split('\n').find(line => line.startsWith('Verification runs as one chain'))!
  let last = -1
  for (const owner of ['story-done', 'qa-plan', 'smoke-check', 'test-evidence-review',
    'release-checklist', 'gate-check']) {
    const index = chain.indexOf('`' + owner + '`')
    expect(index, owner).toBeGreaterThan(last)
    last = index
  }
  expect(region).toContain('one owner per verdict')
  expect(region).toContain('Authoring and review are separate')
  expect(region).toContain('Delegation has one surface')
  expect(body).toContain('report the mismatch between the request and the recorded stage')
})

it('rejects a step with two workflows, a workflow with two owners and a body claiming another verdict', async () => {
  const { record, catalog } = await records()
  const secondStep: WorkflowRouting = {
    ...record,
    workflows: record.workflows.map((route) => {
      if (route.id !== 'adopt') return route
      const moved: WorkflowRoute = {
        id: route.id,
        owner: route.owner,
        kind: 'stage-step',
        stage: 'concept',
        step: 'brainstorm',
        reference: route.reference,
      }
      return moved
    }),
  }
  expect((await validateWorkflowRouting(secondStep, catalog, assets)).join('\n'))
    .toMatch(/stage step concept\/brainstorm has more than one workflow/)

  const secondOwner: WorkflowRouting = {
    ...record,
    workflows: [...record.workflows, { ...record.workflows[0]!, owner: 'game-studio-content' }],
  }
  expect((await validateWorkflowRouting(secondOwner, catalog, assets)).join('\n'))
    .toMatch(/workflow adopt has two owners/)

  const twoVerdicts: WorkflowRouting = {
    ...record,
    ownership: {
      ...record.ownership,
      verification: [...record.ownership.verification, { id: 'extra', label: 'Extra', owner: 'gate-check' }],
    },
  }
  expect((await validateWorkflowRouting(twoVerdicts, catalog, assets)).join('\n'))
    .toMatch(/workflow gate-check owns verdicts stage-check and extra/)

  const reviewerAsAuthor: WorkflowRouting = {
    ...record,
    ownership: {
      ...record.ownership,
      separation: { ...record.ownership.separation, reviewers: ['design-system', 'design-review'] },
    },
  }
  expect((await validateWorkflowRouting(reviewerAsAuthor, catalog, assets)).join('\n'))
    .toMatch(/reviewer design-system is owned by authoring skill game-studio-design/)

  const reviewPath = 'assets/game-studio-review/SKILL.md'
  const review = readFileSync(new URL(`../${reviewPath}`, import.meta.url), 'utf8')
    .replace('## gate-check\n', '## gate-check\n\n<!-- verdict: story-acceptance -->\n')
  expect((await validateWorkflowRouting(record, catalog, assets, new Map([[reviewPath, review]]))).join('\n'))
    .toMatch(/claims verdict story-acceptance owned by game-studio-story/)

  const releasePath = 'assets/game-studio-release/SKILL.md'
  const release = readFileSync(new URL(`../${releasePath}`, import.meta.url), 'utf8')
    .replace('<!-- verdict: release-check -->\n', '')
  expect((await validateWorkflowRouting(record, catalog, assets, new Map([[releasePath, release]]))).join('\n'))
    .toMatch(/verdict release-check is not claimed by release-checklist/)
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

it('matches the studio entry selection table to the routing record', async () => {
  const { record } = await records()
  const region = entryRegion()
  expect(region).toContain(record.stages.map(stage => '**' + stage.label + '**').join(' → '))
  const actual = entryRows(region)
  const expected = expectedEntryRows(record)
  expect([...actual.keys()]).toEqual([...expected.keys()])
  for (const [section, cells] of expected) {
    expect(actual.get(section)!.map(row => row.join(' | ')).sort(), section)
      .toEqual(cells.map(row => row.join(' | ')).sort())
  }
  // Every routed workflow appears by name, so a dropped row cannot pass by matching a dropped expectation.
  const named = new Set([...region.matchAll(/^\| [^|]+ \| `([a-z][a-z0-9-]*)`/gmu)].map(match => match[1]!))
  expect([...named].sort()).toEqual(record.workflows.map(route => route.id).sort())
})

it('resolves every reference the studio entry cites and reads hidden bodies as files', () => {
  const body = readFileSync(entryPath, 'utf8')
  let references = 0
  for (const cells of entryRows(entryRegion()).values()) {
    for (const [, , referenceCell] of cells) {
      if (referenceCell === undefined || referenceCell === '—') continue
      const reference = /^`(.+)`$/u.exec(referenceCell)
      if (!reference) throw new Error(`unexpected reference cell ${referenceCell}`)
      const [path, heading] = reference[1]!.split('#')
      const target = join(dirname(entryPath), path!)
      expect(existsSync(target), referenceCell).toBe(true)
      if (heading !== undefined) expect(readFileSync(target, 'utf8'), referenceCell).toContain('## ' + heading + '\n')
      references += 1
    }
  }
  expect(references).toBeGreaterThanOrEqual(78)
  for (const cited of ['../threejs-craft/skills/threejs-game-director/SKILL.md',
    '../implementation-kit/skills/game-studio-implementation/SKILL.md']) {
    expect(body).toContain(cited)
    expect(existsSync(join(dirname(entryPath), cited)), cited).toBe(true)
  }
  // Hidden bodies are read as files: the entry never tells the model to load one as a skill.
  expect(body).not.toMatch(/\b(?:load|invoke)\b[^\n]*`(?:game-studio|threejs)-/iu)
})
