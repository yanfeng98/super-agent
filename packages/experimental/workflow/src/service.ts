/**
 * Workflow runtime: validates definitions, starts idempotent runs, delegates
 * ready nodes through the in-process subagent seam, and records every state
 * change as a log-only session event folded by the projection.
 *
 * @module @deepseek-ai/dsh-workflow/service
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type { Session } from '@deepseek-ai/dsh-session'
import type { ProjectionHandle } from '@deepseek-ai/dsh-session-projection'
import type { CreatedWorktree } from '@deepseek-ai/dsh-experimental-worktree'
import { ToolContextUnavailableError } from '@deepseek-ai/dsh-tools'
import { composeDelegationPrompt, resolveDelegationCategory } from '@deepseek-ai/dsh-tool-subagent/category'
import type { AskUserQuestionAnswer } from '@deepseek-ai/dsh-user-questions'
import type {} from '@deepseek-ai/dsh-user-questions'
import { SubagentError } from '@deepseek-ai/dsh-subagent'
import { definitionFingerprint, initialNodeStates, validateDefinition } from './definition.ts'
import { WorkflowError } from './error.ts'
import { workflowProjectionDefinition } from './projection.ts'
import {
  EMPTY_WORKFLOW_STATE,
  WORKFLOW_EVENT_VERSION,
  type WorkflowDefinition,
  type WorkflowNodeState,
  type WorkflowProjectionState,
  type WorkflowRunState,
} from './types.ts'

/** Resolved runtime configuration. */
export interface WorkflowRuntimeConfig {
  /** `ctx.subagents` provider used for every node child; the in-process spawn provider by default. */
  readonly provider: string
  /** Maximum nodes running at once; excess nodes stay pending instead of failing. */
  readonly maxActiveNodes: number
}

/** One node verification item supplied by the main agent after a real check. */
export interface WorkflowVerificationItem {
  /** Node id whose deliverable was checked. */
  readonly id: string
  /** Short evidence of the real check performed. */
  readonly evidence: string
  /** The child's checked result; a bare claim is not accepted as proof. */
  readonly result?: string | undefined
}

/** Uniform structured result of every workflow tool action. */
export interface WorkflowActionResult {
  /** Action that produced this result. */
  readonly action: string
  /** Run id when the action concerns a run. */
  readonly runId?: string
  /** Definition key of the run. */
  readonly key?: string
  /** Human run name. */
  readonly name?: string
  /** Run lifecycle status. */
  readonly status?: string
  /** Whether `start` reused an existing run instead of forking one. */
  readonly reused?: boolean
  /** Stable definition fingerprint. */
  readonly fingerprint?: string
  /** Node count of a validated definition. */
  readonly nodeCount?: number
  /** Person-only decisions the run requires. */
  readonly decisions?: string[]
  /** Current node states in definition order. */
  readonly nodes?: {
    readonly id: string
    readonly status: string
    readonly childName?: string
    readonly verified?: boolean
    readonly result?: string
  }[]
  /** Whether a keyed `snapshot` found a run. */
  readonly found?: boolean
}

/** Resolve the calling agent's session or throw a typed tool-context failure. */
function sessionOf(agent: Agent | undefined): Session {
  if (agent === undefined) {
    throw new ToolContextUnavailableError('the workflow tool requires a calling agent')
  }
  return agent.session
}

/** Project one run into the bounded tool result. */
function runResult(action: string, run: WorkflowRunState, reused?: boolean): WorkflowActionResult {
  return {
    action,
    runId: run.runId,
    key: run.key,
    name: run.name,
    status: run.status,
    ...reused === undefined ? {} : { reused },
    nodes: run.nodes.map(node => ({
      id: node.id,
      status: node.status,
      ...node.childName === undefined ? {} : { childName: node.childName },
      ...node.verified === undefined ? {} : { verified: node.verified },
      ...node.result === undefined ? {} : { result: node.result },
    })),
  }
}

/**
 * Owns the private projection handle and the active run definitions. The
 * Cordis fiber releases the projection registration when this plugin unloads.
 */
export class WorkflowRuntime {
  private handle: ProjectionHandle<WorkflowProjectionState> | undefined
  private readonly definitions = new Map<string, WorkflowDefinition>()
  private counter = 0
  /** Node ids with a start in flight, so concurrent waves cannot delegate one node twice. */
  private readonly starting = new Set<string>()
  /** Base commit established by a run's first write node and reused for its later write nodes. */
  private readonly baseCommits = new Map<string, string>()
  /** Monotonic suffix keeping every write node's worktree branch unique. */
  private worktreeCounter = 0
  /** Serializes creation so the main agent returns to the source checkout before the next node. */
  private worktreeChain: Promise<void> = Promise.resolve()

  /**
   * @param ctx - host context carrying the injected services.
   * @param config - resolved provider and concurrency limit.
   */
  constructor(readonly ctx: Context, readonly config: WorkflowRuntimeConfig) {}

  /** Await projection registration before the tool or command is exposed. */
  async start(): Promise<void> {
    this.handle = await this.ctx.sessionProjections.register(workflowProjectionDefinition)
  }

  /**
   * Read projected state for one Session.
   * @param session - Session whose run state is read.
   * @returns folded run state, empty until the first run event.
   */
  stateOf(session: Session): WorkflowProjectionState {
    return this.handle?.stateOf(session) ?? EMPTY_WORKFLOW_STATE
  }

  /**
   * Validate a definition without starting anything.
   * @param args - untrusted model-supplied definition.
   * @returns the normalized definition's identity and fingerprint.
   */
  define(args: unknown): WorkflowActionResult {
    const definition = validateDefinition(args)
    return {
      action: 'define',
      key: definition.key,
      name: definition.name,
      fingerprint: definitionFingerprint(definition),
      nodeCount: definition.nodes.length,
      ...definition.decisions === undefined ? {} : {
        decisions: definition.decisions.map(decision => decision.id),
      },
    }
  }

  /**
   * Idempotently start a run, ask person-only decisions first, and delegate all
   * ready nodes through the configured subagent provider.
   * @param args - untrusted model-supplied `start` arguments.
   * @param agent - calling root agent; its Session owns the run.
   * @param signal - caller cancellation for child delegation.
   * @returns the started or reused run snapshot.
   */
  async startRun(args: unknown, agent: Agent | undefined, signal: AbortSignal): Promise<WorkflowActionResult> {
    const owner = agent
    if (owner === undefined) throw new ToolContextUnavailableError('the workflow tool requires a calling agent')
    const session = owner.session
    const input = typeof args === 'object' && args !== null ? args as Record<string, unknown> : {}
    const definition = validateDefinition(input.definition)
    return this.startValidated(definition, session, owner, signal)
  }

  /** Start from an already validated definition. */
  private async startValidated(
    definition: WorkflowDefinition,
    session: Session,
    agent: Agent,
    signal: AbortSignal,
  ): Promise<WorkflowActionResult> {
    const fingerprint = definitionFingerprint(definition)
    const state = this.stateOf(session)
    const existingId = state.byKey[definition.key]
    if (existingId !== undefined) {
      const existing = state.runs[existingId]
      if (existing !== undefined && existing.fingerprint === fingerprint) {
        return runResult('start', existing, true)
      }
    }
    await this.askDecisions(definition, agent, signal)
    const now = Date.now()
    const run: WorkflowRunState = {
      runId: `run-${now}-${++this.counter}`,
      key: definition.key,
      fingerprint,
      name: definition.name,
      status: 'running',
      nodes: initialNodeStates(definition),
      createdAt: now,
      updatedAt: now,
      ...definition.decisions === undefined ? {} : { decisions: definition.decisions },
    }
    this.definitions.set(run.runId, definition)
    session.append('workflow/run', { version: WORKFLOW_EVENT_VERSION, run })
    await this.schedule(run, session, agent, signal)
    return runResult('start', this.stateOf(session).runs[run.runId] ?? run, false)
  }

  /** Ask every person-only decision from the root Session before dependent work starts. */
  private async askDecisions(definition: WorkflowDefinition, agent: Agent, signal: AbortSignal): Promise<void> {
    const decisions = definition.decisions ?? []
    if (decisions.length === 0) return
    let answer: AskUserQuestionAnswer
    try {
      answer = await this.ctx.userQuestions.ask({
        questions: decisions.map(decision => ({
          id: decision.id,
          question: decision.question,
          ...decision.header === undefined ? {} : { header: decision.header },
          ...decision.options === undefined ? {} : {
            options: decision.options.map(option => ({
              label: option.label,
              ...option.description === undefined ? {} : { description: option.description },
            })),
          },
        })),
        agent,
        signal,
      })
    } catch (error) {
      throw new WorkflowError(
        'The run was not started because a required decision was not answered by the person.',
        'DECISION_UNANSWERED',
        { cause: error },
      )
    }
    for (const decision of decisions) {
      const supplied = answer.answers.find(item => item.id === decision.id)
      if (supplied === undefined || (supplied.selected.length === 0 && supplied.custom === undefined)) {
        throw new WorkflowError(
          `The run was not started because decision "${decision.id}" has no answer.`,
          'DECISION_UNANSWERED',
        )
      }
    }
  }

  /**
   * Start pending nodes whose prerequisites are settled, in waves. Running
   * nodes are bounded by the configured cap and by the caller's live subagent
   * capacity; nodes over either bound stay pending for a later wave.
   */
  private async schedule(run: WorkflowRunState, session: Session, agent: Agent, signal: AbortSignal): Promise<void> {
    const definition = this.definitions.get(run.runId)
    if (definition === undefined) return
    let current = this.stateOf(session).runs[run.runId] ?? run
    for (const node of definition.nodes) {
      const active = current.nodes.filter(entry => entry.status === 'running').length
      if (active >= this.config.maxActiveNodes) break
      const capacity = this.ctx.subagents.capacityOf(agent)
      if (capacity.running >= capacity.limit) break
      const key = `${run.runId}:${node.id}`
      if (this.starting.has(key)) continue
      const state = current.nodes.find(entry => entry.id === node.id)
      if (state?.status !== 'pending') continue
      const prerequisites = node.dependsOn ?? []
      if (!prerequisites.every(id => current.nodes.find(entry => entry.id === id)?.status === 'completed')) continue
      const category = node.category === undefined ? undefined : resolveDelegationCategory(node.category)
      const prompt = composeDelegationPrompt(node.prompt, category)
      this.starting.add(key)
      try {
        let cwd: string | undefined
        if (node.writesFiles === true) {
          try {
            cwd = (await this.createNodeWorktree(run, node.id, agent, signal)).path
          } catch (error) {
            if (signal.aborted) throw error
            const failed: WorkflowNodeState = {
              ...state,
              status: 'failed',
              error: `worktree isolation failed: ${error instanceof Error ? error.message : String(error)}`,
            }
            session.append('workflow/node', { version: WORKFLOW_EVENT_VERSION, runId: run.runId, node: failed })
            current = this.stateOf(session).runs[run.runId] ?? run
            continue
          }
        }
        const started = await this.ctx.subagents.startActivation({
          provider: this.config.provider,
          label: node.label ?? node.id,
          prompt: [{ type: 'text', text: prompt }] as ContentBlock[],
          parent: agent,
          signal,
          delivery: 'parent',
          ...cwd === undefined ? {} : { cwd },
        })
        const running: WorkflowNodeState = { ...state, status: 'running', childName: started.name }
        session.append('workflow/node', { version: WORKFLOW_EVENT_VERSION, runId: run.runId, node: running })
        current = this.stateOf(session).runs[run.runId] ?? run
      } catch (error) {
        if (error instanceof SubagentError && error.code === 'ACTIVATION_LIMIT_REACHED') break
        throw error
      } finally {
        this.starting.delete(key)
      }
    }
  }

  /**
   * Create one write node's checkout from the run's pinned commit and return the main agent to the source checkout before the child starts.
   * @param run - run whose write nodes share one pinned base commit.
   * @param nodeId - node id, reduced to a traceable fragment of the worktree branch name.
   * @param agent - calling main agent whose directory selects the source checkout.
   * @param signal - cancellation of creation and directory restoration.
   * @returns the created checkout the node's child runs in.
   */
  private async createNodeWorktree(
    run: WorkflowRunState, nodeId: string, agent: Agent, signal: AbortSignal,
  ): Promise<CreatedWorktree> {
    const prior = this.worktreeChain
    let release!: () => void
    this.worktreeChain = new Promise<void>((resolve) => { release = resolve })
    await prior
    const from = this.baseCommits.get(run.runId)
    const fragment = nodeId.replace(/[^a-zA-Z0-9-]/g, '-').slice(0, 24)
    const name = `workflow-${run.runId}-${fragment}-${++this.worktreeCounter}`
    let created: CreatedWorktree | undefined
    try {
      created = await this.ctx.worktrees.create(agent, {
        name,
        ...from === undefined ? {} : { from },
      }, signal)
      if (!this.baseCommits.has(run.runId)) this.baseCommits.set(run.runId, created.baseCommit)
      return created
    } finally {
      try {
        if (created !== undefined) await this.ctx.worktrees.exit(agent, signal)
      } finally {
        release()
      }
    }
  }

  /**
   * One-off status read of a run by id or definition key.
   * @param args - untrusted `snapshot` arguments.
   * @param agent - calling agent whose Session owns the run.
   * @returns bounded current state, or `found: false` for an unknown run.
   */
  snapshot(args: unknown, agent: Agent | undefined): WorkflowActionResult {
    const session = sessionOf(agent)
    const input = typeof args === 'object' && args !== null ? args as Record<string, unknown> : {}
    const state = this.stateOf(session)
    const runId = typeof input.runId === 'string'
      ? input.runId
      : typeof input.key === 'string' ? state.byKey[input.key] : undefined
    if (runId === undefined) return { action: 'snapshot', found: false }
    const run = state.runs[runId]
    return run === undefined
      ? { action: 'snapshot', found: false }
      : { ...runResult('snapshot', run), found: true }
  }

  /**
   * Record the main agent's real-check evidence. A run counts as done only
   * after every node has been verified; this action never commits.
   * @param args - untrusted `verify` arguments.
   * @param agent - calling agent whose Session owns the run.
   * @param signal - caller cancellation for any wave this verification unlocks.
   * @returns the updated run snapshot.
   */
  async verify(args: unknown, agent: Agent | undefined, signal: AbortSignal): Promise<WorkflowActionResult> {
    if (agent === undefined) throw new ToolContextUnavailableError('the workflow tool requires a calling agent')
    const session = agent.session
    const input = typeof args === 'object' && args !== null ? args as Record<string, unknown> : {}
    if (typeof input.runId !== 'string') throw new WorkflowError('verify requires a runId', 'RUN_NOT_FOUND')
    const run = this.stateOf(session).runs[input.runId]
    if (run === undefined) throw new WorkflowError(`unknown run "${input.runId}"`, 'RUN_NOT_FOUND')
    if (!Array.isArray(input.nodes) || input.nodes.length === 0) {
      throw new WorkflowError('verify requires at least one checked node', 'NOTHING_TO_VERIFY')
    }
    const nodes = [...run.nodes]
    for (const item of input.nodes) {
      if (typeof item !== 'object' || item === null) throw new WorkflowError('invalid verification item', 'NODE_NOT_FOUND')
      const entry = item as Record<string, unknown>
      if (typeof entry.id !== 'string' || typeof entry.evidence !== 'string' || entry.evidence.trim() === '') {
        throw new WorkflowError('each verification item needs an id and evidence', 'NODE_NOT_FOUND')
      }
      const index = nodes.findIndex(node => node.id === entry.id)
      if (index === -1) throw new WorkflowError(`unknown node "${entry.id}"`, 'NODE_NOT_FOUND')
      const current = nodes[index] as WorkflowNodeState
      nodes[index] = {
        ...current,
        status: 'completed',
        verified: true,
        ...typeof entry.result === 'string' ? { result: entry.result } : {},
      }
      session.append('workflow/node', {
        version: WORKFLOW_EVENT_VERSION,
        runId: run.runId,
        node: nodes[index],
      })
    }
    const completed = nodes.every(node => node.verified === true)
    const next: WorkflowRunState = {
      ...run,
      nodes,
      status: completed ? 'completed' : 'running',
      updatedAt: Date.now(),
    }
    session.append('workflow/run', { version: WORKFLOW_EVENT_VERSION, run: next })
    if (next.status === 'running') await this.schedule(next, session, agent, signal)
    const settled = this.stateOf(session).runs[next.runId] ?? next
    return runResult('verify', settled, completed ? false : undefined)
  }

  /**
   * Render the status text for `/workflow`; the command registry shows it in
   * the UI without adding it to model history.
   * @param agent - agent whose Session owns the runs.
   * @returns one line per run, newest first.
   */
  statusText(agent: Agent | undefined): string {
    const session = sessionOf(agent)
    const state = this.stateOf(session)
    const runs = Object.values(state.runs).sort((a, b) => b.updatedAt - a.updatedAt)
    if (runs.length === 0) return 'No workflow runs in this session.'
    return runs.slice(0, 10).map((run) => {
      const settled = run.nodes.filter(node => node.verified === true).length
      return `${run.runId}  ${run.key}  ${run.status}  ${settled}/${run.nodes.length} verified  ${run.name}`
    }).join('\n')
  }
}
