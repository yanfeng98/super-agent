/** Generate the packaged Game Studio routing record from the workflow and stage catalogs. */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { posix, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'

const base = new URL('../', import.meta.url)
const packageRoot = resolve(fileURLToPath(base))
const archive = fileURLToPath(new URL('upstream/game-studios.tar.gz', base))

/** Catalog step owner used when the step is satisfied by its artifact rather than a workflow. */
const ARTIFACT = 'artifact'
/** Catalog step owner used when the step is the delegation surface rather than a workflow. */
const DELEGATION = 'delegation'

/**
 * The owner workflow of every step in the seven-phase catalog.
 *
 * A step is `artifact` when its artifact is produced by the workflow that owns another step with the
 * same command; the artifact is not a second workflow. A step is `delegation` when the catalog names
 * no command for it. Both are recorded without an owner workflow.
 */
const STAGE_OWNERS = {
  'concept/brainstorm': 'brainstorm',
  'concept/game-concept': ARTIFACT,
  'concept/engine-setup': 'setup-engine',
  'concept/design-review-concept': 'design-review',
  'concept/art-bible': 'art-bible',
  'concept/map-systems': 'map-systems',
  'systems-design/design-system': 'design-system',
  'systems-design/design-review': 'design-review',
  'systems-design/review-all-gdds': 'review-all-gdds',
  'systems-design/consistency-check': 'consistency-check',
  'technical-setup/create-architecture': 'create-architecture',
  'technical-setup/architecture-decision': 'architecture-decision',
  'technical-setup/architecture-review': 'architecture-review',
  'technical-setup/control-manifest': 'create-control-manifest',
  'technical-setup/accessibility-doc': ARTIFACT,
  'technical-setup/interaction-patterns': ARTIFACT,
  'technical-setup/test-setup': 'test-setup',
  'pre-production/entity-inventory': ARTIFACT,
  'pre-production/asset-spec': 'asset-spec',
  'pre-production/ux-design': 'ux-design',
  'pre-production/ux-review': 'ux-review',
  'pre-production/prototype': 'prototype',
  'pre-production/create-epics': 'create-epics',
  'pre-production/create-stories': 'create-stories',
  'pre-production/sprint-plan': ARTIFACT,
  'pre-production/vertical-slice': 'vertical-slice',
  'production/sprint-plan': 'sprint-plan',
  'production/story-readiness': 'story-readiness',
  'production/implement': 'dev-story',
  'production/code-review': 'code-review',
  'production/story-done': 'story-done',
  'production/qa-plan': 'qa-plan',
  'production/bug-report': 'bug-report',
  'production/retrospective': 'retrospective',
  'production/team-feature': DELEGATION,
  'production/scope-check': 'scope-check',
  'production/sprint-status': 'sprint-status',
  'polish/perf-profile': 'perf-profile',
  'polish/balance-check': 'balance-check',
  'polish/asset-audit': 'asset-audit',
  'polish/playtest-polish': 'playtest-report',
  'polish/team-polish': 'team-polish',
  'polish/security-audit': 'security-audit',
  'polish/localize-qa': 'localize',
  'polish/release-checklist': 'release-checklist',
  'polish/changelog': 'write-changelog',
  'polish/patch-notes': 'patch-notes',
  'release/launch-checklist': 'launch-checklist',
  'release/team-release': 'team-release',
}

/** Points outside the seven-phase ladder, each naming the workflows read at that point. */
const POINTS = [
  {
    id: 'stage-gate',
    kind: 'cross-cutting',
    label: 'Stage gate at every phase transition',
    workflows: ['gate-check'],
  },
  {
    id: 'scope-cut',
    kind: 'cross-cutting',
    label: 'Scope cut at a gate',
    workflows: ['cut'],
  },
  {
    id: 'handoff',
    kind: 'cross-cutting',
    label: 'Hand approved stories to Superagent',
    body: 'assets/game-studio-handoff/SKILL.md',
    workflows: [],
  },
  {
    id: 'studio-settings',
    kind: 'cross-cutting',
    label: 'Studio settings and skill quality',
    workflows: ['project-settings', 'skill-improve', 'skill-test'],
  },
  {
    id: 'web-prototype-growth',
    kind: 'cross-cutting',
    label: 'Grow an approved Web prototype',
    body: 'assets/game-studio-grow/SKILL.md',
    workflows: [],
  },
  {
    id: 'delegation',
    kind: 'cross-cutting',
    label: 'Delegation surface and named pipelines',
    body: 'assets/game-studio-team/SKILL.md',
    workflows: ['team-audio', 'team-combat', 'team-level', 'team-narrative', 'team-qa', 'team-ui'],
  },
  {
    id: 'verification',
    kind: 'cross-cutting',
    label: 'Build verification and test support',
    workflows: ['smoke-check', 'test-evidence-review', 'test-flakiness', 'test-helpers', 'regression-suite', 'soak-test'],
  },
  {
    id: 'project-intake',
    kind: 'cross-cutting',
    label: 'Project intake and next-step selection',
    workflows: ['start', 'next-step', 'project-stage-detect'],
  },
  {
    id: 'studio-adoption',
    kind: 'cross-cutting',
    label: 'Adopt an existing game project',
    workflows: ['adopt'],
  },
  {
    id: 'design-change',
    kind: 'cross-cutting',
    label: 'Quick design decisions and design-change propagation',
    workflows: ['quick-design', 'propagate-design-change'],
  },
  {
    id: 'studio-documentation',
    kind: 'cross-cutting',
    label: 'Documentation and role onboarding',
    workflows: ['onboard', 'reverse-document'],
  },
  {
    id: 'content-support',
    kind: 'cross-cutting',
    label: 'Content gap review',
    workflows: ['content-audit'],
  },
  {
    id: 'production-support',
    kind: 'cross-cutting',
    label: 'Production tracking and defect intake',
    workflows: ['estimate', 'milestone-review', 'tech-debt', 'bug-triage'],
  },
  {
    id: 'maintenance',
    kind: 'post-release',
    label: 'Post-release maintenance',
    workflows: ['hotfix', 'day-one-patch', 'team-live-ops'],
  },
]

/** Published commands that keep their own body but resolve to the same workflow. */
const ALIASES = [
  { id: 'help', workflow: 'next-step' },
  { id: 'settings', workflow: 'project-settings' },
  { id: 'changelog', workflow: 'write-changelog' },
]

/** Verification verdicts in chain order, each owned by exactly one workflow. */
const VERDICTS = [
  { id: 'story-acceptance', label: 'Story acceptance', owner: 'story-done' },
  { id: 'qa-plan', label: 'QA plan and coverage', owner: 'qa-plan' },
  { id: 'smoke-gate', label: 'Smoke gate', owner: 'smoke-check' },
  { id: 'evidence-review', label: 'Evidence adequacy', owner: 'test-evidence-review' },
  { id: 'release-check', label: 'Release readiness', owner: 'release-checklist' },
  { id: 'stage-check', label: 'Stage gate', owner: 'gate-check' },
]

/** The single delegation surface and the team pipelines read through it. */
const DELEGATION_SURFACE = 'assets/game-studio-team/SKILL.md'
/** Team pipelines whose detailed procedures stay in their discipline bodies. */
const TEAM_PIPELINES = [
  'team-audio', 'team-combat', 'team-level', 'team-narrative', 'team-qa', 'team-ui',
  'team-polish', 'team-release', 'team-live-ops',
]

/** Skills that author design and content, and the workflows that review their output. */
const AUTHOR_SKILLS = ['game-studio-design', 'game-studio-content']
/** Workflows that review authoring; none of them may be owned by an authoring skill. */
const REVIEWERS = ['design-review', 'review-all-gdds', 'story-readiness', 'architecture-review']

/** The workflow each stage-catalog command runs. */
const COMMAND_WORKFLOWS = {
  '/brainstorm': 'brainstorm',
  '/setup-engine': 'setup-engine',
  '/design-review': 'design-review',
  '/art-bible': 'art-bible',
  '/map-systems': 'map-systems',
  '/design-system': 'design-system',
  '/review-all-gdds': 'review-all-gdds',
  '/consistency-check': 'consistency-check',
  '/create-architecture': 'create-architecture',
  '/architecture-decision': 'architecture-decision',
  '/architecture-review': 'architecture-review',
  '/create-control-manifest': 'create-control-manifest',
  '/ux-design': 'ux-design',
  '/test-setup': 'test-setup',
  '/asset-spec': 'asset-spec',
  '/ux-review': 'ux-review',
  '/prototype': 'prototype',
  '/create-epics': 'create-epics',
  '/create-stories': 'create-stories',
  '/sprint-plan': 'sprint-plan',
  '/vertical-slice': 'vertical-slice',
  '/story-readiness': 'story-readiness',
  '/dev-story': 'dev-story',
  '/code-review': 'code-review',
  '/story-done': 'story-done',
  '/qa-plan': 'qa-plan',
  '/bug-report': 'bug-report',
  '/retrospective': 'retrospective',
  '/scope-check': 'scope-check',
  '/sprint-status': 'sprint-status',
  '/perf-profile': 'perf-profile',
  '/balance-check': 'balance-check',
  '/asset-audit': 'asset-audit',
  '/playtest-report': 'playtest-report',
  '/team-polish': 'team-polish',
  '/security-audit': 'security-audit',
  '/localize': 'localize',
  '/release-checklist': 'release-checklist',
  '/write-changelog': 'write-changelog',
  '/patch-notes': 'patch-notes',
  '/launch-checklist': 'launch-checklist',
  '/team-release': 'team-release',
}

/** Read a JSON record, naming the file in the failure. */
function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    throw new Error('Could not read ' + path + ': ' + error.message)
  }
}

/** Accept a package-relative file path and return it when it exists inside the package. */
function packagePath(relative, label) {
  if (typeof relative !== 'string' || !relative || relative.includes('\\') || relative.includes('\0') ||
      relative.split('/').some(part => !part || part === '.' || part === '..' || /[:]/u.test(part))) {
    throw new Error(label + ' must be a package-relative path, not ' + JSON.stringify(relative))
  }
  const target = resolve(packageRoot, relative)
  if (target !== packageRoot && !target.startsWith(packageRoot + sep)) {
    throw new Error(label + ' points outside the package: ' + relative)
  }
  if (!existsSync(target)) throw new Error(label + ' does not exist: ' + relative)
  return target
}

/** Derive one workflow's packaged reference and prove its heading exists. */
function workflowReference(owner, workflow) {
  if (!/^[a-z][a-z0-9-]*$/u.test(owner)) throw new Error('Unsafe owner skill name ' + JSON.stringify(owner))
  const reference = 'assets/' + owner + '/SKILL.md#' + workflow
  const [path, heading] = reference.split('#')
  const body = readFileSync(packagePath(path, 'Owner reference'), 'utf8')
  if (!new RegExp('^## ' + heading.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&') + '$', 'mu').test(body)) {
    throw new Error('Owner reference has no heading for ' + workflow + ': ' + reference)
  }
  return reference
}

/** Return the text under one `## heading`, up to the next second-level heading. */
function bodySection(body, heading) {
  const match = new RegExp('^## ' + heading.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&') + '$', 'mu').exec(body)
  if (match === null) return undefined
  const rest = body.slice(match.index + match[0].length)
  const next = /^## /mu.exec(rest)
  return next === null ? rest : rest.slice(0, next.index)
}

/** One route target shared by a workflow and, when present, its alias. */
function routeFields(route) {
  if (route.kind === 'stage-step') return { kind: route.kind, stage: route.stage, step: route.step }
  return { kind: route.kind, point: route.point }
}

/**
 * Build the routing record.
 * @param {object} input - Catalog and source paths plus their parsed contents.
 * @returns {object} The generated record.
 */
function buildRouting(input) {
  const { workflows, stageCatalog, sourceCatalog } = input
  const workflowIds = new Set()
  for (const workflow of workflows.workflows) {
    if (typeof workflow.id !== 'string' || !/^[a-z][a-z0-9-]*$/u.test(workflow.id)) {
      throw new Error('The workflow catalog has an unsafe id: ' + JSON.stringify(workflow.id))
    }
    if (workflowIds.has(workflow.id)) throw new Error('The workflow catalog duplicates ' + workflow.id)
    workflowIds.add(workflow.id)
  }
  if (stageCatalog.revision !== workflows.revision) {
    throw new Error('The stage catalog revision does not match the workflow catalog')
  }
  const sourcePhases = sourceCatalog.phases ?? {}
  const catalogPhases = stageCatalog.phases ?? {}
  if (JSON.stringify(Object.keys(catalogPhases)) !== JSON.stringify(Object.keys(sourcePhases))) {
    throw new Error('The stage catalog phases do not match the pinned workflow catalog')
  }

  const stageSites = new Map()
  const stageKeys = new Set()
  for (const [phase, phaseCatalog] of Object.entries(catalogPhases)) {
    const sourcePhase = sourcePhases[phase]
    if (!sourcePhase || phaseCatalog.label !== sourcePhase.label) {
      throw new Error('The stage catalog label for ' + phase + ' does not match the pinned workflow catalog')
    }
    if (!Array.isArray(phaseCatalog.steps) || phaseCatalog.steps.length !== sourcePhase.steps.length) {
      throw new Error('The stage catalog steps for ' + phase + ' do not match the pinned workflow catalog')
    }
    for (const [index, step] of phaseCatalog.steps.entries()) {
      const sourceStep = sourcePhase.steps[index]
      const projected = {
        id: sourceStep.id,
        name: sourceStep.name,
        required: sourceStep.required === true,
        repeatable: sourceStep.repeatable === true,
        ...(sourceStep.artifact ? { artifact: sourceStep.artifact } : {}),
      }
      if (JSON.stringify(projected) !== JSON.stringify(step)) {
        throw new Error('The stage catalog step ' + phase + '/' + step.id + ' does not match the pinned workflow catalog')
      }
      const key = phase + '/' + step.id
      stageKeys.add(key)
      const owner = STAGE_OWNERS[key]
      if (owner === undefined) throw new Error('No routing owner for stage step ' + key)
      const command = sourceStep.command
      if (owner === ARTIFACT) {
        if (!step.artifact) throw new Error('Stage step ' + key + ' is artifact-only without an artifact')
        const canonical = COMMAND_WORKFLOWS[command]
        if (!canonical) throw new Error('Stage step ' + key + ' has no command workflow to name its owner')
        const sites = Object.entries(STAGE_OWNERS).filter(([, value]) => value === canonical).map(([name]) => name)
        if (sites.length === 0 || sites.includes(key)) {
          throw new Error('Stage step ' + key + ' has no separate workflow for its artifact')
        }
      } else if (owner === DELEGATION) {
        if (command !== undefined) throw new Error('Stage step ' + key + ' has a command but no workflow owner')
      } else {
        if (!workflowIds.has(owner)) throw new Error('Stage step ' + key + ' names an unknown workflow ' + owner)
        if (!command || COMMAND_WORKFLOWS[command] !== owner) {
          throw new Error('Stage step ' + key + ' does not belong to ' + owner + ' in the pinned workflow catalog')
        }
        const sites = stageSites.get(owner) ?? []
        sites.push({ stage: phase, step: step.id, label: step.name })
        stageSites.set(owner, sites)
      }
    }
  }
  for (const key of Object.keys(STAGE_OWNERS)) {
    if (!stageKeys.has(key)) throw new Error('Routing owner ' + key + ' is not a stage-catalog step')
  }
  for (const command of Object.keys(COMMAND_WORKFLOWS)) {
    if (!Object.values(sourcePhases).some(phase => phase.steps.some(step => step.command === command))) {
      throw new Error('Command ' + command + ' is not in the pinned workflow catalog')
    }
  }

  const pointByWorkflow = new Map()
  const pointIds = new Set()
  const pointById = new Map(POINTS.map(point => [point.id, point]))
  for (const point of POINTS) {
    if (pointIds.has(point.id)) throw new Error('Duplicate routing point ' + point.id)
    pointIds.add(point.id)
    if (point.kind !== 'cross-cutting' && point.kind !== 'post-release') {
      throw new Error('Routing point ' + point.id + ' has an unknown kind ' + point.kind)
    }
    for (const workflow of point.workflows) {
      if (!workflowIds.has(workflow)) throw new Error('Routing point ' + point.id + ' names an unknown workflow ' + workflow)
      if (stageSites.has(workflow)) throw new Error('Workflow ' + workflow + ' is both a stage step and a point service')
      if (pointByWorkflow.has(workflow)) throw new Error('Workflow ' + workflow + ' is routed twice')
      pointByWorkflow.set(workflow, point.id)
    }
  }

  const aliasById = new Map(ALIASES.map(alias => [alias.id, alias]))
  for (const alias of ALIASES) {
    if (!workflowIds.has(alias.id)) throw new Error('Alias ' + alias.id + ' is not a catalog workflow')
    if (!workflowIds.has(alias.workflow)) throw new Error('Alias ' + alias.id + ' resolves to an unknown workflow')
    if (alias.id === alias.workflow || aliasById.has(alias.workflow)) {
      throw new Error('Alias ' + alias.id + ' does not resolve to a canonical workflow')
    }
    if (stageSites.has(alias.id) || pointByWorkflow.has(alias.id)) {
      throw new Error('Alias ' + alias.id + ' is also routed as a workflow owner')
    }
    if (!stageSites.has(alias.workflow) && !pointByWorkflow.has(alias.workflow)) {
      throw new Error('Alias ' + alias.id + ' resolves to an unrouted workflow ' + alias.workflow)
    }
  }

  /** The route a workflow owns, choosing the step whose id matches it when the workflow repeats. */
  function routeFor(workflow) {
    const sites = stageSites.get(workflow)
    if (sites) {
      const canonical = sites.find(site => site.step === workflow) ?? sites[0]
      return { kind: 'stage-step', stage: canonical.stage, step: canonical.step }
    }
    const point = pointByWorkflow.get(workflow)
    if (point) return { kind: pointById.get(point).kind, point }
    return undefined
  }

  const routes = new Map()
  for (const workflow of workflows.workflows) {
    if (aliasById.has(workflow.id)) continue
    const route = routeFor(workflow.id)
    if (!route) throw new Error('No routing entry for workflow ' + workflow.id)
    routes.set(workflow.id, route)
  }
  for (const alias of ALIASES) {
    const route = routes.get(alias.workflow)
    if (!route) throw new Error('Alias ' + alias.id + ' has no canonical route')
    routes.set(alias.id, route)
  }
  for (const id of workflowIds) {
    if (!routes.has(id)) throw new Error('Workflow ' + id + ' has no routing entry')
  }

  const ownerById = new Map(workflows.workflows.map(workflow => [workflow.id, workflow.dshSkill]))
  /** The packaged reference of one workflow, resolving an alias to its canonical workflow. */
  function referenceFor(id) {
    const alias = aliasById.get(id)
    return workflowReference(ownerById.get(id), alias ? alias.workflow : id)
  }

  const verdictIds = new Set()
  const verdictOwner = new Map()
  for (const verdict of VERDICTS) {
    if (verdictIds.has(verdict.id)) throw new Error('Verdict ' + verdict.id + ' is listed more than once')
    verdictIds.add(verdict.id)
    if (!routes.has(verdict.owner)) throw new Error('Verdict ' + verdict.id + ' names an unrouted workflow ' + verdict.owner)
    if (verdictOwner.has(verdict.owner)) {
      throw new Error('Workflow ' + verdict.owner + ' owns verdicts ' + verdictOwner.get(verdict.owner) + ' and ' + verdict.id)
    }
    verdictOwner.set(verdict.owner, verdict.id)
    const reference = referenceFor(verdict.owner)
    const [path, heading] = reference.split('#')
    const section = bodySection(readFileSync(packagePath(path, 'Verdict owner'), 'utf8'), heading)
    if (section === undefined || !section.includes('<!-- verdict: ' + verdict.id + ' -->')) {
      throw new Error('Verdict ' + verdict.id + ' is not claimed by ' + verdict.owner + ' in ' + reference)
    }
  }

  const surfaceBody = readFileSync(packagePath(DELEGATION_SURFACE, 'Delegation surface'), 'utf8')
  const surfaceDirectory = posix.dirname(DELEGATION_SURFACE)
  for (const pipeline of TEAM_PIPELINES) {
    if (!routes.has(pipeline)) throw new Error('Team pipeline ' + pipeline + ' has no route')
    const [path, heading] = referenceFor(pipeline).split('#')
    const relative = posix.relative(surfaceDirectory, path)
    const cited = heading === undefined ? relative : relative + '#' + heading
    if (!surfaceBody.includes('`' + cited + '`')) {
      throw new Error('Delegation surface does not read pipeline ' + pipeline + ': ' + cited)
    }
  }

  const authorSkills = new Set(AUTHOR_SKILLS)
  for (const skill of authorSkills) {
    if (!workflows.workflows.some(workflow => workflow.dshSkill === skill)) {
      throw new Error('Authoring skill ' + skill + ' owns no workflow')
    }
  }
  for (const reviewer of REVIEWERS) {
    if (!routes.has(reviewer)) throw new Error('Reviewer ' + reviewer + ' has no route')
    const owner = ownerById.get(reviewer)
    if (owner !== undefined && authorSkills.has(owner)) {
      throw new Error('Reviewer ' + reviewer + ' is owned by authoring skill ' + owner)
    }
  }

  const recordWorkflows = workflows.workflows.map((workflow) => {
    const alias = aliasById.get(workflow.id)
    const route = routes.get(workflow.id)
    const target = alias ? alias.workflow : workflow.id
    return {
      id: workflow.id,
      owner: workflow.dshSkill,
      ...routeFields(route),
      ...(alias ? { aliasOf: target } : {}),
      reference: workflowReference(workflow.dshSkill, target),
    }
  })

  const stages = Object.entries(catalogPhases).map(([phase, phaseCatalog]) => ({
    id: phase,
    label: phaseCatalog.label,
    ...(sourcePhases[phase].next_phase ? { next: sourcePhases[phase].next_phase } : {}),
    steps: phaseCatalog.steps.map((step) => {
      const owner = STAGE_OWNERS[phase + '/' + step.id]
      return {
        id: step.id,
        name: step.name,
        workflow: owner === ARTIFACT || owner === DELEGATION ? null : owner,
        ...(owner === ARTIFACT || owner === DELEGATION ? { satisfiedBy: owner } : {}),
      }
    }),
  }))

  const points = POINTS.map((point) => ({
    id: point.id,
    kind: point.kind,
    label: point.label,
    ...(point.body ? { body: 'assets/' + point.body.replace(/^assets\//u, '') } : {}),
    workflows: [...point.workflows],
  }))
  for (const point of points) {
    if (point.body) packagePath(point.body, 'Routing point ' + point.id)
  }

  return {
    revision: workflows.revision,
    sources: {
      workflows: 'assets/upstream-tree.catalog.json',
      stageCatalog: 'assets/game-studio-review/artifact-catalog.json',
    },
    stages,
    points,
    workflows: recordWorkflows,
    aliases: ALIASES.map(alias => ({ id: alias.id, workflow: alias.workflow })),
    ownership: {
      verification: VERDICTS.map(verdict => ({ id: verdict.id, label: verdict.label, owner: verdict.owner })),
      delegation: { surface: DELEGATION_SURFACE, pipelines: [...TEAM_PIPELINES] },
      separation: { authorSkills: [...AUTHOR_SKILLS], reviewers: [...REVIEWERS] },
    },
  }
}

/** The studio entry whose selection table is generated from the record. */
const ENTRY_FILE = 'assets/game-studio/SKILL.md'
/** Markers delimiting the generated selection-table region of the studio entry. */
const ENTRY_BEGIN = '<!-- BEGIN ROUTING TABLE -->'
const ENTRY_END = '<!-- END ROUTING TABLE -->'

/** Render one packaged reference as a path the studio entry can read. */
function entryReference(reference) {
  const [path, heading] = reference.split('#')
  const relative = posix.relative(posix.dirname(ENTRY_FILE), path)
  return heading === undefined ? relative : relative + '#' + heading
}

/** Render one table row, keeping empty cells explicit. */
function tableRow(cells) {
  return '| ' + cells.map(cell => cell === '' ? '—' : cell).join(' | ') + ' |'
}

/** Render the workflow rows of one stage step, including any published alias. */
function stepRows(record, stage, step) {
  if (step.workflow === null) {
    return [tableRow([step.name, step.satisfiedBy, ''])]
  }
  const route = record.workflows.find(entry => entry.id === step.workflow)
  if (route === undefined) throw new Error('Stage step ' + stage.id + '/' + step.id + ' names an unknown workflow')
  const rows = [tableRow([step.name, '`' + route.id + '`', '`' + entryReference(route.reference) + '`'])]
  for (const alias of record.workflows.filter(entry => entry.aliasOf !== undefined &&
      entry.stage === stage.id && entry.step === step.id)) {
    rows.push(tableRow([step.name + ' (alias)', '`' + alias.id + '` (alias of `' + alias.aliasOf + '`)',
      '`' + entryReference(alias.reference) + '`']))
  }
  return rows
}

/** Render the workflow rows of one cross-cutting or post-release point. */
function pointRows(record, point) {
  const rows = []
  if (point.body !== undefined) rows.push(tableRow([point.label, '', '`' + entryReference(point.body) + '`']))
  for (const id of point.workflows) {
    const route = record.workflows.find(entry => entry.id === id)
    if (route === undefined) throw new Error('Routing point ' + point.id + ' names an unknown workflow')
    rows.push(tableRow([point.label, '`' + route.id + '`', '`' + entryReference(route.reference) + '`']))
    for (const alias of record.workflows.filter(entry => entry.aliasOf !== undefined &&
        entry.point === point.id && entry.aliasOf === id)) {
      rows.push(tableRow([point.label, '`' + alias.id + '` (alias of `' + alias.aliasOf + '`)',
        '`' + entryReference(alias.reference) + '`']))
    }
  }
  return rows
}

/**
 * Render the studio entry's generated flow region from the routing record.
 * @param {object} record - The routing record.
 * @returns {string} The replacement region, markers included.
 */
function renderEntryRegion(record) {
  const lines = [ENTRY_BEGIN]
  lines.push('Stages run in this order: ' + record.stages.map(stage => '**' + stage.label + '**').join(' → ') + '.')
  for (const [index, stage] of record.stages.entries()) {
    lines.push('', '### ' + (index + 1) + '. ' + stage.label, '', '| Step | Workflow | Reference |', '| --- | --- | --- |')
    for (const step of stage.steps) lines.push(...stepRows(record, stage, step))
  }
  const crossCutting = record.points.filter(point => point.kind === 'cross-cutting')
  const postRelease = record.points.filter(point => point.kind === 'post-release')
  lines.push('', '### Cross-cutting points', '', '| Point | Workflow | Reference |', '| --- | --- | --- |')
  for (const point of crossCutting) lines.push(...pointRows(record, point))
  lines.push('', '### Post-release points', '', '| Point | Workflow | Reference |', '| --- | --- | --- |')
  for (const point of postRelease) lines.push(...pointRows(record, point))
  const ownership = record.ownership
  lines.push('', 'Verification runs as one chain with one owner per verdict: ' +
    ownership.verification.map(verdict => verdict.label + ' (`' + verdict.owner + '`)').join(' → ') + '.')
  lines.push('', 'Authoring and review are separate: ' +
    ownership.separation.authorSkills.map(skill => '`' + skill + '`').join(' and ') + ' author; ' +
    ownership.separation.reviewers.map(reviewer => '`' + reviewer + '`').join(', ') + ' review.')
  lines.push('', 'Delegation has one surface: read `' + entryReference(ownership.delegation.surface) +
    '`; every named team pipeline is read through it.')
  lines.push(ENTRY_END)
  return lines.join('\n')
}

/** Replace the entry's generated region, naming a missing or unordered marker. */
function rewriteEntry(entry, region) {
  const begin = entry.indexOf(ENTRY_BEGIN)
  const end = entry.indexOf(ENTRY_END)
  if (begin === -1 || end === -1 || end < begin) {
    throw new Error('The studio entry has no ordered routing-table markers')
  }
  return entry.slice(0, begin) + region + entry.slice(end + ENTRY_END.length)
}

/** Resolve one CLI option, naming a missing value. */
function option(name, fallback) {
  const index = process.argv.indexOf('--' + name)
  if (index === -1) return fallback
  const value = process.argv[index + 1]
  if (!value || value.startsWith('--')) throw new Error('--' + name + ' needs a path')
  return value
}

const catalogPath = option('catalog', fileURLToPath(new URL('assets/upstream-tree.catalog.json', base)))
const stageCatalogPath = option('stages', fileURLToPath(new URL('assets/game-studio-review/artifact-catalog.json', base)))
const sourcePath = option('source', undefined)
const sourceText = sourcePath === undefined
  ? execFileSync('tar', ['-xOf', archive, '.claude/docs/workflow-catalog.yaml'], { encoding: 'utf8' })
  : readFileSync(sourcePath, 'utf8')
const outputPath = option('output', fileURLToPath(new URL('assets/workflow-routing.json', base)))

let sourceCatalog
try {
  sourceCatalog = parse(sourceText, { maxAliasCount: 0 })
} catch (error) {
  throw new Error('Could not read the pinned stage catalog: ' + error.message)
}

const record = buildRouting({
  workflows: readJson(catalogPath),
  stageCatalog: readJson(stageCatalogPath),
  sourceCatalog,
})
const body = JSON.stringify(record, null, 2) + '\n'
const entryPath = packagePath(ENTRY_FILE, 'Studio entry')
const entry = rewriteEntry(readFileSync(entryPath, 'utf8'), renderEntryRegion(record))
if (process.argv.includes('--check')) {
  if (readFileSync(outputPath, 'utf8') !== body) throw new Error('The generated workflow routing record is out of date.')
  if (readFileSync(entryPath, 'utf8') !== entry) throw new Error('The studio entry selection table is out of date.')
} else {
  writeFileSync(outputPath, body)
  writeFileSync(entryPath, entry)
}
console.log(record.workflows.length + ' workflow routes across ' + record.stages.length + ' stages, ' + record.points.length + ' points and ' + record.aliases.length + ' aliases.')
