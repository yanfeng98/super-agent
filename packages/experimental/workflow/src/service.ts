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
import type { Session, SessionId } from '@deepseek-ai/dsh-session'
import type { ProjectionHandle } from '@deepseek-ai/dsh-session-projection'
import type { CreatedWorktree } from '@deepseek-ai/dsh-experimental-worktree'
import { ToolArgsError, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools'
import { composeDelegationPrompt, resolveDelegationCategory } from '@deepseek-ai/dsh-tool-subagent/category'
import type { AskUserQuestionAnswer } from '@deepseek-ai/dsh-user-questions'
import type {} from '@deepseek-ai/dsh-user-questions'
import { SubagentError, type SubagentActivation } from '@deepseek-ai/dsh-subagent'
import { definitionFingerprint, initialNodeStates, nodeFingerprint, validateDefinition } from './definition.ts'
import { WorkflowError } from './error.ts'
import { workflowProjectionDefinition } from './projection.ts'
import { EMPTY_WORKFLOW_STATE, WORKFLOW_EVENT_VERSION } from './state.ts'
import type {
  WorkflowDefinition,
  WorkflowNodeState,
  WorkflowNodeStatus,
  WorkflowProjectionState,
  WorkflowRunState,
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
  /** Reason supplied to `cancel`, echoed for the caller. */
  readonly reason?: string
  /** Node id targeted by `send`. */
  readonly nodeId?: string
  /** Node ids re-run by `amend`. */
  readonly changedNodes?: string[]
  /** Accepted inbox message id returned by `send`. */
  readonly messageId?: string
  /** Whether `send` woke a finished node's still-resident child. */
  readonly revived?: boolean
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

/** Rebuild a node with only its identity fields and a new status, dropping stale claims and errors. */
function restatus(node: WorkflowNodeState, status: WorkflowNodeStatus): WorkflowNodeState {
  return {
    id: node.id,
    status,
    dependsOn: node.dependsOn,
    ...node.label === undefined ? {} : { label: node.label },
    ...node.category === undefined ? {} : { category: node.category },
  }
}

/** Whether a run is live and can be rebound after an interruption. */
function isLiveRun(run: WorkflowRunState): boolean {
  return run.status === 'running' || run.status === 'paused'
}

/** Stable key for one node's live activation and edited prompt. */
function nodeKey(runId: string, nodeId: string): string {
  return `${runId}:${nodeId}`
}

/** Transitive prerequisite ids of one node, excluding the node itself. */
function ancestorsOf(run: WorkflowRunState, id: string): ReadonlySet<string> {
  const byId = new Map(run.nodes.map(node => [node.id, node]))
  const result = new Set<string>()
  const visit = (nodeId: string): void => {
    for (const dependency of byId.get(nodeId)?.dependsOn ?? []) {
      if (result.has(dependency)) continue
      result.add(dependency)
      visit(dependency)
    }
  }
  visit(id)
  return result
}

/** One live child and the owners needed to record its terminal outcome. */
interface TrackedNode {
  readonly activation: SubagentActivation
  readonly session: Session
  readonly agent: Agent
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
  /** Live children by run and node; cancel stops them and results settle them. */
  private readonly activations = new Map<string, TrackedNode>()
  /** Child session ids retained after settlement so `send` can revive still-resident children. */
  private readonly childIds = new Map<string, SessionId>()
  /** Sessions with a run this runtime may still drive; paused on unload. */
  private readonly liveSessions = new Set<Session>()
  /** Set on bundle unload so late child results cannot write to a disposed runtime. */
  private disposed = false
  /**
   * @param ctx - host context carrying the injected services.
   * @param config - resolved provider and concurrency limit.
   */
  constructor(readonly ctx: Context, readonly config: WorkflowRuntimeConfig) {}

  /** Await projection registration before the tool or command is exposed. */
  async start(): Promise<void> {
    this.handle = await this.ctx.sessionProjections.register(workflowProjectionDefinition)
    this.ctx.on('session/event', (session, event) => {
      if (event.type !== 'turn/end' || event.data.reason.kind !== 'aborted'
        || event.data.reason.reason.kind !== 'disposed') return
      // Defer past the append publication; a session cannot be appended to
      // reentrantly from an observer of its own event.
      queueMicrotask(() => {
        if (this.disposed) return
        try {
          this.pauseRuns(session)
        } catch (_closed) {
          // A Session disposed before the pause cannot accept the run event.
        }
      })
    })
    this.ctx.effect(() => () => {
      for (const session of this.liveSessions) {
        try {
          this.pauseRuns(session)
        } catch (_closed) {
          // A Session already disposed cannot accept the pause events.
        }
      }
      this.disposed = true
      this.liveSessions.clear()
      this.activations.clear()
      this.childIds.clear()
    }, 'workflow.runtime.dispose()')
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
        if (isLiveRun(existing)) {
          const resumed = await this.resumeRun(existing, definition, session, agent, signal)
          return runResult('start', resumed, true)
        }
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
    this.liveSessions.add(session)
    session.append('workflow/run', { version: WORKFLOW_EVENT_VERSION, run })
    await this.schedule(run, session, agent, signal)
    return runResult('start', this.stateOf(session).runs[run.runId] ?? run, false)
  }

  /**
   * Resume a live run from projected state. Interrupted nodes return to
   * pending; completed nodes keep their verified results and are never
   * delegated again. A run already driven by this runtime stays untouched.
   */
  private async resumeRun(
    run: WorkflowRunState, definition: WorkflowDefinition, session: Session, agent: Agent, signal: AbortSignal,
  ): Promise<WorkflowRunState> {
    const owned = this.definitions.has(run.runId)
    this.definitions.set(run.runId, definition)
    this.liveSessions.add(session)
    const nodes = run.nodes.map((node) => {
      if (node.status !== 'running') return node
      // A child that merely finished still owns its node until verification;
      // only a paused or unowned run has interrupted work to re-delegate.
      if (owned && run.status !== 'paused') return node
      return restatus(node, 'pending')
    })
    if (run.status === 'running' && nodes.every((node, index) => node === run.nodes[index])) return run
    nodes.forEach((node, index) => {
      if (node === run.nodes[index]) return
      session.append('workflow/node', { version: WORKFLOW_EVENT_VERSION, runId: run.runId, node })
    })
    const next: WorkflowRunState = { ...run, nodes, status: 'running', updatedAt: Date.now() }
    session.append('workflow/run', { version: WORKFLOW_EVENT_VERSION, run: next })
    await this.schedule(next, session, agent, signal)
    return this.stateOf(session).runs[run.runId] ?? next
  }

  /**
   * Pause every running run in a session whose turn was interrupted by
   * disposal. Interrupted children are stopped and their nodes return to
   * pending, so a resumed run re-delegates only unfinished work.
   */
  private pauseRuns(session: Session): void {
    const state = this.stateOf(session)
    for (const run of Object.values(state.runs)) {
      if (run.status !== 'running') continue
      for (const node of run.nodes) {
        if (node.status !== 'running') continue
        const tracked = this.activations.get(nodeKey(run.runId, node.id))
        if (tracked === undefined) continue
        try {
          this.ctx.subagents.interrupt(tracked.activation.childId, { kind: 'ancestor', agent: tracked.agent })
        } catch (_alreadySettled) {
          // A child that already settled needs no signal.
        }
      }
      const nodes = run.nodes.map((node) => {
        if (node.status !== 'running') return node
        const paused = restatus(node, 'pending')
        session.append('workflow/node', { version: WORKFLOW_EVENT_VERSION, runId: run.runId, node: paused })
        this.activations.delete(nodeKey(run.runId, node.id))
        return paused
      })
      const paused: WorkflowRunState = { ...run, nodes, status: 'paused', updatedAt: Date.now() }
      session.append('workflow/run', { version: WORKFLOW_EVENT_VERSION, run: paused })
    }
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
   * capacity; nodes over either bound stay pending for a later wave. A run that
   * is no longer running never starts another node.
   */
  private async schedule(run: WorkflowRunState, session: Session, agent: Agent, signal: AbortSignal): Promise<void> {
    const definition = this.definitions.get(run.runId)
    if (definition === undefined) return
    let current = this.stateOf(session).runs[run.runId] ?? run
    if (current.status !== 'running') return
    for (const node of definition.nodes) {
      if (current.status !== 'running') return
      const active = current.nodes.filter(entry => entry.status === 'running').length
      if (active >= this.config.maxActiveNodes) break
      const capacity = this.ctx.subagents.capacityOf(agent)
      if (capacity.running >= capacity.limit) break
      const key = nodeKey(run.runId, node.id)
      if (this.starting.has(key)) continue
      const state = current.nodes.find(entry => entry.id === node.id)
      if (state?.status !== 'pending') continue
      const prerequisites = node.dependsOn ?? []
      if (!prerequisites.every(id => current.nodes.find(entry => entry.id === id)?.status === 'completed')) continue
      const category = node.category === undefined ? undefined : resolveDelegationCategory(node.category)
      const prompt = composeDelegationPrompt(state.prompt ?? node.prompt, category)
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
            this.failNode(current, failed, session)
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
        const tracked: TrackedNode = { activation: started, session, agent }
        const running: WorkflowNodeState = { ...state, status: 'running', childName: started.name }
        session.append('workflow/node', { version: WORKFLOW_EVENT_VERSION, runId: run.runId, node: running })
        this.activations.set(key, tracked)
        this.childIds.set(key, started.childId)
        void this.observeResult(run.runId, node.id, tracked)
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
   * Fold a child's terminal outcome into node state. A completed child leaves
   * its claim unverified; any other reason or a rejected result fails the node.
   */
  private async observeResult(runId: string, nodeId: string, tracked: TrackedNode): Promise<void> {
    let status: 'failed' | 'cancelled' | undefined
    let error = ''
    let current = false
    try {
      const result = await tracked.activation.result
      if (result.stopReason !== 'completed') {
        status = result.stopReason === 'aborted' ? 'cancelled' : 'failed'
        error = result.diagnostic === undefined ? `the child ended with ${result.stopReason}` : result.diagnostic
      }
    } catch (cause) {
      status = 'failed'
      error = cause instanceof Error ? cause.message : String(cause)
    } finally {
      current = this.activations.get(nodeKey(runId, nodeId)) === tracked
      if (current) this.activations.delete(nodeKey(runId, nodeId))
    }
    // A child interrupted by a pause or replaced by a retry no longer owns its node.
    if (status !== undefined && !this.disposed && current) this.recordNodeFailure(runId, nodeId, status, error, tracked)
  }

  /** Fail one node, skip its unfinished dependents, and settle the run when no work remains. */
  private recordNodeFailure(
    runId: string, nodeId: string, status: 'failed' | 'cancelled', error: string, tracked: TrackedNode,
  ): void {
    const run = this.stateOf(tracked.session).runs[runId]
    if (run === undefined || run.status !== 'running') return
    const current = run.nodes.find(node => node.id === nodeId)
    if (current?.status !== 'running') return
    const failed: WorkflowNodeState = { ...restatus(current, status), error }
    const advanced = this.failNode(run, failed, tracked.session)
    if (advanced.status === 'running') {
      void this.schedule(advanced, tracked.session, tracked.agent, new AbortController().signal)
    }
  }

  /**
   * Record a definitive node failure, skip its unfinished dependents, and
   * settle the run once no work remains.
   */
  private failNode(
    run: WorkflowRunState, failed: WorkflowNodeState, session: Session,
  ): WorkflowRunState {
    session.append('workflow/node', { version: WORKFLOW_EVENT_VERSION, runId: run.runId, node: failed })
    const nodes = run.nodes.map((node) => {
      if (node.id === failed.id) return failed
      if (node.status !== 'pending' || !ancestorsOf(run, node.id).has(failed.id)) return node
      const skipped: WorkflowNodeState = restatus(node, 'skipped')
      session.append('workflow/node', { version: WORKFLOW_EVENT_VERSION, runId: run.runId, node: skipped })
      return skipped
    })
    return this.settle(run, nodes, session)
  }

  /**
   * Settle a running run once no node is running and no pending node can start.
   * Appends one run event on a status change and leaves other state references intact.
   */
  private settle(run: WorkflowRunState, nodes: readonly WorkflowNodeState[], session: Session): WorkflowRunState {
    if (run.status !== 'running') return run
    if (nodes.some(node => node.status === 'running')) return run
    const schedulable = nodes.some(node => node.status === 'pending'
      && node.dependsOn.every(id => nodes.find(entry => entry.id === id)?.status === 'completed'))
    if (schedulable) return run
    const status = nodes.every(node => node.status === 'completed' && node.verified === true)
      ? 'completed'
      : nodes.some(node => node.status === 'failed' || node.status === 'cancelled') ? 'failed' : run.status
    if (status === run.status) return run
    const settled: WorkflowRunState = { ...run, nodes, status, updatedAt: Date.now() }
    session.append('workflow/run', { version: WORKFLOW_EVENT_VERSION, run: settled })
    return settled
  }

  /**   * One-off status read of a run by id or definition key.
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
   * Rebind the calling Session to a live run and resume it when a definition
   * is available. A supplied definition must match the run's fingerprint.
   * @param args - untrusted `attach` arguments.
   * @param agent - calling agent whose Session owns the run.
   * @param signal - caller cancellation for the resumed wave.
   * @returns the rebound run snapshot.
   */
  async attach(args: unknown, agent: Agent | undefined, signal: AbortSignal): Promise<WorkflowActionResult> {
    if (agent === undefined) throw new ToolContextUnavailableError('the workflow tool requires a calling agent')
    const session = agent.session
    const input = typeof args === 'object' && args !== null ? args as Record<string, unknown> : {}
    const state = this.stateOf(session)
    const runId = typeof input.runId === 'string'
      ? input.runId
      : typeof input.key === 'string' ? state.byKey[input.key] : undefined
    if (runId === undefined) throw new WorkflowError('attach requires a runId', 'RUN_NOT_FOUND')
    const run = state.runs[runId]
    if (run === undefined) throw new WorkflowError(`unknown run "${runId}"`, 'RUN_NOT_FOUND')
    if (!isLiveRun(run)) throw new WorkflowError(`run "${runId}" is not live`, 'RUN_NOT_LIVE')
    let definition = this.definitions.get(runId)
    if (input.definition !== undefined) {
      const supplied = validateDefinition(input.definition)
      if (definitionFingerprint(supplied) !== run.fingerprint) {
        throw new WorkflowError(`definition does not match run "${runId}"`, 'DEFINITION_MISMATCH')
      }
      definition = supplied
    }
    if (definition === undefined) return runResult('attach', run)
    const resumed = await this.resumeRun(run, definition, session, agent, signal)
    return runResult('attach', resumed)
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
    if (run.status === 'cancelled') throw new WorkflowError('a cancelled run cannot advance', 'RUN_NOT_RUNNING')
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
      if (current.status !== 'running' && current.status !== 'completed') {
        throw new WorkflowError(`node "${entry.id}" has no deliverable to verify`, 'NODE_NOT_RUNNING')
      }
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
      status: completed ? 'completed' : run.status,
      updatedAt: Date.now(),
    }
    session.append('workflow/run', { version: WORKFLOW_EVENT_VERSION, run: next })
    const advanced = completed ? next : this.settle(next, nodes, session)
    if (advanced.status === 'running') await this.schedule(advanced, session, agent, signal)
    const settled = this.stateOf(session).runs[advanced.runId] ?? advanced
    return runResult('verify', settled, completed ? false : undefined)
  }

  /** Read an optional list of non-empty node ids, or report an argument violation. */
  private readNodeIds(value: unknown, label: string): readonly string[] | undefined {
    if (value === undefined) return undefined
    if (!Array.isArray(value) || value.some(id => typeof id !== 'string' || id.trim() === '')) {
      throw new ToolArgsError([`\`${label}\` must be an array of non-empty node ids`])
    }
    return value as string[]
  }

  /** Read optional prompt edits as `{ id, prompt }` items, or report an argument violation. */
  private readPrompts(value: unknown): ReadonlyMap<string, string> {
    if (value === undefined) return new Map()
    const invalid = '`retry.prompts` must be a list of { id, prompt } with non-empty strings'
    if (!Array.isArray(value)) throw new ToolArgsError([invalid])
    const entries = value.map((item) => {
      if (typeof item !== 'object' || item === null || Array.isArray(item)) throw new ToolArgsError([invalid])
      const entry = item as Record<string, unknown>
      if (typeof entry.id !== 'string' || entry.id.trim() === ''
        || typeof entry.prompt !== 'string' || entry.prompt.trim() === '') throw new ToolArgsError([invalid])
      return [entry.id, entry.prompt] as const
    })
    return new Map(entries)
  }

  /**
   * Retry failed or cancelled nodes, or a named subset, reusing completed results.
   * A skipped node is admissible only when the same batch retries a failed
   * ancestor; a completed node or a still-running run is refused.
   * @param args - untrusted `retry` arguments.
   * @param agent - calling agent whose Session owns the run.
   * @param signal - caller cancellation for the retry wave.
   * @returns the run snapshot after the retry wave started.
   */
  async retry(args: unknown, agent: Agent | undefined, signal: AbortSignal): Promise<WorkflowActionResult> {
    if (agent === undefined) throw new ToolContextUnavailableError('the workflow tool requires a calling agent')
    const session = agent.session
    const input = typeof args === 'object' && args !== null ? args as Record<string, unknown> : {}
    if (typeof input.runId !== 'string') throw new WorkflowError('retry requires a runId', 'RUN_NOT_FOUND')
    const run = this.stateOf(session).runs[input.runId]
    if (run === undefined) throw new WorkflowError(`unknown run "${input.runId}"`, 'RUN_NOT_FOUND')
    if (run.status === 'running') throw new WorkflowError('a running run cannot be retried', 'RUN_STILL_RUNNING')
    const requested = this.readNodeIds(input.nodeIds, 'retry.nodeIds')
    const edits = this.readPrompts(input.prompts)
    const byId = new Map(run.nodes.map(node => [node.id, node]))
    const targets = requested === undefined
      ? run.nodes.filter(node => node.status === 'failed' || node.status === 'cancelled')
      : requested.map((id) => {
        const node = byId.get(id)
        if (node === undefined) throw new WorkflowError(`unknown node "${id}"`, 'NODE_NOT_FOUND')
        if (node.status === 'completed') throw new WorkflowError(`node "${id}" is already completed`, 'NODE_ALREADY_COMPLETED')
        if (node.status === 'running') throw new WorkflowError(`node "${id}" is still running`, 'NODE_STILL_RUNNING')
        return node
      })
    if (targets.length === 0) throw new WorkflowError('no failed or cancelled node to retry', 'NOTHING_TO_RETRY')
    const targetIds = new Set(targets.map(node => node.id))
    for (const node of targets) {
      if (node.status !== 'skipped') continue
      const hasFailedAncestor = [...ancestorsOf(run, node.id)].some((id) => {
        const ancestor = byId.get(id)
        return (ancestor?.status === 'failed' || ancestor?.status === 'cancelled') && targetIds.has(id)
      })
      if (!hasFailedAncestor) {
        throw new WorkflowError(
          `skipped node "${node.id}" needs a failed or cancelled ancestor in the same retry batch`, 'NODE_SKIPPED',
        )
      }
    }
    for (const id of edits.keys()) {
      if (!targetIds.has(id)) throw new WorkflowError(`prompt edit targets node "${id}" outside the retry batch`, 'NODE_NOT_FOUND')
    }
    const nodes = run.nodes.map((node) => {
      if (targetIds.has(node.id)) {
        const edit = edits.get(node.id)
        return { ...restatus(node, 'pending'), ...edit === undefined ? {} : { prompt: edit } }
      }
      if (node.status === 'skipped' && [...ancestorsOf(run, node.id)].some(id => targetIds.has(id))) {
        return restatus(node, 'pending')
      }
      return node
    })
    nodes.forEach((node, index) => {
      if (node === run.nodes[index]) return
      session.append('workflow/node', { version: WORKFLOW_EVENT_VERSION, runId: run.runId, node })
    })
    const next: WorkflowRunState = { ...run, nodes, status: 'running', updatedAt: Date.now() }
    session.append('workflow/run', { version: WORKFLOW_EVENT_VERSION, run: next })
    await this.schedule(next, session, agent, signal)
    return runResult('retry', this.stateOf(session).runs[run.runId] ?? next)
  }

  /**
   * Stop a running run with a recorded reason. Running and pending nodes carry
   * the reason in their log-only error detail, live children are interrupted,
   * and no later action advances the run.
   * @param args - untrusted `cancel` arguments.
   * @param agent - calling agent whose Session owns the run.
   * @returns the cancelled run snapshot.
   */
  cancel(args: unknown, agent: Agent | undefined): WorkflowActionResult {
    if (agent === undefined) throw new ToolContextUnavailableError('the workflow tool requires a calling agent')
    const session = agent.session
    const input = typeof args === 'object' && args !== null ? args as Record<string, unknown> : {}
    if (typeof input.runId !== 'string') throw new WorkflowError('cancel requires a runId', 'RUN_NOT_FOUND')
    const reason = typeof input.reason === 'string' ? input.reason.trim() : ''
    if (reason === '') throw new ToolArgsError(['`cancel.reason` must be a non-empty string'])
    const run = this.stateOf(session).runs[input.runId]
    if (run === undefined) throw new WorkflowError(`unknown run "${input.runId}"`, 'RUN_NOT_FOUND')
    if (run.status !== 'running' && run.status !== 'paused') {
      throw new WorkflowError(`run "${run.runId}" is not running`, 'RUN_NOT_RUNNING')
    }
    for (const node of run.nodes) {
      if (node.status !== 'running') continue
      const tracked = this.activations.get(nodeKey(run.runId, node.id))
      if (tracked === undefined) continue
      try {
        this.ctx.subagents.interrupt(tracked.activation.childId, { kind: 'ancestor', agent })
      } catch (_interruptFailed) {
        // A child that already settled needs no signal; the node still records cancellation.
      }
    }
    const detail = `Cancelled: ${reason}`
    const nodes = run.nodes.map((node) => {
      if (node.status !== 'running' && node.status !== 'pending') return node
      return { ...restatus(node, 'cancelled'), error: detail }
    })
    nodes.forEach((node, index) => {
      if (node === run.nodes[index]) return
      session.append('workflow/node', { version: WORKFLOW_EVENT_VERSION, runId: run.runId, node })
    })
    const next: WorkflowRunState = { ...run, nodes, status: 'cancelled', updatedAt: Date.now() }
    session.append('workflow/run', { version: WORKFLOW_EVENT_VERSION, run: next })
    return { ...runResult('cancel', next), reason }
  }

  /** Current definition of a run, with retry-edited prompts applied from logged node state. */
  private definitionOf(run: WorkflowRunState): WorkflowDefinition | undefined {
    const definition = this.definitions.get(run.runId)
    if (definition === undefined) return definition
    const edited = new Map<string, string>()
    for (const node of run.nodes) {
      if (node.prompt !== undefined) edited.set(node.id, node.prompt)
    }
    if (edited.size === 0) return definition
    return {
      ...definition,
      nodes: definition.nodes.map((node) => {
        const prompt = edited.get(node.id)
        return prompt === undefined ? node : { ...node, prompt }
      }),
    }
  }

  /** Whether a subagent refusal means the child cannot take another message. */
  private isNotContinuable(code: string): boolean {
    return code === 'NOT_CONTINUABLE' || code === 'NOT_RESUMABLE'
      || code === 'CONTINUATION_UNAVAILABLE' || code === 'INPUT_CLOSED'
  }

  /**
   * Steer a running node's child, or wake a finished node's still-resident
   * child with its prior result as context. A child that cannot be continued
   * is refused with a typed code; no node is restarted by this action.
   * @param args - untrusted `send` arguments.
   * @param agent - calling agent whose Session owns the run.
   * @param signal - caller cancellation before inbox acceptance.
   * @returns the accepted message identity and whether a finished child woke.
   */
  async send(args: unknown, agent: Agent | undefined, signal: AbortSignal): Promise<WorkflowActionResult> {
    if (agent === undefined) throw new ToolContextUnavailableError('the workflow tool requires a calling agent')
    const session = agent.session
    const input = typeof args === 'object' && args !== null ? args as Record<string, unknown> : {}
    if (typeof input.runId !== 'string') throw new WorkflowError('send requires a runId', 'RUN_NOT_FOUND')
    const run = this.stateOf(session).runs[input.runId]
    if (run === undefined) throw new WorkflowError(`unknown run "${input.runId}"`, 'RUN_NOT_FOUND')
    if (typeof input.nodeId !== 'string' || input.nodeId.trim() === '') {
      throw new ToolArgsError(['`send.nodeId` must be a non-empty string'])
    }
    if (typeof input.message !== 'string' || input.message.trim() === '') {
      throw new ToolArgsError(['`send.message` must be a non-empty string'])
    }
    const node = run.nodes.find(entry => entry.id === input.nodeId)
    if (node === undefined) throw new WorkflowError(`unknown node "${input.nodeId}"`, 'NODE_NOT_FOUND')
    const childId = this.childIds.get(nodeKey(run.runId, node.id))
    if (childId === undefined) {
      throw new WorkflowError(`node "${node.id}" has no child that can be continued`, 'NODE_NOT_CONTINUABLE')
    }
    const revived = node.status !== 'running'
    let text = input.message
    if (revived && node.result !== undefined) {
      text = `Context from your previous result:\n${node.result}\n\nCorrection: ${input.message}`
    }
    let messageId: string
    try {
      messageId = await this.ctx.subagents.sendMessage(agent, childId, [{ type: 'text', text }] as ContentBlock[], { signal })
    } catch (error) {
      signal.throwIfAborted()
      if (error instanceof SubagentError && this.isNotContinuable(error.code)) {
        throw new WorkflowError(
          `node "${node.id}" cannot be continued: ${error.message}`, 'NODE_NOT_CONTINUABLE', { cause: error },
        )
      }
      throw error
    }
    return { ...runResult('send', run), nodeId: node.id, messageId, ...revived ? { revived: true } : {} }
  }

  /**
   * Re-run changed or added nodes and their transitive dependents, keeping
   * unchanged completed results. Skill-only edits are excluded from node
   * fingerprints, so they update the definition without re-running work; a
   * node that is still running cannot be changed.
   * @param args - untrusted `amend` arguments.
   * @param agent - calling agent whose Session owns the run.
   * @param signal - caller cancellation for the amended wave.
   * @returns the run snapshot and the ids selected to re-run.
   */
  async amend(args: unknown, agent: Agent | undefined, signal: AbortSignal): Promise<WorkflowActionResult> {
    if (agent === undefined) throw new ToolContextUnavailableError('the workflow tool requires a calling agent')
    const session = agent.session
    const input = typeof args === 'object' && args !== null ? args as Record<string, unknown> : {}
    if (typeof input.runId !== 'string') throw new WorkflowError('amend requires a runId', 'RUN_NOT_FOUND')
    const run = this.stateOf(session).runs[input.runId]
    if (run === undefined) throw new WorkflowError(`unknown run "${input.runId}"`, 'RUN_NOT_FOUND')
    const definition = validateDefinition(input.definition)
    if (definition.key !== run.key) {
      throw new WorkflowError('amend cannot change the run key', 'DEFINITION_MISMATCH')
    }
    const previous = this.definitionOf(run)
    if (previous === undefined) throw new WorkflowError(`unknown run "${input.runId}"`, 'RUN_NOT_FOUND')
    if (JSON.stringify(definition.decisions ?? null) !== JSON.stringify(run.decisions ?? null)) {
      await this.askDecisions(definition, agent, signal)
    }

    const priorNodes = new Map(previous.nodes.map(node => [node.id, node]))
    const states = new Map(run.nodes.map(node => [node.id, node]))
    const rerun = new Set<string>()
    for (const node of definition.nodes) {
      const prior = priorNodes.get(node.id)
      if (prior === undefined || nodeFingerprint(prior) !== nodeFingerprint(node)) rerun.add(node.id)
    }
    let grew = true
    while (grew) {
      grew = false
      for (const node of definition.nodes) {
        if (rerun.has(node.id)) continue
        if ((node.dependsOn ?? []).some(id => rerun.has(id))) {
          rerun.add(node.id)
          grew = true
        }
      }
    }
    for (const id of rerun) {
      if (states.get(id)?.status === 'running') {
        throw new WorkflowError(`node "${id}" is still running`, 'NODE_STILL_RUNNING')
      }
    }
    const kept = new Set(definition.nodes.map(node => node.id))
    for (const node of run.nodes) {
      if (!kept.has(node.id) && node.status === 'running') {
        throw new WorkflowError(`node "${node.id}" is still running`, 'NODE_STILL_RUNNING')
      }
    }

    const initial = new Map(initialNodeStates(definition).map(node => [node.id, node]))
    const nodes = definition.nodes.map((node) => {
      const pending = initial.get(node.id)
      if (pending === undefined) throw new WorkflowError(`node "${node.id}" has no initial state`, 'NODE_NOT_FOUND')
      if (rerun.has(node.id)) return pending
      return states.get(node.id) ?? pending
    })
    for (const node of nodes) {
      if (rerun.has(node.id)) {
        session.append('workflow/node', { version: WORKFLOW_EVENT_VERSION, runId: run.runId, node })
      }
    }
    const fingerprint = definitionFingerprint(definition)
    const next: WorkflowRunState = {
      ...run,
      name: definition.name,
      fingerprint,
      nodes,
      status: rerun.size === 0 ? run.status : 'running',
      updatedAt: Date.now(),
      ...definition.decisions === undefined ? {} : { decisions: definition.decisions },
    }
    this.definitions.set(run.runId, definition)
    if (rerun.size > 0 || fingerprint !== run.fingerprint || next.name !== run.name) {
      session.append('workflow/run', { version: WORKFLOW_EVENT_VERSION, run: next })
    }
    if (rerun.size > 0) await this.schedule(next, session, agent, signal)
    return {
      ...runResult('amend', this.stateOf(session).runs[run.runId] ?? next),
      changedNodes: [...rerun],
    }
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
