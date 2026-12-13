/** Verify the fused studio entry end to end with a keyless routing-scenario table. */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { readWorkflowRouting } from '../src/routing.ts'
import type { WorkflowRoute, WorkflowRouting } from '../src/routing.ts'
import { resolveScenario } from './fixtures/studio-route.ts'
import type { ScenarioFacts, ScenarioRoute } from './fixtures/studio-route.ts'

const assets = new URL('../assets/', import.meta.url)
const entryPath = fileURLToPath(new URL('../assets/game-studio/SKILL.md', import.meta.url))

/** One representative request and the route the entry rules must select from the record. */
interface Scenario {
  /** Scenario name used in failure messages. */
  readonly name: string
  /** Project facts the workspace would supply. */
  readonly facts: ScenarioFacts
  /** Route the entry rules must select. */
  readonly expected: ScenarioRoute
  /** Entry rule the scenario exercises, as the entry body states it. */
  readonly rule: string
}

const scenarios: readonly Scenario[] = [
  {
    name: 'a new project routes to concept',
    facts: {},
    expected: { kind: 'stage-step', workflow: 'brainstorm', stage: 'concept', step: 'brainstorm' },
    rule: "By default select the recorded stage's next required step",
  },
  {
    name: "a resumed project routes to the recorded stage's next step",
    facts: {
      stage: 'production',
      completedSteps: ['sprint-plan', 'story-readiness'],
    },
    expected: { kind: 'stage-step', workflow: 'dev-story', stage: 'production', step: 'implement' },
    rule: "By default select the recorded stage's next required step",
  },
  {
    name: 'a combat request in production routes to combat',
    facts: { stage: 'production', completedSteps: ['sprint-plan'], request: 'team-combat' },
    expected: { kind: 'cross-cutting', workflow: 'team-combat', point: 'delegation' },
    rule: 'only when that workflow belongs to the current stage or is cross-cutting',
  },
  {
    name: 'an out-of-stage request is reported as a mismatch',
    facts: { stage: 'concept', request: 'perf-profile' },
    expected: { kind: 'mismatch', workflow: 'perf-profile', stage: 'concept', requestedStage: 'polish' },
    rule: 'report the mismatch between the request and the recorded stage',
  },
  {
    name: 'approved stories route to handoff',
    facts: {
      stage: 'production',
      completedSteps: ['sprint-plan', 'story-readiness', 'implement', 'code-review', 'story-done'],
      approvedStories: true,
    },
    expected: { kind: 'point', point: 'handoff', body: 'assets/game-studio-handoff/SKILL.md' },
    rule: 'Hand approved stories to Superagent',
  },
  {
    name: 'a Web game routes to the director inside the phase',
    facts: {
      stage: 'pre-production',
      completedSteps: ['asset-spec', 'ux-design', 'ux-review'],
      web: true,
    },
    expected: {
      kind: 'stage-step',
      workflow: 'prototype',
      stage: 'pre-production',
      step: 'prototype',
      director: '../threejs-craft/skills/threejs-game-director/SKILL.md',
    },
    rule: '`../threejs-craft/skills/threejs-game-director/SKILL.md`',
  },
]

/** Read the packaged record and entry the scenarios route through. */
async function loaded(): Promise<{ record: WorkflowRouting; entry: string }> {
  return { record: await readWorkflowRouting(assets), entry: readFileSync(entryPath, 'utf8') }
}

/** One scenario by name, or a failure naming the table entry that vanished. */
function scenario(name: string): Scenario {
  const found = scenarios.find(candidate => candidate.name === name)
  if (found === undefined) throw new Error('missing scenario ' + name)
  return found
}

it('passes every keyless scenario through the routing record and the entry rules', async () => {
  const { record, entry } = await loaded()
  for (const candidate of scenarios) {
    const route = resolveScenario(record, entry, candidate.facts, candidate.name)
    expect(route, candidate.name).toMatchObject(candidate.expected)
    expect(entry, candidate.name).toContain(candidate.rule)
    if (route.reference !== undefined) {
      const [, path, heading] = /^(.+)#(.+)$/u.exec(route.reference) ?? []
      if (path === undefined || heading === undefined) throw new Error('reference without a heading: ' + route.reference)
      expect(readFileSync(new URL('../' + path, import.meta.url), 'utf8'), candidate.name)
        .toContain('## ' + heading + '\n')
    }
  }
  expect(entry).toContain('Before reading the procedure, name the selected workflow and the reference you are about to read')
})

it('routes the resumed project to the stage step after the completed work', async () => {
  const { record, entry } = await loaded()
  const route = resolveScenario(record, entry, scenario("a resumed project routes to the recorded stage's next step").facts,
    'resumed')
  const production = record.stages.find(stage => stage.id === 'production')
  expect(production).toBeDefined()
  expect(route).toMatchObject({ kind: 'stage-step', workflow: 'dev-story', stage: 'production', step: 'implement' })
  expect(production?.steps.find(step => step.id === 'implement')?.workflow).toBe('dev-story')
})

it('reports an out-of-stage request instead of silently running it', async () => {
  const { record, entry } = await loaded()
  const route = resolveScenario(record, entry, scenario('an out-of-stage request is reported as a mismatch').facts,
    'mismatch')
  expect(route).toMatchObject({ kind: 'mismatch', stage: 'concept', requestedStage: 'polish', workflow: 'perf-profile' })
  expect(entry).toContain('report the mismatch between the request and the recorded stage and ask')
})

it('reads combat through the one delegation surface inside the production stage', async () => {
  const { record, entry } = await loaded()
  const route = resolveScenario(record, entry, scenario('a combat request in production routes to combat').facts,
    'combat')
  expect(route).toMatchObject({ kind: 'cross-cutting', workflow: 'team-combat', point: 'delegation' })
  const delegation = record.ownership.delegation
  expect(delegation.pipelines).toContain('team-combat')
  const surface = readFileSync(new URL('../' + delegation.surface, import.meta.url), 'utf8')
  expect(surface).toContain('`../game-studio-combat/SKILL.md#team-combat`')
  if (route.reference === undefined) throw new Error('team-combat has no reference')
  expect(readFileSync(new URL('../' + route.reference, import.meta.url), 'utf8')).toContain('## team-combat\n')
})

it('hands approved stories to the handoff point at the end of the story chain', async () => {
  const { record, entry } = await loaded()
  const route = resolveScenario(record, entry, scenario('approved stories route to handoff').facts, 'handoff')
  expect(route).toMatchObject({ kind: 'point', point: 'handoff', body: 'assets/game-studio-handoff/SKILL.md' })
  if (route.body === undefined) throw new Error('handoff has no body')
  const body = readFileSync(new URL('../' + route.body, import.meta.url), 'utf8')
  expect(body).toContain('Use the Superagent `eng-to-superagent` contract')
  expect(body).toContain('docs/specs/<feature>/superagent.yml')
})

it('loads the Web craft director inside the selected stage instead of a second route', async () => {
  const { record, entry } = await loaded()
  const route = resolveScenario(record, entry, scenario('a Web game routes to the director inside the phase').facts,
    'web')
  expect(route).toMatchObject({
    kind: 'stage-step', workflow: 'prototype', stage: 'pre-production', step: 'prototype',
    director: '../threejs-craft/skills/threejs-game-director/SKILL.md',
  })
  const directorBody = readFileSync(join(dirname(entryPath), route.director!), 'utf8')
  expect(directorBody).toContain('The studio stage owns when work happens')
  expect(directorBody).toContain("This entry is Game Studio's Web craft route, not a second studio")
  const owner = record.workflows.find(candidate => candidate.id === route.workflow)?.owner
  expect(owner).toBe('game-studio-prototype')
  if (owner === undefined) throw new Error('the selected Web workflow has no owner')
  expect(directorBody).toContain('`' + owner + '`')
})

it('fails a scenario when the entry and the routing record disagree', async () => {
  const { record, entry } = await loaded()
  const resumed = scenario("a resumed project routes to the recorded stage's next step")

  const moved = {
    ...record,
    workflows: record.workflows.map((route): WorkflowRoute => route.id === 'dev-story'
      ? { ...route, reference: 'assets/game-studio-story/SKILL.md#code-review' }
      : route),
  }
  expect(() => resolveScenario(moved, entry, resumed.facts, resumed.name))
    .toThrow(/entry and routing record disagree on/)

  const edited = entry.replace('`../game-studio-story/SKILL.md#dev-story`', '`../game-studio-story/SKILL.md#code-review`')
  expect(edited).not.toBe(entry)
  expect(() => resolveScenario(record, edited, resumed.facts, resumed.name))
    .toThrow(/entry and routing record disagree on/)
})
