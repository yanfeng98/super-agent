/**
 * Local validation of a workflow definition before a run starts. Every refusal
 * is a typed tool-argument violation, so a definition never reaches the
 * scheduler with duplicate ids, unknown categories, dangling edges, or cycles.
 *
 * @module @deepseek-ai/dsh-workflow/definition
 */

import { ToolArgsError } from '@deepseek-ai/dsh-tools'
import { DELEGATION_CATEGORY_IDS, type DelegationCategoryId } from '@deepseek-ai/dsh-tool-subagent/category'
import type { WorkflowDecision, WorkflowDefinition, WorkflowNodeDefinition, WorkflowNodeState } from './types.ts'

const CATEGORY_SET: ReadonlySet<string> = new Set<string>(DELEGATION_CATEGORY_IDS)

/** Whether a model-supplied value is a plain object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Collect a non-empty string field, or report its violation. */
function readString(
  value: unknown, label: string, violations: string[],
): string | undefined {
  if (typeof value !== 'string' || value.trim() === '') {
    violations.push(`\`${label}\` must be a non-empty string`)
    return undefined
  }
  return value
}

/** Validate the person-only decisions in a definition. */
function readDecisions(value: unknown, violations: string[]): readonly WorkflowDecision[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value)) {
    violations.push('`definition.decisions` must be an array')
    return undefined
  }
  const decisions: WorkflowDecision[] = []
  const seen = new Set<string>()
  value.forEach((entry, index) => {
    const prefix = `definition.decisions[${index}]`
    if (!isRecord(entry)) {
      violations.push(`\`${prefix}\` must be an object`)
      return
    }
    const id = readString(entry.id, `${prefix}.id`, violations)
    const question = readString(entry.question, `${prefix}.question`, violations)
    if (id !== undefined) {
      if (seen.has(id)) violations.push(`\`definition.decisions\` has duplicate id "${id}"`)
      seen.add(id)
    }
    if (id === undefined || question === undefined) return
    const header = entry.header === undefined ? undefined : readString(entry.header, `${prefix}.header`, violations)
    let options: { label: string; description?: string }[] | undefined
    if (entry.options !== undefined) {
      if (!Array.isArray(entry.options)) {
        violations.push(`\`${prefix}.options\` must be an array`)
      } else {
        options = entry.options.map((option, optionIndex) => {
          const optionPrefix = `${prefix}.options[${optionIndex}]`
          if (!isRecord(option)) {
            violations.push(`\`${optionPrefix}\` must be an object`)
            return { label: '' }
          }
          const label = readString(option.label, `${optionPrefix}.label`, violations) ?? ''
          const description = option.description === undefined
            ? undefined
            : readString(option.description, `${optionPrefix}.description`, violations)
          return description === undefined ? { label } : { label, description }
        })
      }
    }
    decisions.push({
      id,
      question,
      ...header === undefined ? {} : { header },
      ...options === undefined ? {} : { options },
    })
  })
  return decisions
}

/** Validate one node and collect all of its violations. */
function readNode(value: unknown, index: number, violations: string[]): WorkflowNodeDefinition | undefined {
  const prefix = `definition.nodes[${index}]`
  if (!isRecord(value)) {
    violations.push(`\`${prefix}\` must be an object`)
    return undefined
  }
  const id = readString(value.id, `${prefix}.id`, violations)
  const prompt = readString(value.prompt, `${prefix}.prompt`, violations)
  let category: DelegationCategoryId | undefined
  if (value.category !== undefined) {
    if (typeof value.category !== 'string' || !CATEGORY_SET.has(value.category)) {
      violations.push(`\`${prefix}.category\` must be one of: ${DELEGATION_CATEGORY_IDS.join(', ')}`)
    } else {
      category = value.category as DelegationCategoryId
    }
  }
  let writesFiles: boolean | undefined
  if (value.writesFiles !== undefined) {
    if (typeof value.writesFiles !== 'boolean') {
      violations.push(`\`${prefix}.writesFiles\` must be a boolean`)
    } else {
      writesFiles = value.writesFiles
    }
  }
  let dependsOn: string[] = []
  if (value.dependsOn !== undefined) {
    if (!Array.isArray(value.dependsOn)) {
      violations.push(`\`${prefix}.dependsOn\` must be an array of node ids`)
      dependsOn = []
    } else {
      dependsOn = value.dependsOn.map((dependency, dependencyIndex) => {
        const dependencyPrefix = `${prefix}.dependsOn[${dependencyIndex}]`
        return readString(dependency, dependencyPrefix, violations) ?? ''
      })
    }
  }
  const label = value.label === undefined
    ? undefined
    : readString(value.label, `${prefix}.label`, violations)
  let loadSkills: string[] | undefined
  if (value.load_skills !== undefined) {
    if (!Array.isArray(value.load_skills)) {
      violations.push(`\`${prefix}.load_skills\` must be an array of non-empty skill names`)
    } else {
      const skills: string[] = []
      value.load_skills.forEach((skill: unknown, index: number) => {
        if (typeof skill !== 'string' || skill.trim() === '') {
          violations.push(`\`${prefix}.load_skills[${index}]\` must be a non-empty string`)
        } else {
          skills.push(skill)
        }
      })
      loadSkills = skills
    }
  }
  if (id === undefined || prompt === undefined) return undefined
  return {
    id,
    prompt,
    ...category === undefined ? {} : { category },
    ...writesFiles === true ? { writesFiles: true } : {},
    ...dependsOn.length === 0 ? {} : { dependsOn },
    ...label === undefined ? {} : { label },
    ...loadSkills === undefined ? {} : { loadSkills },
  }
}

/** Append one violation for each dependency cycle reachable from the node graph. */
function findCycles(nodes: readonly WorkflowNodeDefinition[], violations: string[]): void {
  const byId = new Map<string, WorkflowNodeDefinition>(nodes.map(node => [node.id, node]))
  const state = new Map<string, 0 | 1 | 2>()
  const stack: string[] = []
  const reported = new Set<string>()

  const visit = (id: string): void => {
    const current = state.get(id) ?? 0
    if (current === 2) return
    if (current === 1) {
      const start = stack.indexOf(id)
      const cycle = start === -1 ? [id] : stack.slice(start)
      const signature = [...cycle].sort().join('|')
      if (!reported.has(signature)) {
        reported.add(signature)
        violations.push(`\`definition.nodes\` has a dependency cycle: ${[...cycle, id].join(' -> ')}`)
      }
      return
    }
    state.set(id, 1)
    stack.push(id)
    for (const dependency of byId.get(id)?.dependsOn ?? []) {
      if (byId.has(dependency)) visit(dependency)
    }
    stack.pop()
    state.set(id, 2)
  }

  for (const node of nodes) visit(node.id)
}

/**
 * Validate an untrusted model-supplied workflow definition.
 * @param input - the `definition` argument from `define` or `start`.
 * @returns the normalized definition, with optional fields omitted when absent.
 * @throws {ToolArgsError} when any structural or graph rule is violated.
 */
export function validateDefinition(input: unknown): WorkflowDefinition {
  const violations: string[] = []
  if (!isRecord(input)) throw new ToolArgsError(['`definition` must be an object'])
  const key = readString(input.key, 'definition.key', violations)
  const name = readString(input.name, 'definition.name', violations)
  if (!Array.isArray(input.nodes) || input.nodes.length === 0) {
    violations.push('`definition.nodes` must be a non-empty array')
    throw new ToolArgsError(violations)
  }
  const nodes = input.nodes.map((node, index) => readNode(node, index, violations))
    .filter((node): node is WorkflowNodeDefinition => node !== undefined)
  const ids = new Set<string>()
  for (const node of nodes) {
    if (ids.has(node.id)) violations.push(`\`definition.nodes\` has duplicate node id "${node.id}"`)
    ids.add(node.id)
  }
  for (const node of nodes) {
    for (const dependency of node.dependsOn ?? []) {
      if (!ids.has(dependency)) {
        violations.push(`node "${node.id}" depends on unknown node "${dependency}"`)
      }
    }
  }
  findCycles(nodes, violations)
  const decisions = readDecisions(input.decisions, violations)
  if (key === undefined || name === undefined || violations.length > 0) throw new ToolArgsError(violations)
  return {
    key,
    name,
    nodes,
    ...decisions === undefined ? {} : { decisions },
  }
}

/**
 * Build the initial state of every node in definition order.
 * @param definition - a validated definition.
 * @returns pending node states with definition metadata copied in.
 */
export function initialNodeStates(definition: WorkflowDefinition): readonly WorkflowNodeState[] {
  return definition.nodes.map(node => ({
    id: node.id,
    status: 'pending',
    dependsOn: node.dependsOn === undefined ? [] : [...node.dependsOn],
    ...node.label === undefined ? {} : { label: node.label },
    ...node.category === undefined ? {} : { category: node.category },
  }))
}

/**
 * Stable fingerprint of one node's scheduling-relevant definition fields.
 * Skill names are excluded so a skill-only edit does not count as a node change.
 * @param node - a validated node definition.
 * @returns a deterministic string over the fields that change scheduling.
 */
export function nodeFingerprint(node: WorkflowNodeDefinition): string {
  return JSON.stringify([
    node.id,
    node.prompt,
    node.category ?? null,
    node.writesFiles ?? false,
    [...node.dependsOn ?? []].sort(),
    node.label ?? null,
  ])
}

/**
 * Stable fingerprint of a definition for change detection in later recovery actions.
 * @param definition - a validated definition.
 * @returns a deterministic string over all scheduling-relevant fields.
 */
export function definitionFingerprint(definition: WorkflowDefinition): string {
  const nodes = definition.nodes.map(nodeFingerprint)
  const decisions = definition.decisions === undefined ? null : definition.decisions.map(decision => [
    decision.id,
    decision.question,
    decision.header ?? null,
    decision.options === undefined ? null : decision.options.map(option => [option.label, option.description ?? null]),
  ])
  return JSON.stringify([definition.key, definition.name, nodes, decisions])
}
