/** Read and validate the packaged routing record that joins every studio workflow to its route. */
import { readFile } from 'node:fs/promises'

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
  /** Canonical workflow this published alias resolves to. */
  readonly aliasOf?: string
  /** Package-relative reference to the procedure body and heading. */
  readonly reference: string
}

/** A published command that resolves to a canonical workflow. */
export interface RoutingAlias {
  /** Published alias id. */
  readonly id: string
  /** Canonical workflow id. */
  readonly workflow: string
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
  /** Published aliases and their canonical workflows. */
  readonly aliases: readonly RoutingAlias[]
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

/**
 * Validate a routing record against the workflow and stage catalogs and the packaged file tree.
 * @param record - Routing record to validate.
 * @param catalog - Workflow and stage catalogs the record must describe.
 * @param assets - URL of the package's assets directory.
 * @returns One description per failure; an empty list means the record is valid.
 */
export async function validateWorkflowRouting(record: WorkflowRouting, catalog: RoutingCatalog,
  assets: URL): Promise<string[]> {
  const issues: string[] = []
  const root = new URL('../', assets)
  const ownerById = new Map(catalog.workflows.map(workflow => [workflow.id, workflow.dshSkill]))
  const routes = new Map<string, WorkflowRoute>()
  const aliases = new Map(record.aliases.map(alias => [alias.id, alias.workflow]))
  for (const route of record.workflows) {
    if (routes.has(route.id)) {
      issues.push('workflow ' + route.id + ' is listed more than once')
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
  return issues
}
