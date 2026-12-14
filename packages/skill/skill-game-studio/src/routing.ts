/** Read and validate the packaged routing record that joins every studio workflow to its route. */
import { readdir, readFile } from 'node:fs/promises'
import { posix } from 'node:path'

/** Kind of route a workflow takes in the studio flow. */
export type WorkflowRouteKind = 'stage-step' | 'cross-cutting' | 'post-release'

/** One stage-catalog step and the owner workflow, when the step has one. */
export interface RoutingStageStep {
  /** Catalog step id. */
  readonly id: string
  /** Catalog step name. */
  readonly name: string
  /** Owner workflow id, or null when no workflow owns the step. */
  readonly workflow: string | null
  /** Why a step has no owner workflow: its artifact, or the delegation surface. */
  readonly satisfiedBy?: 'artifact' | 'delegation'
}

/** One of the seven stages and its steps, in catalog order. */
export interface RoutingStage {
  /** Catalog phase id. */
  readonly id: string
  /** Catalog phase label. */
  readonly label: string
  /** Catalog phase that follows, when the stage ladder defines one. */
  readonly next?: string
  /** Step order and ownership for the stage. */
  readonly steps: readonly RoutingStageStep[]
}

/** A named cross-cutting or post-release point where workflows are read. */
export interface RoutingPoint {
  /** Stable point id. */
  readonly id: string
  /** Whether the point serves the running flow or the shipped game. */
  readonly kind: WorkflowRouteKind
  /** Human-readable purpose. */
  readonly label: string
  /** Package-relative body for a point that has no workflow of its own. */
  readonly body?: string
  /** Canonical workflows read at this point. */
  readonly workflows: readonly string[]
}

/** One workflow's owner, route and packaged reference. */
export interface WorkflowRoute {
  /** Workflow id, which is also its heading in the owner body. */
  readonly id: string
  /** Skill that owns the workflow body. */
  readonly owner: string
  /** Route kind this workflow takes. */
  readonly kind: WorkflowRouteKind
  /** Stage id for a stage-step route. */
  readonly stage?: string
  /** Catalog step id for a stage-step route. */
  readonly step?: string
  /** Point id for a cross-cutting or post-release route. */
  readonly point?: string
  /** Canonical workflow this alias resolves to. */
  readonly aliasOf?: string
  /** Package-relative reference to the procedure body and heading. */
  readonly reference: string
}

/** An upstream workflow alias that resolves to a canonical workflow. */
export interface RoutingAlias {
  /** Upstream alias workflow id. */
  readonly id: string
  /** Canonical workflow id. */
  readonly workflow: string
}

/** One verification verdict and the single workflow that owns it. */
export interface RoutingVerdict {
  /** Stable verdict id, also its marker in the owner body. */
  readonly id: string
  /** Human-readable verdict name. */
  readonly label: string
  /** Workflow id that owns the verdict. */
  readonly owner: string
}

/** The single delegation surface and the team pipelines read through it. */
export interface RoutingDelegation {
  /** Package-relative team body that owns the delegation surface. */
  readonly surface: string
  /** Team pipeline workflows whose procedures the surface names. */
  readonly pipelines: readonly string[]
}

/** Authoring skills and the workflows that review their output. */
export interface RoutingSeparation {
  /** Skills that author design and content. */
  readonly authorSkills: readonly string[]
  /** Workflows that review authoring and never author it. */
  readonly reviewers: readonly string[]
}

/** Flow ownership: the verification chain, the delegation surface and the authoring split. */
export interface RoutingOwnership {
  /** Verdicts in chain order, each owned by one workflow. */
  readonly verification: readonly RoutingVerdict[]
  /** The one delegation surface. */
  readonly delegation: RoutingDelegation
  /** Authoring and reviewing roles. */
  readonly separation: RoutingSeparation
}

/** The packaged routing record. */
export interface WorkflowRouting {
  /** Upstream commit the workflow and stage catalogs were generated from. */
  readonly revision: string
  /** Package-relative catalogs the record was generated from. */
  readonly sources: {
    /** Workflow catalog. */
    readonly workflows: string
    /** Projected stage catalog. */
    readonly stageCatalog: string
  }
  /** Seven stages with their steps and owners. */
  readonly stages: readonly RoutingStage[]
  /** Cross-cutting and post-release points. */
  readonly points: readonly RoutingPoint[]
  /** Exactly one route per workflow. */
  readonly workflows: readonly WorkflowRoute[]
  /** Upstream workflow aliases and their canonical workflows. */
  readonly aliases: readonly RoutingAlias[]
  /** Flow ownership recorded over the routes. */
  readonly ownership: RoutingOwnership
}

/** The catalog fields the routing record is validated against. */
export interface RoutingCatalog {
  /** Workflow rows with their owner skills. */
  readonly workflows: readonly { readonly id: string; readonly dshSkill: string }[]
  /** Stage-catalog phases with their steps. */
  readonly phases: Readonly<Record<string, {
    readonly label: string
    readonly steps: readonly { readonly id: string; readonly name: string; readonly artifact?: unknown }[]
  }>>
}

/**
 * Read the packaged routing record.
 * @param assets - URL of the package's assets directory.
 * @param signal - Cancels the read.
 * @returns The routing record.
 */
export async function readWorkflowRouting(assets: URL, signal?: AbortSignal): Promise<WorkflowRouting> {
  const text = await readFile(new URL('workflow-routing.json', assets), { encoding: 'utf8', signal })
  return JSON.parse(text) as WorkflowRouting
}

/**
 * Check one reference stays inside the package and names an existing heading.
 * @param reference - Package-relative path with an optional `#heading` suffix.
 * @param root - Package root URL the reference is relative to.
 * @param heading - Heading the reference must name, or undefined for a body without one.
 * @returns Failure descriptions in the record's vocabulary.
 */
async function referenceIssues(reference: string, root: URL, heading?: string): Promise<string[]> {
  if (typeof reference !== 'string' || !reference.startsWith('assets/') || reference.includes('\\') ||
      reference.includes('\0')) {
    return ['reference ' + JSON.stringify(reference) + ' points outside the package']
  }
  const [path, section] = reference.split('#')
  if (!path || (heading !== undefined && !section)) return ['reference ' + reference + ' is incomplete']
  let url: URL
  try {
    url = new URL(path, root)
  } catch {
    return ['reference ' + reference + ' points outside the package']
  }
  if (!url.href.startsWith(root.href)) return ['reference ' + reference + ' points outside the package']
  let body: string
  try {
    body = await readFile(url, 'utf8')
  } catch {
    return ['reference ' + reference + ' does not resolve']
  }
  if (heading !== undefined && !new RegExp('^## ' + heading.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&') + '$', 'mu').test(body)) {
    return ['reference ' + reference + ' has no heading for ' + heading]
  }
  return []
}

/** Return the text under one second-level heading, up to the next one. */
function bodySection(body: string, heading: string): string | undefined {
  const match = new RegExp('^## ' + heading.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&') + '$', 'mu').exec(body)
  if (match === null) return undefined
  const rest = body.slice(match.index + match[0].length)
  const next = /^## /mu.exec(rest)
  return next === null ? rest : rest.slice(0, next.index)
}

/** The second-level heading that contains one offset, when the body has one. */
function sectionAt(body: string, index: number): string | undefined {
  let heading: string | undefined
  for (const match of body.slice(0, index).matchAll(/^## (.+)$/gmu)) heading = match[1]
  return heading
}

/** Read one package-relative body, preferring an override when one is supplied. */
async function readBody(root: URL, path: string, bodies: ReadonlyMap<string, string>): Promise<string | undefined> {
  const override = bodies.get(path)
  if (override !== undefined) return override
  try {
    return await readFile(new URL(path, root), 'utf8')
  } catch {
    return undefined
  }
}

/** List the package-relative path of every bundled skill body. */
async function skillBodyPaths(root: URL): Promise<string[]> {
  const paths: string[] = []
  const assets = new URL('assets/', root)
  for (const entry of await readdir(assets, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    if (entry.name.startsWith('game-studio')) paths.push('assets/' + entry.name + '/SKILL.md')
    else if (entry.name === 'threejs-craft' || entry.name === 'implementation-kit') {
      const skills = 'assets/' + entry.name + '/skills/'
      for (const skill of await readdir(new URL(skills, root), { withFileTypes: true })) {
        if (skill.isDirectory()) paths.push(skills + skill.name + '/SKILL.md')
      }
    }
  }
  return paths
}

/**
 * Validate a routing record against the workflow and stage catalogs and the packaged file tree.
 * @param record - Routing record to validate.
 * @param catalog - Workflow and stage catalogs the record must describe.
 * @param assets - URL of the package's assets directory.
 * @param bodies - Packaged bodies by package-relative path, overriding a file when present.
 * @returns One description per failure; an empty list means the record is valid.
 */
export async function validateWorkflowRouting(record: WorkflowRouting, catalog: RoutingCatalog,
  assets: URL, bodies: ReadonlyMap<string, string> = new Map()): Promise<string[]> {
  const issues: string[] = []
  const root = new URL('../', assets)
  const ownerById = new Map(catalog.workflows.map(workflow => [workflow.id, workflow.dshSkill]))
  const routes = new Map<string, WorkflowRoute>()
  const aliases = new Map(record.aliases.map(alias => [alias.id, alias.workflow]))
  for (const route of record.workflows) {
    const existing = routes.get(route.id)
    if (existing !== undefined) {
      if (existing.owner !== route.owner) {
        issues.push('workflow ' + route.id + ' has two owners (' + existing.owner + ', ' + route.owner + ')')
      } else {
        issues.push('workflow ' + route.id + ' is listed more than once')
      }
      continue
    }
    routes.set(route.id, route)
    const owner = ownerById.get(route.id)
    if (owner === undefined) issues.push('workflow ' + route.id + ' is not in the workflow catalog')
    else if (route.owner !== owner) issues.push('workflow ' + route.id + ' names unknown owner ' + route.owner)
    if (route.aliasOf !== undefined) {
      if (!aliases.has(route.id)) issues.push('workflow ' + route.id + ' resolves to an alias that is not listed')
      if (!routes.has(route.aliasOf) && !ownerById.has(route.aliasOf)) {
        issues.push('alias ' + route.id + ' resolves to an unknown workflow ' + route.aliasOf)
      }
    }
    issues.push(...await referenceIssues(route.reference, root, route.aliasOf ?? route.id))
  }
  for (const workflow of catalog.workflows) {
    if (!routes.has(workflow.id)) issues.push('workflow ' + workflow.id + ' is missing from the routing record')
  }
  const stepMembers = new Map<string, string>()
  for (const route of record.workflows) {
    if (route.kind !== 'stage-step' || route.aliasOf !== undefined ||
        route.stage === undefined || route.step === undefined) continue
    const key = route.stage + '/' + route.step
    const existing = stepMembers.get(key)
    if (existing !== undefined && existing !== route.id) {
      issues.push('stage step ' + key + ' has more than one workflow (' + existing + ', ' + route.id + ')')
    }
    stepMembers.set(key, route.id)
  }

  const catalogStages = Object.entries(catalog.phases)
  if (JSON.stringify(record.stages.map(stage => stage.id)) !== JSON.stringify(catalogStages.map(([id]) => id))) {
    issues.push('stages do not match the stage catalog order')
  }
  for (const stage of record.stages) {
    const phase = catalog.phases[stage.id]
    if (!phase) {
      issues.push('stage ' + stage.id + ' is not in the stage catalog')
      continue
    }
    if (stage.label !== phase.label) issues.push('stage ' + stage.id + ' does not match the stage catalog label')
    if (stage.steps.length !== phase.steps.length) {
      issues.push('stage ' + stage.id + ' does not match the stage catalog steps')
      continue
    }
    for (const [index, step] of stage.steps.entries()) {
      const expected = phase.steps[index]
      if (!expected || step.id !== expected.id || step.name !== expected.name) {
        issues.push('stage step ' + stage.id + '/' + step.id + ' does not match the stage catalog')
        continue
      }
      if (step.workflow === null) {
        if (step.satisfiedBy === undefined) issues.push('stage step ' + stage.id + '/' + step.id + ' has no owner or reason')
        if (step.satisfiedBy === 'artifact' && expected.artifact === undefined) {
          issues.push('stage step ' + stage.id + '/' + step.id + ' claims an artifact the catalog does not require')
        }
        continue
      }
      const route = routes.get(step.workflow)
      if (!route) issues.push('stage step ' + stage.id + '/' + step.id + ' names an unknown workflow ' + step.workflow)
      else if (route.kind !== 'stage-step') issues.push('workflow ' + step.workflow + ' is not routed as a stage step')
      else if (expected.artifact !== undefined && (route.stage !== stage.id || route.step !== step.id)) {
        issues.push('stage step ' + stage.id + '/' + step.id + ' is satisfied by its artifact, not by ' + step.workflow)
      }
    }
    const artifactOnly = new Set(stage.steps.filter(step => step.satisfiedBy === 'artifact').map(step => step.id))
    for (const route of record.workflows) {
      if (route.stage === stage.id && route.step !== undefined && artifactOnly.has(route.step)) {
        issues.push('stage step ' + stage.id + '/' + route.step + ' is satisfied by its artifact, not a workflow')
      }
    }
  }

  const pointIds = new Set<string>()
  const pointMembers = new Map<string, string>()
  for (const point of record.points) {
    if (pointIds.has(point.id)) issues.push('point ' + point.id + ' is listed more than once')
    pointIds.add(point.id)
    if (point.kind !== 'cross-cutting' && point.kind !== 'post-release') {
      issues.push('point ' + point.id + ' has an unknown kind ' + point.kind)
    }
    if (point.body !== undefined) issues.push(...await referenceIssues(point.body, root))
    for (const workflow of point.workflows) {
      if (pointMembers.has(workflow)) issues.push('workflow ' + workflow + ' is routed twice')
      pointMembers.set(workflow, point.id)
      const route = routes.get(workflow)
      if (!route) issues.push('point ' + point.id + ' names an unknown workflow ' + workflow)
      else if (route.point !== point.id) issues.push('workflow ' + workflow + ' is not routed through ' + point.id)
    }
  }
  for (const route of record.workflows) {
    if (route.kind === 'stage-step') {
      if (route.stage === undefined || route.step === undefined) issues.push('workflow ' + route.id + ' has no stage step')
    } else if (route.point === undefined || !pointIds.has(route.point)) {
      issues.push('workflow ' + route.id + ' has no routing point')
    }
  }

  for (const [id, workflow] of aliases) {
    if (!ownerById.has(id)) issues.push('alias ' + id + ' is not in the workflow catalog')
    if (!routes.has(workflow)) issues.push('alias ' + id + ' resolves to an unknown workflow')
    if (id === workflow || aliases.has(workflow)) issues.push('alias ' + id + ' does not resolve to a canonical workflow')
    const alias = routes.get(id)
    const target = routes.get(workflow)
    if (!alias || !target) continue
    if (alias.aliasOf !== workflow) issues.push('alias ' + id + ' does not record its canonical workflow')
    if (alias.reference !== target.reference) issues.push('alias ' + id + ' does not reference its canonical workflow')
    if (alias.kind !== target.kind || alias.point !== target.point || alias.stage !== target.stage || alias.step !== target.step) {
      issues.push('alias ' + id + ' does not share its canonical route')
    }
  }
  for (const route of record.workflows) {
    if (route.aliasOf !== undefined && !aliases.has(route.id)) issues.push('workflow ' + route.id + ' is an unlisted alias')
  }

  const verdictOwner = new Map<string, string>()
  const ownedVerdicts = new Map<string, string>()
  for (const verdict of record.ownership.verification) {
    if (verdictOwner.has(verdict.id)) issues.push('verdict ' + verdict.id + ' is listed more than once')
    verdictOwner.set(verdict.id, verdict.owner)
    const previous = ownedVerdicts.get(verdict.owner)
    if (previous !== undefined) {
      issues.push('workflow ' + verdict.owner + ' owns verdicts ' + previous + ' and ' + verdict.id)
    }
    ownedVerdicts.set(verdict.owner, verdict.id)
    const route = routes.get(verdict.owner)
    if (route === undefined) {
      issues.push('verdict ' + verdict.id + ' names an unknown workflow ' + verdict.owner)
      continue
    }
    const [path, heading] = route.reference.split('#')
    const body = path === undefined ? undefined : await readBody(root, path, bodies)
    const section = body === undefined || heading === undefined ? undefined : bodySection(body, heading)
    if (section === undefined) {
      issues.push('verdict ' + verdict.id + ' owner body ' + route.reference + ' does not resolve')
    } else if (!section.includes('<!-- verdict: ' + verdict.id + ' -->')) {
      issues.push('verdict ' + verdict.id + ' is not claimed by ' + verdict.owner)
    }
  }

  for (const path of await skillBodyPaths(root)) {
    const body = await readBody(root, path, bodies)
    if (body === undefined) {
      issues.push('body ' + path + ' does not resolve')
      continue
    }
    const skill = path.startsWith('assets/') ? path.split('/').at(-2) : undefined
    for (const match of body.matchAll(/<!-- verdict: ([a-z][a-z0-9-]*) -->/gu)) {
      const id = match[1]
      if (id === undefined) continue
      const owner = verdictOwner.get(id)
      const route = owner === undefined ? undefined : routes.get(owner)
      if (route === undefined) {
        issues.push('body ' + path + ' claims unknown verdict ' + id)
      } else if (route.owner !== skill) {
        issues.push('body ' + path + ' claims verdict ' + id + ' owned by ' + route.owner)
      } else if (sectionAt(body, match.index) !== route.id) {
        issues.push('body ' + path + ' claims verdict ' + id + ' outside ## ' + route.id)
      }
    }
  }

  const { delegation, separation } = record.ownership
  const surface = await readBody(root, delegation.surface, bodies)
  if (surface === undefined) issues.push('delegation surface ' + delegation.surface + ' does not resolve')
  const pipelines = new Set<string>()
  for (const pipeline of delegation.pipelines) {
    if (pipelines.has(pipeline)) issues.push('delegation pipeline ' + pipeline + ' is listed more than once')
    pipelines.add(pipeline)
    const route = routes.get(pipeline)
    if (route === undefined) {
      issues.push('delegation pipeline ' + pipeline + ' has no route')
      continue
    }
    if (surface === undefined) continue
    const [path, heading] = route.reference.split('#')
    const relative = path === undefined ? undefined : posix.relative(posix.dirname(delegation.surface), path)
    if (relative === undefined) continue
    const cited = heading === undefined ? relative : relative + '#' + heading
    if (!surface.includes('`' + cited + '`')) issues.push('delegation surface does not read pipeline ' + pipeline)
  }

  const authorSkills = new Set(separation.authorSkills)
  for (const skill of authorSkills) {
    if (!record.workflows.some(route => route.owner === skill)) {
      issues.push('authoring skill ' + skill + ' owns no routed workflow')
    }
  }
  const reviewers = new Set<string>()
  for (const reviewer of separation.reviewers) {
    if (reviewers.has(reviewer)) issues.push('reviewer ' + reviewer + ' is listed more than once')
    reviewers.add(reviewer)
    const route = routes.get(reviewer)
    if (route === undefined) {
      issues.push('reviewer ' + reviewer + ' has no route')
    } else if (authorSkills.has(route.owner)) {
      issues.push('reviewer ' + reviewer + ' is owned by authoring skill ' + route.owner)
    }
  }
  return issues
}
