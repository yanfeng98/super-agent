/** Resolve keyless routing scenarios from the packaged routing record and the studio entry's rendered table. */
import { posix } from 'node:path'
import type { RoutingPoint, RoutingStage, WorkflowRoute, WorkflowRouting } from '../../src/routing.ts'

/** Markers the generator owns around the studio entry's selection table. */
const ENTRY_BEGIN = '<!-- BEGIN ROUTING TABLE -->'
const ENTRY_END = '<!-- END ROUTING TABLE -->'

/** Project facts one scenario supplies from the workspace instead of from a model. */
export interface ScenarioFacts {
  /** Recorded stage id; absent for a project that has not started. */
  readonly stage?: string
  /** Completed catalog step ids in the recorded stage. */
  readonly completedSteps?: readonly string[]
  /** Named workflow or alias the person asked for. */
  readonly request?: string
  /** Whether approved stories are ready to become Superagent tickets. */
  readonly approvedStories?: boolean
  /** Whether the project builds for the Web. */
  readonly web?: boolean
}

/** The route a scenario selects from the entry rules and the record. */
export interface ScenarioRoute {
  /** Route kind, including a reported mismatch and a point body without a workflow. */
  readonly kind: 'stage-step' | 'cross-cutting' | 'post-release' | 'point' | 'mismatch'
  /** Selected workflow id, when one was selected or refused. */
  readonly workflow?: string
  /** Skill that owns the selected workflow body. */
  readonly owner?: string
  /** Recorded stage of a stage-step route or a mismatch. */
  readonly stage?: string
  /** Catalog step id of a stage-step route. */
  readonly step?: string
  /** Routing point of a cross-cutting or post-release route. */
  readonly point?: string
  /** Package-relative reference the entry is about to read. */
  readonly reference?: string
  /** Package-relative point body read at a point without a workflow. */
  readonly body?: string
  /** Stage the named request belongs to when it does not match the recorded stage. */
  readonly requestedStage?: string
  /** Entry citation for the Web craft director, read inside the selected stage. */
  readonly director?: string
}

/** One row parsed from the entry's generated selection table. */
interface EntryRow {
  /** Section heading the row belongs to. */
  readonly section: string
  /** First cell: step or point label, including the `(alias)` suffix. */
  readonly label: string
  /** Workflow cell as written. */
  readonly workflow: string
  /** Reference cell as written. */
  readonly reference: string
}

/** Render a record reference as the entry-relative path the entry cites. */
function entryReference(reference: string): string {
  const [path, heading] = reference.split('#')
  if (path === undefined) throw new Error('routing record has an empty reference')
  const relative = posix.relative('assets/game-studio', path)
  return heading === undefined ? relative : relative + '#' + heading
}

/** Parse the generated table rows out of the studio entry body. */
function entryRows(body: string): EntryRow[] {
  const begin = body.indexOf(ENTRY_BEGIN)
  const end = body.indexOf(ENTRY_END)
  if (begin === -1 || end < begin) throw new Error('the studio entry has no routing-table markers')
  const rows: EntryRow[] = []
  let section = ''
  for (const line of body.slice(begin + ENTRY_BEGIN.length, end).split('\n')) {
    const heading = /^### (.+)$/u.exec(line)
    if (heading) {
      section = heading[1]!
      continue
    }
    const row = /^\| (.+) \| (.+) \| (.+) \|$/u.exec(line)
    if (!row || row[2] === 'Workflow' || row[2] === '---') continue
    rows.push({ section, label: row[1]!, workflow: row[2]!, reference: row[3]! })
  }
  return rows
}

/** Render one expected table row the way the entry writes it. */
function row(label: string, workflow: string, reference: string): string {
  return [label, workflow, reference].join(' | ')
}

/** Expected table rows for one stage from the record. */
function stageRows(record: WorkflowRouting, stage: RoutingStage): string[] {
  const routes = new Map(record.workflows.map(route => [route.id, route]))
  const rows: string[] = []
  for (const step of stage.steps) {
    if (step.workflow === null) {
      rows.push(row(step.name, step.satisfiedBy ?? '—', '—'))
      continue
    }
    const owner = routes.get(step.workflow)
    if (owner === undefined) throw new Error('stage step ' + stage.id + '/' + step.id + ' names an unknown workflow')
    rows.push(row(step.name, '`' + owner.id + '`', '`' + entryReference(owner.reference) + '`'))
    for (const alias of record.workflows.filter(route => route.aliasOf !== undefined &&
      route.stage === stage.id && route.step === step.id)) {
      rows.push(row(step.name + ' (alias)', `\`${alias.id}\` (alias of \`${alias.aliasOf}\`)`,
        '`' + entryReference(alias.reference) + '`'))
    }
  }
  return rows
}

/** Expected table rows for one cross-cutting or post-release point from the record. */
function pointRows(record: WorkflowRouting, point: RoutingPoint): string[] {
  const routes = new Map(record.workflows.map(route => [route.id, route]))
  const rows: string[] = []
  if (point.body !== undefined) rows.push(row(point.label, '—', '`' + entryReference(point.body) + '`'))
  for (const id of point.workflows) {
    const owner = routes.get(id)
    if (owner === undefined) throw new Error('point ' + point.id + ' names an unknown workflow ' + id)
    rows.push(row(point.label, '`' + owner.id + '`', '`' + entryReference(owner.reference) + '`'))
    for (const alias of record.workflows.filter(route => route.aliasOf === id && route.point === point.id)) {
      rows.push(row(point.label, `\`${alias.id}\` (alias of \`${alias.aliasOf}\`)`,
        '`' + entryReference(alias.reference) + '`'))
    }
  }
  return rows
}

/** Expected table rows for every point of one kind, because the entry groups them in one section. */
function pointSectionRows(record: WorkflowRouting, kind: RoutingPoint['kind']): string[] {
  return record.points.filter(point => point.kind === kind).flatMap(point => pointRows(record, point))
}

/** Fail when one scenario's entry section does not match the record's view of it. */
function agree(scenario: string, section: string, expected: string[], actual: EntryRow[]): void {
  const written = actual.filter(entry => entry.section === section)
    .map(entry => row(entry.label, entry.workflow, entry.reference)).sort()
  const wanted = [...expected].sort()
  if (JSON.stringify(written) !== JSON.stringify(wanted)) {
    throw new Error('entry and routing record disagree on ' + scenario + ' (' + section + '): entry has ' +
      JSON.stringify(written) + ', record has ' + JSON.stringify(wanted))
  }
}

/** Read one stage by id or fail with the scenario's vocabulary. */
function stageById(record: WorkflowRouting, id: string): RoutingStage {
  const stage = record.stages.find(candidate => candidate.id === id)
  if (stage === undefined) throw new Error('recorded stage ' + id + ' is not in the routing record')
  return stage
}

/** The entry section that renders one stage or point. */
function sectionOf(record: WorkflowRouting, target: RoutingStage | RoutingPoint): string {
  if ('steps' in target) {
    const index = record.stages.indexOf(target)
    return `${index + 1}. ${target.label}`
  }
  return target.kind === 'cross-cutting' ? 'Cross-cutting points' : 'Post-release points'
}

/** Build the scenario route for one workflow, checking its entry view against the record first. */
function select(record: WorkflowRouting, stage: RoutingStage | undefined, route: WorkflowRoute,
  rows: EntryRow[], scenario: string, director?: string): ScenarioRoute {
  if (stage !== undefined) {
    agree(scenario, sectionOf(record, stage), stageRows(record, stage), rows)
  }
  if (route.point !== undefined) {
    const point = record.points.find(candidate => candidate.id === route.point)
    if (point === undefined) throw new Error('workflow ' + route.id + ' names an unknown point ' + route.point)
    agree(scenario, sectionOf(record, point), pointSectionRows(record, point.kind), rows)
    if (!pointRows(record, point).some(written => written.includes('`' + route.id + '`'))) {
      throw new Error('routing point ' + point.id + ' does not read workflow ' + route.id)
    }
  }
  return {
    kind: route.kind,
    workflow: route.id,
    owner: route.owner,
    ...(route.stage === undefined ? {} : { stage: route.stage }),
    ...(route.step === undefined ? {} : { step: route.step }),
    ...(route.point === undefined ? {} : { point: route.point }),
    reference: route.reference,
    ...(director === undefined ? {} : { director }),
  }
}

/**
 * Resolve one scenario with the entry's selection rules over the routing record.
 *
 * The default is the recorded stage's next required step; a named request is allowed only inside the
 * current stage or at a cross-cutting point; approved stories select the handoff point; a Web project
 * keeps the studio stage and reads the craft director inside that stage. Every selection reconciles the
 * entry's rendered table with the record, so a disagreement fails the scenario instead of passing.
 *
 * @param record - Packaged routing record.
 * @param entry - Studio entry body with its generated selection table.
 * @param facts - Project facts the scenario supplies.
 * @param scenario - Scenario name used in disagreement failures.
 * @returns The selected route, mismatch or point body.
 */
export function resolveScenario(record: WorkflowRouting, entry: string, facts: ScenarioFacts,
  scenario: string): ScenarioRoute {
  const rows = entryRows(entry)
  const routes = new Map(record.workflows.map(route => [route.id, route]))
  const directorReference = '../threejs-craft/skills/threejs-game-director/SKILL.md'
  const webDirector = entry.includes('`' + directorReference + '`') ? directorReference : undefined
  if (facts.web === true && webDirector === undefined) {
    throw new Error('the studio entry does not name the Web craft director')
  }
  const director = facts.web === true ? webDirector : undefined

  if (facts.approvedStories === true) {
    const handoff = record.points.find(point => point.id === 'handoff')
    if (handoff?.body === undefined) throw new Error('the routing record has no handoff point body')
    agree(scenario, sectionOf(record, handoff), pointSectionRows(record, handoff.kind), rows)
    return { kind: 'point', point: handoff.id, body: handoff.body }
  }

  const recorded = stageById(record, facts.stage ?? record.stages[0]?.id ?? 'concept')

  if (facts.request !== undefined) {
    const asked = routes.get(facts.request)
    if (asked === undefined) throw new Error('named request ' + facts.request + ' is not routed')
    const route = asked.aliasOf === undefined ? asked : routes.get(asked.aliasOf)
    if (route === undefined) throw new Error('named request ' + facts.request + ' resolves to no workflow')
    if (route.kind === 'stage-step') {
      if (route.stage === undefined) throw new Error('workflow ' + route.id + ' has no stage')
      const requested = stageById(record, route.stage)
      agree(scenario, sectionOf(record, recorded), stageRows(record, recorded), rows)
      agree(scenario, sectionOf(record, requested), stageRows(record, requested), rows)
      if (requested.id !== recorded.id) {
        return {
          kind: 'mismatch',
          workflow: route.id,
          stage: recorded.id,
          requestedStage: requested.id,
        }
      }
      return select(record, recorded, route, rows, scenario, director)
    }
    agree(scenario, sectionOf(record, recorded), stageRows(record, recorded), rows)
    return select(record, undefined, route, rows, scenario, director)
  }

  const completed = new Set(facts.completedSteps ?? [])
  const next = recorded.steps.find(step => step.workflow !== null && !completed.has(step.id))
  if (next === undefined || next.workflow === null) {
    throw new Error('stage ' + recorded.id + ' has no remaining workflow step')
  }
  const route = routes.get(next.workflow)
  if (route === undefined) throw new Error('step ' + recorded.id + '/' + next.id + ' names an unknown workflow')
  return select(record, recorded, route, rows, scenario, director)
}
