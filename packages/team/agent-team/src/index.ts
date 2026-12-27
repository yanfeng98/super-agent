/** Shared task boards owned by subagent tree roots. */

import { randomUUID } from 'node:crypto'
import { Context, Service } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-settings'
import z from '@deepseek-ai/schemastery'
import { brandString } from '@deepseek-ai/dsh-brand'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type { ProjectionHandle } from '@deepseek-ai/dsh-session-projection'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ContentBlock, ToolCallId } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-session-persistence'
import { SubagentError } from '@deepseek-ai/dsh-subagent'
import { TeamError } from './error.ts'
import { TeamBoundaryGuard, serializedMessageBytes } from './boundaries.ts'
import { TeamJournal } from './journal.ts'
import { teamProjectionDefinition, type TeamProjectionState } from './projection.ts'
import { TeamTaskBoard } from './task-board.ts'
import type { TeamId, TeamTaskId } from './types.ts'
import type {
  Config,
  CreateTeamRequest,
  CreateTeamTaskRequest,
  NamedTeamDefinition,
  Options,
  TeamConfigDefinition,
  TeamBoundaries,
  TeamBroadcastResult,
  TeamCreateResult,
  TeamMemberSpec,
  TeamShutdownState,
  TeamStatus,
  TeamTaskView,
  UpdateTeamTaskRequest,
} from './types.ts'

import { definitionRoots, listNamedTeamDefinitions, loadNamedTeamDefinition, parseConfigTeamDefinitions } from './definitions.ts'

export type * from './types.ts'
export { TeamId, TeamMessageId, TeamTaskId } from './types.ts'
export { TeamError } from './error.ts'
export { TeamBoundaryError, TeamBoundaryGuard, TEAM_BOUNDARY_ERROR_CODES } from './boundaries.ts'
export type { TeamBoundaryErrorCode, TeamBoundaryName } from './boundaries.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    agentTeams: TeamService
  }
}

/** Plain options for direct construction or live settings supplied by Cordis. */
export type TeamServiceConfig = Options | Config

const DEFAULT_MAX_TASKS = 256
/** Bound limits plus the wall-clock anchor for one live Team root. */
interface Boundaries {
  readonly guard: TeamBoundaryGuard
  readonly startedAt: number
}

/** Configuration keys removed when Team reused subagent creation and messaging. */
const REMOVED_CONFIG_KEYS = ['maxMembers', 'maxMessageBytes', 'disposalTimeoutMs'] as const

/** Synthetic source path recorded for definitions edited in Web settings. */
const CONFIG_DEFINITION_SOURCE = 'settings:agent-team/definitions'

/** Parse and validate the JSON document of settings-provided team definitions. */
function parseConfiguredDefinitions(text: string): ReturnType<typeof parseConfigTeamDefinitions> {
  let specs: unknown
  try {
    specs = JSON.parse(text)
  } catch (error) {
    throw new TeamError(
      `team definitions in settings: invalid JSON (${error instanceof Error ? error.message : String(error)})`,
      'TEAM_INVALID_DEFINITION',
      { cause: error },
    )
  }
  if (!Array.isArray(specs)) {
    throw new TeamError('team definitions in settings: must be an array', 'TEAM_INVALID_DEFINITION')
  }
  return parseConfigTeamDefinitions(specs as readonly TeamConfigDefinition[], CONFIG_DEFINITION_SOURCE)
}

/** Validate one positive safe-integer deployment limit. */
function positiveLimit(name: string, value: number): number {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new TeamError(`${name} must be a positive safe integer`, 'TEAM_INVALID_CONFIG')
  }
  return value
}

/** Agent Teams service backed by the exact live Lead Session log. */
export class TeamService extends TypertRemoteService {
  static inject = ['agents', 'sessions', 'sessionPersistence', 'sessionProjections', 'subagents', 'tools']

  static Config = z.object({
    maxTasks: z.number().step(1).min(1).default(DEFAULT_MAX_TASKS),
    defaultEnabled: z.boolean().default(false).volatile(),
    definitions: z.string().default('[]').volatile(),
  })

  private projection!: ProjectionHandle<TeamProjectionState>
  private readonly maxTasks: number
  private readonly config: Config
  private journal!: TeamJournal
  private tasks!: TeamTaskBoard

  /** Limits bound to a live root; the root Agent keys the entry so disposal drops it. */
  private readonly guards = new WeakMap<Agent, Boundaries>()

  constructor(ctx: Context, config: TeamServiceConfig = TeamService.Config()) {
    super(ctx, 'agentTeams')
    for (const key of REMOVED_CONFIG_KEYS) {
      if (Object.hasOwn(config, key)) {
        throw new TeamError(
          `agent-team: ${key} is no longer supported; teammates are subagents, so subagent limits and inbox delivery apply`,
          'TEAM_INVALID_CONFIG',
        )
      }
    }
    const resolved: Config = {
      maxTasks: positiveLimit('maxTasks', config.maxTasks ?? DEFAULT_MAX_TASKS),
      defaultEnabled: typeof config.defaultEnabled === 'boolean' || config.defaultEnabled === undefined
        ? TeamService.Config({ defaultEnabled: config.defaultEnabled ?? false }).defaultEnabled
        : config.defaultEnabled,
      definitions: typeof config.definitions === 'string' || config.definitions === undefined
        ? TeamService.Config({ definitions: config.definitions ?? '[]' }).definitions
        : config.definitions,
    }
    this.maxTasks = resolved.maxTasks
    this.config = resolved
    parseConfiguredDefinitions(this.config.definitions.get())
    ctx.inject(['settings'], (child) => { child.effect(() => child.settings.configure({ auto: false }, ctx.fiber)) })
    ctx.on('internal/config', (fiber, next) => {
      const raw: unknown = next()
      if (fiber !== ctx.fiber) return raw
      const candidate = TeamService.Config(raw as Parameters<typeof TeamService.Config>[0])
      parseConfiguredDefinitions(candidate.definitions.get())
      return raw
    })
  }

  /** Validated settings-provided definitions, ranked between project and user files. */
  private configuredDefinitions(): ReturnType<typeof parseConfigTeamDefinitions> {
    return parseConfiguredDefinitions(this.config.definitions.get())
  }

  protected async [Service.init](): Promise<void> {
    await this.validateDefinitions()
    const ctx = this.ctx
    this.projection = await ctx.sessionProjections.register(teamProjectionDefinition)
    this.journal = new TeamJournal(ctx, this.projection)
    this.tasks = new TeamTaskBoard(ctx, this.journal, this.maxTasks, root => this.guardFor(root)?.guard)
    ctx.on('agent/pre-step', async ({ agent, turn }, next) => {
      const bound = this.boundFor(agent)
      if (bound !== undefined) {
        this.assertWallClock(bound)
        if (this.ctx.subagents.rootOf(agent) !== agent) bound.guard.assertTurns(turn)
      }
      return next()
    })
    ctx.on('agent/inbox/admit', ({ agent, prospective }) => {
      const bound = this.boundFor(agent)
      if (bound === undefined) return
      const bytes = [...prospective['next-turn'], ...prospective['next-step']]
        .reduce((total, message) => total + serializedMessageBytes(message), 0)
      bound.guard.assertUnreadBytes(bytes)
    })
    ctx.on('agent/created', async ({ agent, source, signal }) => {
      if (!this.config.defaultEnabled.get()) return
      // Child activation ownership is registered after agent/created settles.
      if (source !== 'startup' || agent.session.header.origin === 'subagent') return
      if (this.projection.stateOf(agent.session).enabled !== undefined) return
      await this.setEnabled(agent, true, signal)
    })
  }

  /**
   * Read the Team selection shared by the caller's subagent tree.
   * @param caller - exact live root or descendant.
   * @returns whether Team tools and guidance are enabled.
   */
  isEnabled(caller: Agent): boolean {
    const root = this.ctx.subagents.rootOf(caller)
    return this.projection.stateOf(root.session).enabled === true
  }

  /**
   * Save a root Session's Team selection without stopping children or deleting tasks.
   * The selection takes effect before awaiting persistence. The Team tool provider updates the
   * tree's tools from the logged selection; prompt providers read the selection when evaluated. Task mutations
   * check the current mode when their queued operation starts; admitted operations finish.
   * @param agent - exact live root whose tree receives the selection.
   * @param enabled - selected Team mode.
   * @param signal - cancellation checked before changing the selection.
   * @returns fulfillment after the selection flushes.
   * @throws when called by a descendant or persistence fails. An appended selection remains active;
   * retrying the same selection flushes without a duplicate event.
   */
  @Remote
  async setEnabled(agent: Agent, enabled: boolean, signal?: AbortSignal): Promise<void> {
    const root = this.ctx.subagents.rootOf(agent)
    if (root !== agent) throw new TeamError('change Team mode from the root Session', 'TEAM_LEAD_REQUIRED')
    signal?.throwIfAborted()
    if (this.isEnabled(root) !== enabled) root.session.append('team/mode', { enabled })
    await this.ctx.sessions.flush(root.session)
  }

  /**
   * Create one unowned pending task in the Team Lead log.
   * @param caller - exact live Team member creating the task.
   * @param request - task text, blockers, and advisory write scopes.
   * @param signal - cancellation before the task event is appended; omitted means no cancellation.
   * @returns the revision-one task view.
   * @throws TEAM_TASK_PERSISTENCE_UNCONFIRMED when the task is visible but durability is unknown; read it before retrying.
   */
  async createTask(caller: Agent, request: CreateTeamTaskRequest, signal?: AbortSignal): Promise<TeamTaskView> {
    const root = this.ctx.subagents.rootOf(caller)
    this.assertWithinWallClock(root)
    return await this.tasks.create(caller, root, request, signal)
  }

  /**
   * Return one task, including a deleted tombstone.
   * @param caller - exact live Team member reading the task.
   * @param id - Team-local task identity.
   * @returns the latest task value and derived readiness diagnostics.
   */
  getTask(caller: Agent, id: TeamTaskId): TeamTaskView {
    return this.tasks.get(this.ctx.subagents.rootOf(caller), id)
  }

  /**
   * List current non-deleted tasks in numeric creation order.
   * @param caller - exact live Team member reading the board.
   * @returns detached current task views.
   */
  listTasks(caller: Agent): TeamTaskView[] {
    return this.tasks.list(this.ctx.subagents.rootOf(caller))
  }

  /**
   * Compare-and-set one authorized task transition.
   * @param caller - exact live Team member authorizing the mutation.
   * @param request - task identity, expected revision, action, and action fields.
   * @param signal - cancellation before the task event is appended; omitted means no cancellation.
   * @returns the committed next task revision.
   * @throws TEAM_TASK_PERSISTENCE_UNCONFIRMED when the task is visible but durability is unknown; read it before retrying.
   */
  async updateTask(caller: Agent, request: UpdateTeamTaskRequest, signal?: AbortSignal): Promise<TeamTaskView> {
    const root = this.ctx.subagents.rootOf(caller)
    this.assertWithinWallClock(root)
    return await this.tasks.update(caller, root, request, signal)
  }

  /**
   * Resolve one named team definition, preferring the project scope over the user scope.
   * @param name - definition name.
   * @param cwd - project root for project-scoped definitions; defaults to the process directory.
   * @returns the resolved member seeds and boundaries, or undefined when neither scope has the definition.
   * @throws TEAM_INVALID_DEFINITION naming the offending key when the winning file is malformed.
   */
  async getDefinition(name: string, cwd: string = process.cwd()): Promise<NamedTeamDefinition | undefined> {
    return await loadNamedTeamDefinition(name, definitionRoots(cwd), this.configuredDefinitions())
  }

  /**
   * List all named definitions visible from a project root, with project scope winning duplicates.
   * @param cwd - project root for project-scoped definitions; defaults to the process directory.
   * @returns definitions sorted by name, each with resolved member seeds and boundaries.
   * @throws TEAM_INVALID_DEFINITION naming the offending key when any winning file is malformed.
   */
  async listDefinitions(cwd: string = process.cwd()): Promise<NamedTeamDefinition[]> {
    return await listNamedTeamDefinitions(definitionRoots(cwd), this.configuredDefinitions())
  }

  /** Validate every visible named definition so a malformed one fails startup. */
  private async validateDefinitions(): Promise<void> {
    await listNamedTeamDefinitions(definitionRoots(), this.configuredDefinitions())
  }

  /** Require a live Team-enabled root Agent as the caller. */
  private requireEnabledRoot(caller: Agent): Agent {
    const root = this.ctx.subagents.rootOf(caller)
    if (root !== caller) throw new TeamError('change Team lifecycle from the root Session', 'TEAM_LEAD_REQUIRED')
    if (!this.isEnabled(root)) throw new TeamError('Team mode is not enabled for this tree', 'TEAM_NOT_ENABLED')
    return root
  }

  /** Require that no task can still change before shutdown is recorded. */
  private assertTerminalTasks(root: Agent): void {
    const unfinished = this.journal.state(root).tasks.filter(
      task => task.status !== 'completed' && task.status !== 'deleted',
    ).length
    if (unfinished > 0) {
      throw new TeamError(
        `cannot shut down a Team while ${String(unfinished)} task(s) are unfinished`,
        'TEAM_TASKS_NOT_TERMINAL',
      )
    }
  }

  /** Require an unresolved shutdown request matching an optional request identity. */
  private requirePendingShutdown(root: Agent, requestId?: string): TeamShutdownState {
    const shutdown = this.journal.state(root).shutdown
    if (shutdown === undefined || shutdown.rejected !== undefined) {
      throw new TeamError('no active Team shutdown request', 'TEAM_SHUTDOWN_NOT_PENDING')
    }
    if (requestId !== undefined && requestId !== shutdown.requestId) {
      throw new TeamError('Team shutdown request is no longer active', 'TEAM_SHUTDOWN_STALE_REQUEST')
    }
    return shutdown
  }

  /** Read the live continuable descendants that own approval of a shutdown request. */
  private async liveMemberIds(root: Agent, signal?: AbortSignal): Promise<SessionId[]> {
    const entries = await this.ctx.subagents.listDescendants(root.id, signal)
    const members = new Set<SessionId>()
    for (const entry of entries) {
      if (entry.kind === 'child' && entry.mode === 'continuable') members.add(entry.id)
    }
    return [...members]
  }

  /** Read live, reachable continuable descendants that can receive a Team broadcast. */
  private async broadcastTargets(root: Agent, signal?: AbortSignal): Promise<SessionId[]> {
    const entries = await this.ctx.subagents.listDescendants(root.id, signal)
    const targets = new Set<SessionId>()
    for (const entry of entries) {
      if (entry.kind === 'child' && entry.mode === 'continuable'
        && entry.activity === 'running' && entry.id !== root.id) targets.add(entry.id)
    }
    return [...targets]
  }

  /** Seed each definition member through the registered subagent tool. */
  private async seedMembers(root: Agent, members: readonly TeamMemberSpec[], signal?: AbortSignal): Promise<string[]> {
    if (members.length === 0) return []
    const tool = this.ctx.tools.get('subagent', root)
    if (tool === undefined) {
      throw new TeamError('the "subagent" tool is required to seed team members', 'TEAM_SEED_TOOL_UNAVAILABLE')
    }
    const calls = members.map((member, index) => ({
      type: 'tool-call' as const,
      id: brandString<ToolCallId>(`team-seed-${index}`),
      name: tool.name,
      arguments: JSON.stringify({
        description: `team member ${String(index + 1)} (${member.category})`,
        prompt: member.prompt,
        category: member.category,
        ...member.provider === undefined ? {} : { provider: member.provider },
        ...member.model === undefined ? {} : { model: member.model },
      }),
    }))
    const batch = await this.ctx.tools.execute({
      calls,
      signal: signal ?? new AbortController().signal,
      agent: root,
    })
    const seeded: string[] = []
    for (let index = 0; index < batch.results.length; index += 1) {
      const result = batch.results[index]?.result
      if (result === undefined || result.isError) {
        throw new TeamError(
          `could not seed team member ${String(index + 1)}: ${result?.isError === true ? result.error.message : 'no result'}`,
          'TEAM_SEED_FAILED',
        )
      }
      const value = result.value
      if (typeof value === 'object' && value !== null && 'name' in value && typeof value.name === 'string') {
        seeded.push(value.name)
      }
    }
    return seeded
  }

  /** Turn Team mode off once every requested member has approved. */
  private async completeShutdown(root: Agent, signal?: AbortSignal): Promise<void> {
    const shutdown = this.journal.state(root).shutdown
    if (shutdown !== undefined && shutdown.rejected === undefined
      && shutdown.memberIds.every(id => shutdown.approvedIds.includes(id))) {
      await this.setEnabled(root, false, signal)
    }
  }

  /**
   * Bind one named definition to the live root Session and seed its members through the subagent tool.
   * @param caller - exact live Team Lead.
   * @param request - definition name and optional project root for project-scoped definitions.
   * @param signal - cancellation checked before appending and passed to member seeding.
   * @returns the bound definition and seeded member names. A failed seed leaves the binding visible;
   * retrying binds it again and seeds again.
   * @throws TEAM_DEFINITION_NOT_FOUND, TEAM_SEED_TOOL_UNAVAILABLE, TEAM_SEED_FAILED, or TEAM_PERSISTENCE_UNCONFIRMED.
   */
  async createTeam(caller: Agent, request: CreateTeamRequest, signal?: AbortSignal): Promise<TeamCreateResult> {
    const root = this.requireEnabledRoot(caller)
    signal?.throwIfAborted()
    const definition = await this.getDefinition(request.name, request.cwd)
    if (definition === undefined) {
      throw new TeamError(`team definition "${request.name}" was not found`, 'TEAM_DEFINITION_NOT_FOUND')
    }
    const guard = new TeamBoundaryGuard(definition.boundaries)
    const existing = await this.liveMemberIds(root, signal)
    guard.assertMembers(existing.length + definition.members.length)
    await this.journal.transact(root.id, async () => {
      signal?.throwIfAborted()
      const bound = root.session.append('team/definition', {
        version: 1, teamId: brandString<TeamId>(root.id), definition,
      })
      await this.journal.flushLifecycle(root, 'team definition binding')
      this.guards.set(root, { guard, startedAt: bound.time })
    })
    const seeded = await this.seedMembers(root, definition.members, signal)
    return { definition, seeded }
  }

  /**
   * Send one message to every live, reachable member of the Team tree at once.
   * The Lead Log records the broadcast before delivery is dispatched. No member result is
   * awaited, and one member refusing input does not fail the recorded broadcast.
   * @param caller - exact live Team Lead.
   * @param message - message text delivered to each reachable member.
   * @param signal - cancellation checked before recording the broadcast.
   * @returns the recorded broadcast identity and its live targets.
   * @throws TEAM_LEAD_REQUIRED when the caller is a descendant, TEAM_NOT_ENABLED, or TEAM_PERSISTENCE_UNCONFIRMED.
   */
  async broadcast(caller: Agent, message: string, signal?: AbortSignal): Promise<TeamBroadcastResult> {
    const root = this.requireEnabledRoot(caller)
    signal?.throwIfAborted()
    const bound = this.guardFor(root)
    if (bound !== undefined) {
      this.assertWallClock(bound)
      bound.guard.assertMessageBytes(new TextEncoder().encode(message).byteLength)
    }
    const targetIds = await this.broadcastTargets(root, signal)
    const broadcastId = randomUUID()
    root.session.append('team/broadcast', {
      version: 1,
      teamId: brandString<TeamId>(root.id),
      broadcastId,
      senderId: root.id,
      targetIds: [...targetIds],
      message,
    })
    await this.journal.flushLifecycle(root, 'team broadcast')
    const content: ContentBlock[] = [{ type: 'text', text: message }]
    const delivery = new AbortController().signal
    for (const targetId of targetIds) {
      // A refused inbox does not retract an already recorded broadcast.
      void this.ctx.subagents.sendMessage(root, targetId, content, { signal: delivery })
        .catch(() => undefined)
    }
    return { broadcastId, targetIds }
  }

  /**
   * Request a cooperative shutdown after every task has reached a terminal state.
   * A new request supersedes any pending or rejected request. With no live members,
   * Team mode returns to off immediately.
   * @param caller - exact live Team Lead.
   * @param signal - cancellation checked before appending the request.
   * @returns the resulting Team status.
   * @throws TEAM_TASKS_NOT_TERMINAL, TEAM_PERSISTENCE_UNCONFIRMED, or TEAM_NOT_ENABLED.
   */
  async requestShutdown(caller: Agent, signal?: AbortSignal): Promise<TeamStatus> {
    const root = this.requireEnabledRoot(caller)
    await this.journal.transact(root.id, async () => {
      signal?.throwIfAborted()
      this.assertTerminalTasks(root)
      const memberIds = await this.liveMemberIds(root, signal)
      root.session.append('team/shutdown/request', {
        version: 1,
        teamId: brandString<TeamId>(root.id),
        requestId: randomUUID(),
        memberIds: [...memberIds],
      })
      await this.journal.flushLifecycle(root, 'shutdown request')
      if (memberIds.length === 0) await this.setEnabled(root, false, signal)
    })
    return this.teamStatus(root)
  }

  /**
   * Approve the active shutdown request on behalf of one live Team member.
   * @param caller - exact live Team member included in the request.
   * @param requestId - optional request identity; rejects a superseded request.
   * @param signal - cancellation checked before appending the approval.
   * @returns the resulting Team status; Team mode turns off on full approval.
   * @throws TEAM_TASKS_NOT_TERMINAL, TEAM_SHUTDOWN_NOT_PENDING, TEAM_SHUTDOWN_STALE_REQUEST, or TEAM_MEMBER_REQUIRED.
   */
  async approveShutdown(caller: Agent, requestId?: string, signal?: AbortSignal): Promise<TeamStatus> {
    const root = this.ctx.subagents.rootOf(caller)
    if (!this.isEnabled(root)) throw new TeamError('Team mode is not enabled for this tree', 'TEAM_NOT_ENABLED')
    await this.journal.transact(root.id, async () => {
      signal?.throwIfAborted()
      this.assertTerminalTasks(root)
      const shutdown = this.requirePendingShutdown(root, requestId)
      if (!shutdown.memberIds.includes(caller.id)) {
        throw new TeamError('only a requested Team member can approve shutdown', 'TEAM_MEMBER_REQUIRED')
      }
      root.session.append('team/shutdown/approve', {
        version: 1, teamId: brandString<TeamId>(root.id), requestId: shutdown.requestId, memberId: caller.id,
      })
      await this.journal.flushLifecycle(root, 'shutdown approval')
      await this.completeShutdown(root, signal)
    })
    return this.teamStatus(root)
  }

  /**
   * Reject the active shutdown request on behalf of one live Team member.
   * Team mode stays on and the Lead may request shutdown again.
   * @param caller - exact live Team member included in the request.
   * @param reason - optional rejection explanation.
   * @param requestId - optional request identity; rejects a superseded request.
   * @param signal - cancellation checked before appending the rejection.
   * @returns the resulting Team status.
   * @throws TEAM_SHUTDOWN_NOT_PENDING, TEAM_SHUTDOWN_STALE_REQUEST, or TEAM_MEMBER_REQUIRED.
   */
  async rejectShutdown(caller: Agent, reason?: string, requestId?: string, signal?: AbortSignal): Promise<TeamStatus> {
    const root = this.ctx.subagents.rootOf(caller)
    if (!this.isEnabled(root)) throw new TeamError('Team mode is not enabled for this tree', 'TEAM_NOT_ENABLED')
    await this.journal.transact(root.id, async () => {
      signal?.throwIfAborted()
      const shutdown = this.requirePendingShutdown(root, requestId)
      if (!shutdown.memberIds.includes(caller.id)) {
        throw new TeamError('only a requested Team member can reject shutdown', 'TEAM_MEMBER_REQUIRED')
      }
      root.session.append('team/shutdown/reject', {
        version: 1,
        teamId: brandString<TeamId>(root.id),
        requestId: shutdown.requestId,
        memberId: caller.id,
        ...reason === undefined ? {} : { reason },
      })
      await this.journal.flushLifecycle(root, 'shutdown rejection')
    })
    return this.teamStatus(root)
  }

  /**
   * Report whether the tree is active, its bound definition and boundaries, handshake state, and task counts.
   * @param caller - exact live root or descendant.
   * @returns detached diagnostics derived from the Lead log.
   */
  teamStatus(caller: Agent): TeamStatus {
    const root = this.ctx.subagents.rootOf(caller)
    const state = this.journal.state(root)
    const nonTerminalTasks = state.tasks.filter(
      task => task.status === 'pending' || task.status === 'in_progress',
    ).length
    return {
      enabled: state.enabled === true,
      ...state.definition === undefined ? {} : { definition: state.definition },
      boundaries: state.definition?.boundaries ?? {},
      ...state.shutdown === undefined ? {} : { shutdown: state.shutdown },
      totalTasks: state.tasks.length,
      nonTerminalTasks,
    }
  }

  /**
   * Bind a validated definition's boundaries to the caller's Team root.
   * A later call replaces the previous limits for that root.
   * @param agent - exact live root whose team receives the limits.
   * @param boundaries - validated limits from a named team definition.
   * @throws TEAM_LEAD_REQUIRED when called by a descendant.
   */
  bindBoundaries(agent: Agent, boundaries: TeamBoundaries): void {
    const root = this.ctx.subagents.rootOf(agent)
    if (root !== agent) throw new TeamError('bind team boundaries from the root Session', 'TEAM_LEAD_REQUIRED')
    this.guards.set(root, { guard: new TeamBoundaryGuard(boundaries), startedAt: Date.now() })
  }

  /**
   * Resolve one root's boundaries from the in-memory binding or the replayed definition.
   * @param root - exact live Team root.
   * @returns the guard in force for the root, or undefined when no limits are bound.
   */
  private guardFor(root: Agent): Boundaries | undefined {
    const bound = this.guards.get(root)
    if (bound !== undefined) return bound
    const state = this.journal.state(root)
    return state.definition === undefined
      ? undefined
      : { guard: new TeamBoundaryGuard(state.definition.boundaries), startedAt: state.definitionStartedAt ?? Date.now() }
  }

  /**
   * Resolve the limits in force for one live Team-enabled agent.
   * @param agent - exact live root or descendant.
   * @returns the bound limits and wall-clock anchor, or undefined when none apply.
   */
  private boundFor(agent: Agent): Boundaries | undefined {
    let root: Agent
    try {
      root = this.ctx.subagents.rootOf(agent)
    } catch (error: unknown) {
      if (error instanceof SubagentError && error.code === 'UNAUTHORIZED') return undefined
      throw error
    }
    if (this.projection.stateOf(root.session).enabled !== true) return undefined
    return this.guardFor(root)
  }

  /** Enforce the root's wall-clock limit against the current time. */
  private assertWithinWallClock(root: Agent): void {
    const bound = this.guardFor(root)
    if (bound !== undefined) this.assertWallClock(bound)
  }

  /** Enforce one bound root's elapsed wall-clock time. */
  private assertWallClock(bound: Boundaries): void {
    bound.guard.assertWallClock(Math.max(0, Date.now() - bound.startedAt))
  }

  /**
   * Enforce one declared boundary against a prospective runtime value.
   * Call before mutating team state so a breach leaves no partial change.
   * @param caller - exact live Team root or descendant of the bounded team.
   * @param boundary - declared limit to check.
   * @param observed - prospective value after the attempted operation.
   * @throws TeamBoundaryError naming the boundary when observed exceeds its limit.
   */
  checkBoundary(caller: Agent, boundary: keyof TeamBoundaries, observed: number): void {
    const root = this.ctx.subagents.rootOf(caller)
    this.guardFor(root)?.guard.assert(boundary, observed)
  }

}

export default TeamService
