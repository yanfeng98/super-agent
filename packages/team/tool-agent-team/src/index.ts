/** Task-board tools and guidance added for Agents whose subagent tree runs in Team mode. */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { SubagentError } from '@deepseek-ai/dsh-subagent'
import type { NamedTeamDefinition, TeamStatus, TeamTaskId, TeamTaskView } from '@deepseek-ai/dsh-agent-team'
import { defineTool, ToolArgsError, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools'
import { AgentToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'
import type { InferValue, ValueSchemaSpec } from '@deepseek-ai/dsh-tools'
import { brandString } from '@deepseek-ai/dsh-brand'

/** Cordis plugin name. */
export const name = 'tool-agent-team'
/** Services required by the Team tool plugin. */
export const inject = ['agentTeams', 'subagents', 'tools', 'systemPrompt', 'agents']

/** The Team tool plugin takes no configuration. */
export type Config = Record<never, never>

/** Loader schema for the opt-in Team tool plugin. */
export const Config: z<Config> = z.object({})

/** Configuration keys removed when Team reused subagent creation and messaging. */
const REMOVED_CONFIG_KEYS = ['interrupt', 'freshProvider', 'forkProvider'] as const

/** Model-facing collaboration guidance shared by Lead and teammates. */
const TEAM_POLICY = `Agent Teams is available in this session.

The Team Lead and all teammates share the same working directory and filesystem. Edits are immediately visible to every member. Split write work into disjoint scopes, record expected write scopes on shared tasks, and use task dependencies when work must be ordered. Write-scope overlap is advisory, not a lock.

Use the names returned by subagent, subagent_fork, or list_agents as owner when assigning or filtering shared tasks. The root can reassign tasks to itself or any continuable descendant; other agents claim ready tasks themselves. Shared-task workflow is list, get, claim with the current revision, perform the work, then complete. Task readiness never starts an owner. The root agent must wait for required teammates before giving the final answer.

Task changes do not end wait_agent calls, add inbox messages, or start idle agents. Use send_message when another agent needs to act on a task.

Create teammates with subagent and subagent_fork. Use the team_* tools for shared tasks and the team lifecycle; there is no delegate_task-style substitute for team membership, tasks, or shutdown.

When every shared task is terminal, the Lead runs the shutdown sequence: call team_shutdown_request, then each live teammate approves with team_approve_shutdown or rejects with team_reject_shutdown. Full approval turns Team mode off while tasks and subagents stay; a rejection or a non-responsive teammate leaves Team mode on so the Lead can request again.

This policy is coordination guidance, not a confinement gate. The runtime enforces Team authority and tool availability.`

/** One shared task, matching the public `TeamTaskView`. */
const TASK_VIEW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string', required: true },
    revision: { type: 'integer', required: true },
    subject: { type: 'string', required: true },
    description: { type: 'string', required: true },
    status: { type: 'string', required: true, enum: ['pending', 'in_progress', 'completed', 'deleted'] },
    owner: { type: 'string' },
    blockedBy: { type: 'array', required: true, items: { type: 'string' } },
    writeScopes: { type: 'array', required: true, items: { type: 'string' } },
    ready: { type: 'boolean', required: true },
    writeScopeWarnings: { type: 'array', required: true, items: { type: 'string' } },
  },
} as const

const TASK_LIST_VALUE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    tasks: { type: 'array', required: true, items: TASK_VIEW_SCHEMA },
    nextCursor: { type: 'integer' },
  },
} as const

const BOUNDARIES_SCHEMA = {
  type: 'object',
  required: true,
  additionalProperties: false,
  properties: {
    maxMembers: { type: 'integer' },
    maxParallel: { type: 'integer' },
    wallClockMs: { type: 'integer' },
    maxTurnsPerMember: { type: 'integer' },
    maxMessageBytes: { type: 'integer' },
    maxUnreadBytes: { type: 'integer' },
  },
} as const

const DEFINITION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    name: { type: 'string', required: true },
    scope: { type: 'string', required: true, enum: ['user', 'project'] },
    sourcePath: { type: 'string', required: true },
    members: {
      type: 'array',
      required: true,
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          category: { type: 'string', required: true },
          provider: { type: 'string' },
          model: { type: 'string' },
          prompt: { type: 'string', required: true },
        },
      },
    },
    boundaries: BOUNDARIES_SCHEMA,
  },
} as const

const CREATE_RESULT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    definition: { ...DEFINITION_SCHEMA, required: true },
    seeded: { type: 'array', required: true, items: { type: 'string' } },
  },
} as const

const SHUTDOWN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    requestId: { type: 'string', required: true },
    members: { type: 'array', required: true, items: { type: 'string' } },
    approved: { type: 'array', required: true, items: { type: 'string' } },
    rejected: {
      type: 'object',
      additionalProperties: false,
      properties: {
        member: { type: 'string', required: true },
        reason: { type: 'string' },
      },
    },
  },
} as const

const STATUS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    enabled: { type: 'boolean', required: true },
    definition: DEFINITION_SCHEMA,
    boundaries: BOUNDARIES_SCHEMA,
    shutdown: SHUTDOWN_SCHEMA,
    totalTasks: { type: 'integer', required: true },
    nonTerminalTasks: { type: 'integer', required: true },
  },
} as const

const LIST_RESULT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    definitions: { type: 'array', required: true, items: DEFINITION_SCHEMA },
  },
} as const

const BROADCAST_RESULT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    broadcastId: { type: 'string', required: true },
    recipients: { type: 'array', required: true, items: { type: 'string' } },
  },
} as const

/**
 * Declare one canonical output schema with compact model-facing JSON. Every
 * Team result is a fixed record, so the declared schema is what makes the
 * compiler check `execute` against the value the model is promised.
 * @param schema - canonical value schema for one tool.
 * @returns the `output` declaration accepted by {@link defineTool}.
 */
function jsonOutput<const S extends ValueSchemaSpec>(schema: S): {
  schema: S
  render: (args: unknown, value: InferValue<S>) => [{ type: 'text'; text: string }]
} {
  return {
    schema,
    render: (_args: unknown, value: InferValue<S>) => [{ type: 'text', text: JSON.stringify(value) }],
  }
}

/** One task as the model sees it: the owner's Session id is replaced by its agent name. */
type NamedTaskView = Omit<TeamTaskView, 'ownerId' | 'ownerName'> & { readonly owner?: string }

/** Copy one bound definition into the mutable model-facing schema value. */
function definitionView(definition: NamedTeamDefinition): InferValue<typeof DEFINITION_SCHEMA> {
  return {
    name: definition.name,
    scope: definition.scope,
    sourcePath: definition.sourcePath,
    members: definition.members.map(member => ({
      category: member.category,
      ...member.provider === undefined ? {} : { provider: member.provider },
      ...member.model === undefined ? {} : { model: member.model },
      prompt: member.prompt,
    })),
    boundaries: { ...definition.boundaries },
  }
}

/** Names of the Team tools added for Agents in Team mode. */
const TEAM_TOOL_NAMES: readonly string[] = [
  'team_create',
  'team_broadcast',
  'team_shutdown_request',
  'team_approve_shutdown',
  'team_reject_shutdown',
  'team_status',
  'team_list',
  'team_task_create',
  'team_task_list',
  'team_task_get',
  'team_task_update',
]

/** Recover the caller of a Team tool; only an Agent-less direct batch lacks one. */
function callingAgent(agent: Agent | undefined, toolName: string): Agent {
  if (agent === undefined) throw new ToolContextUnavailableError(`${toolName} requires a calling Agent`)
  return agent
}

/**
 * Register Team tools and guidance selected by each caller's root Session mode. The tools are
 * added for a root and its live descendants when the root Session's mode turns on, for a child
 * when it joins an enabled tree, and on creation or resume; they are removed when the mode turns
 * off or a child loses its live root. A failure to read the mode, other than a child without a
 * live root, fails the Agent's creation.
 * @param ctx - context carrying Team, subagent, tool, and system prompt services.
 * @param config - the empty plugin configuration; removed keys fail at load.
 */
export function apply(ctx: Context, config: Config = {}): void {
  for (const key of REMOVED_CONFIG_KEYS) {
    if (Object.hasOwn(config, key)) {
      throw new Error(`tool-agent-team: ${key} is no longer supported; create teammates with a subagent tool`)
    }
  }
  const withOwnerName = ({ ownerId, ownerName, ...task }: TeamTaskView): NamedTaskView =>
    ownerId === undefined ? task : { ...task, owner: ownerName ?? ownerId }
  const descendantNames = async (root: Agent): Promise<Map<SessionId, string>> => {
    const names = new Map<SessionId, string>()
    for (const entry of await ctx.subagents.listDescendants(root.id)) {
      if (entry.kind === 'child' && entry.path !== undefined) names.set(entry.id, entry.path)
    }
    return names
  }
  const statusView = async (caller: Agent, status: TeamStatus): Promise<InferValue<typeof STATUS_SCHEMA>> => {
    const base: InferValue<typeof STATUS_SCHEMA> = {
      enabled: status.enabled,
      ...status.definition === undefined ? {} : { definition: definitionView(status.definition) },
      boundaries: { ...status.boundaries },
      totalTasks: status.totalTasks,
      nonTerminalTasks: status.nonTerminalTasks,
    }
    if (status.shutdown === undefined) return base
    const names = await descendantNames(ctx.subagents.rootOf(caller))
    const label = (id: SessionId): string => names.get(id) ?? id
    return {
      ...base,
      shutdown: {
        requestId: status.shutdown.requestId,
        members: status.shutdown.memberIds.map(label),
        approved: status.shutdown.approvedIds.map(label),
        ...status.shutdown.rejected === undefined ? {} : {
          rejected: {
            member: label(status.shutdown.rejected.memberId),
            ...status.shutdown.rejected.reason === undefined ? {} : { reason: status.shutdown.rejected.reason },
          },
        },
      },
    }
  }
  const enabled = (agent: Agent | undefined): boolean => {
    if (agent === undefined) return false
    try {
      return ctx.agentTeams.isEnabled(agent)
    } catch (error: unknown) {
      if (!(error instanceof SubagentError) || error.code !== 'UNAUTHORIZED') throw error
      // An independently resumed child has no active root to supply Team mode.
      return false
    }
  }
  const tools = new AgentToolRegistry()
  const sync = (agent: Agent): void => { tools.set(agent, enabled(agent) ? TEAM_TOOL_NAMES : []) }
  const syncAll = (): void => { for (const agent of ctx.agents.list()) sync(agent) }
  ctx.on('agent/created', ({ agent }) => { sync(agent) })
  ctx.on('subagent/start', ({ id }) => {
    const child = ctx.agents.get(id)
    if (child !== undefined) sync(child)
  })
  // A root mode change reaches every descendant; a disposed root leaves its children without Team mode.
  ctx.on('session/event', (_session, event) => { if (event.type === 'team/mode') syncAll() }, { global: true })
  ctx.on('agent/disposed', syncAll)
  ctx.systemPrompt.section({
    name: 'team:policy',
    retirement: 'The shared task board is no longer available. Its instructions no longer apply.',
    order: ctx.systemPrompt.getSectionOrder('TEAM_POLICY'),
    text: ({ agent }) => enabled(agent) ? TEAM_POLICY : '',
  })
  ctx.effect(() => tools.register(defineTool({
    name: 'team_task_create',
    host: 'independent',
    description: 'Create one unowned pending task on the shared Team task board.',
    parameters: {
      subject: { type: 'string', required: true, description: 'Concise task title.' },
      description: { type: 'string', required: true, description: 'Complete task details and acceptance criteria.' },
      blocked_by: { type: 'array', items: { type: 'string' }, description: 'Task ids that must complete first.' },
      write_scopes: {
        type: 'array',
        items: { type: 'string' },
        description: 'Advisory file or directory prefixes relative to the workspace root; no absolute paths or ".." segments. Omit or pass [] if no workspace files will be modified.',
      },
    },
    output: jsonOutput(TASK_VIEW_SCHEMA),
    async execute(args, exec) {
      const caller = callingAgent(exec.agent, 'team_task_create')
      const task = await ctx.agentTeams.createTask(caller, {
        subject: args.subject,
        description: args.description,
        ...args.blocked_by === undefined ? {} : { blockedBy: args.blocked_by.map(brandString<TeamTaskId>) },
        ...args.write_scopes === undefined ? {} : { writeScopes: args.write_scopes },
      }, exec.signal)
      return withOwnerName(task)
    },
  })), 'tool-agent-team.team_task_create')

  ctx.effect(() => tools.register(defineTool({
    name: 'team_task_list',
    host: 'independent',
    description: 'List shared tasks, including readiness, owner, revision, blockers, and write-scope warnings.',
    parameters: {
      status: {
        type: 'string',
        enum: ['pending', 'in_progress', 'completed'],
        description: 'Optional exact status filter.',
      },
      owner: { type: 'string', description: 'Optional owner agent name filter; cannot be combined with unowned.' },
      unowned: { type: 'boolean', description: 'Filter tasks by whether they have no owner; cannot be combined with owner.' },
      ready: { type: 'boolean', description: 'Optional readiness filter.' },
      cursor: { type: 'integer', description: 'Zero-based result offset. Defaults to 0.' },
      limit: { type: 'integer', description: 'Number of rows, 1 through 100. Defaults to 50.' },
    },
    output: jsonOutput(TASK_LIST_VALUE_SCHEMA),
    // Board reads project the Team Lead journal without appending to it.
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const cursor = args.cursor ?? 0
      const limit = args.limit ?? 50
      if (!Number.isSafeInteger(cursor) || cursor < 0) throw new ToolArgsError(['cursor must be a non-negative safe integer'])
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new ToolArgsError(['limit must be an integer from 1 through 100'])
      const caller = callingAgent(exec.agent, 'team_task_list')
      if (args.owner !== undefined && args.unowned !== undefined) throw new ToolArgsError(['owner and unowned filters cannot be combined'])
      const owner = args.owner === undefined
        ? undefined
        : await ctx.subagents.resolveName(caller, args.owner, exec.signal)
      const filtered = ctx.agentTeams.listTasks(caller).filter(task =>
        (args.status === undefined || task.status === args.status)
        && (owner === undefined || task.ownerId === owner)
        && (args.unowned === undefined || (task.ownerId === undefined) === args.unowned)
        && (args.ready === undefined || task.ready === args.ready))
      const page = filtered.slice(cursor, cursor + limit)
      return {
        tasks: page.map(withOwnerName),
        ...(cursor + limit < filtered.length ? { nextCursor: cursor + limit } : {}),
      }
    },
  })), 'tool-agent-team.team_task_list')

  ctx.effect(() => tools.register(defineTool({
    name: 'team_task_get',
    host: 'independent',
    description: 'Read the complete latest value of one shared task before changing or executing it.',
    parameters: {
      task_id: { type: 'string', required: true, description: 'Shared task id.' },
    },
    output: jsonOutput(TASK_VIEW_SCHEMA),
    // Board reads project the Team Lead journal without appending to it.
    isConcurrencySafe: () => true,
    execute(args, exec) {
      const caller = callingAgent(exec.agent, 'team_task_get')
      const task = ctx.agentTeams.getTask(caller, brandString<TeamTaskId>(args.task_id))
      return Promise.resolve(withOwnerName(task))
    },
  })), 'tool-agent-team.team_task_get')

  ctx.effect(() => tools.register(defineTool({
    name: 'team_task_update',
    host: 'independent',
    description: 'Compare-and-set a shared task action using the latest revision from team_task_get or team_task_list.',
    parameters: {
      task_id: { type: 'string', required: true, description: 'Shared task id.' },
      expected_revision: { type: 'integer', required: true, description: 'Current task revision used as the CAS precondition.' },
      action: {
        type: 'string',
        required: true,
        enum: ['claim', 'release', 'edit', 'set_dependencies', 'complete', 'reopen', 'reassign', 'delete'],
        description: 'Task transition to apply.',
      },
      subject: { type: 'string', description: 'Replacement title for edit.' },
      description: { type: 'string', description: 'Replacement details for edit.' },
      blocked_by: { type: 'array', items: { type: 'string' }, description: 'Complete blocker list for set_dependencies.' },
      write_scopes: { type: 'array', items: { type: 'string' }, description: 'Replacement workspace-relative write scopes for edit. Omit to keep current scopes; [] clears them.' },
      owner: { type: 'string', description: 'Agent name of the root or any continuable descendant for root-only reassign; omit to unassign.' },
    },
    output: jsonOutput(TASK_VIEW_SCHEMA),
    async execute(args, exec) {
      const caller = callingAgent(exec.agent, 'team_task_update')
      const taskId = brandString<TeamTaskId>(args.task_id)
      const task = await ctx.agentTeams.updateTask(caller, {
        taskId,
        expectedRevision: args.expected_revision,
        action: args.action,
        ...args.subject === undefined ? {} : { subject: args.subject },
        ...args.description === undefined ? {} : { description: args.description },
        ...args.blocked_by === undefined ? {} : { blockedBy: args.blocked_by.map(brandString<TeamTaskId>) },
        ...args.write_scopes === undefined ? {} : { writeScopes: args.write_scopes },
        ...args.owner === undefined ? {} : { owner: await ctx.subagents.resolveName(caller, args.owner, exec.signal) },
      }, exec.signal)
      return withOwnerName(task)
    },
  })), 'tool-agent-team.team_task_update')
  ctx.effect(() => tools.register(defineTool({
    name: 'team_create',
    host: 'independent',
    description: 'Bind a named team definition to this Team-enabled root and seed its members through the subagent tool.',
    parameters: {
      name: { type: 'string', required: true, description: 'Name of the named team definition to bind.' },
    },
    output: jsonOutput(CREATE_RESULT_SCHEMA),
    async execute(args, exec) {
      const caller = callingAgent(exec.agent, 'team_create')
      const cwd = caller.session.header.cwd
      const created = await ctx.agentTeams.createTeam(caller, {
        name: args.name,
        ...cwd === undefined ? {} : { cwd },
      }, exec.signal)
      return {
        definition: definitionView(created.definition),
        seeded: [...created.seeded],
      }
    },
  })), 'tool-agent-team.team_create')

  ctx.effect(() => tools.register(defineTool({
    name: 'team_broadcast',
    host: 'independent',
    description: 'Send one message to every live, reachable teammate at once, excluding the sender. Returns without waiting for responses.',
    parameters: {
      message: { type: 'string', required: true, description: 'Message delivered to every reachable teammate.' },
    },
    output: jsonOutput(BROADCAST_RESULT_SCHEMA),
    async execute(args, exec) {
      const caller = callingAgent(exec.agent, 'team_broadcast')
      const result = await ctx.agentTeams.broadcast(caller, args.message, exec.signal)
      const names = await descendantNames(ctx.subagents.rootOf(caller))
      return {
        broadcastId: result.broadcastId,
        recipients: result.targetIds.map(id => names.get(id) ?? id),
      }
    },
  })), 'tool-agent-team.team_broadcast')

  ctx.effect(() => tools.register(defineTool({
    name: 'team_shutdown_request',
    host: 'independent',
    description: 'Start a cooperative shutdown handshake after all shared tasks are terminal.',
    parameters: {},
    output: jsonOutput(STATUS_SCHEMA),
    async execute(_args, exec) {
      const caller = callingAgent(exec.agent, 'team_shutdown_request')
      return await statusView(caller, await ctx.agentTeams.requestShutdown(caller, exec.signal))
    },
  })), 'tool-agent-team.team_shutdown_request')

  ctx.effect(() => tools.register(defineTool({
    name: 'team_approve_shutdown',
    host: 'independent',
    description: 'Approve the active Team shutdown request on behalf of the calling member.',
    parameters: {
      request_id: { type: 'string', description: 'Optional shutdown request id; omit to approve the current request.' },
    },
    output: jsonOutput(STATUS_SCHEMA),
    async execute(args, exec) {
      const caller = callingAgent(exec.agent, 'team_approve_shutdown')
      return await statusView(caller, await ctx.agentTeams.approveShutdown(caller, args.request_id, exec.signal))
    },
  })), 'tool-agent-team.team_approve_shutdown')

  ctx.effect(() => tools.register(defineTool({
    name: 'team_reject_shutdown',
    host: 'independent',
    description: 'Reject the active Team shutdown request on behalf of the calling member; Team mode stays on.',
    parameters: {
      request_id: { type: 'string', description: 'Optional shutdown request id; omit to reject the current request.' },
      reason: { type: 'string', description: 'Optional explanation of the rejection.' },
    },
    output: jsonOutput(STATUS_SCHEMA),
    async execute(args, exec) {
      const caller = callingAgent(exec.agent, 'team_reject_shutdown')
      return await statusView(caller, await ctx.agentTeams.rejectShutdown(caller, args.reason, args.request_id, exec.signal))
    },
  })), 'tool-agent-team.team_reject_shutdown')

  ctx.effect(() => tools.register(defineTool({
    name: 'team_status',
    host: 'independent',
    description: 'Report whether this Team is active, its bound definition, shutdown handshake, and task counts.',
    parameters: {},
    output: jsonOutput(STATUS_SCHEMA),
    isConcurrencySafe: () => true,
    async execute(_args, exec) {
      const caller = callingAgent(exec.agent, 'team_status')
      return await statusView(caller, ctx.agentTeams.teamStatus(caller))
    },
  })), 'tool-agent-team.team_status')

  ctx.effect(() => tools.register(defineTool({
    name: 'team_list',
    host: 'independent',
    description: 'List the named team definitions available from the user and project scopes.',
    parameters: {},
    output: jsonOutput(LIST_RESULT_SCHEMA),
    isConcurrencySafe: () => true,
    async execute(_args, exec) {
      const caller = callingAgent(exec.agent, 'team_list')
      return { definitions: (await ctx.agentTeams.listDefinitions(caller.session.header.cwd)).map(definitionView) }
    },
  })), 'tool-agent-team.team_list')

  // Including after registration lets a name conflict fail this plugin at load.
  ctx.tools.include(tools)
  // Agents created before this plugin loaded receive no creation event.
  syncAll()
}
