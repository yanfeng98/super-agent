# Agent Teams

[English](agent-team.md) | 中文

共享任务板、模型工具和 host 适配器共享的类型。[包 README](../../packages/team/agent-team/README.zh.md)负责协调语义；本页记录 [`packages/team/agent-team/src/types.ts`](../../packages/team/agent-team/src/types.ts) 中的持久化和客户端可见形式。

## 命名团队定义

命名团队定义固定成员种子与边界以便跨会话复用。可在**设置 → 集成能力 → 命名团队定义**中编辑（保存到 `agent-team` 设置命名空间，属于用户作用域），也可由 `$DSH_HOME/teams/{name}/config.json`（用户级）或 `<cwd>/.dsh/teams/{name}/config.json`（项目级）的 JSONC 文件提供。同名时优先级为项目文件 > 设置定义 > 用户文件。加载时校验每个键，并抛出 `TEAM_INVALID_DEFINITION` 指出有问题的键。Team 服务初始化时会校验所有可见定义，非法定义会在启动时失败并指出有问题的键。定义只向存活会话树 seed 成员，不授予成员权威。

运行时通过 `bindBoundaries` 把已校验定义的边界绑定到根会话；`checkBoundary`、任务板的 `maxParallel` 转换检查、`agent/pre-step` 的 `wallClockMs` 与 `maxTurnsPerMember` 检查，以及 `agent/inbox/admit` 的 `maxUnreadBytes` 检查都会抛出 `TeamBoundaryError`（`TEAM_BOUNDARY_LIMIT_REACHED`），其 `boundary` 字段指出被突破的边界。

```ts type-equiv
/** Scope that supplied a named team definition. */
type TeamDefinitionScope = 'user' | 'project'
```

```ts type-equiv
/**
 * One member seed declared by a named team definition.
 * A definition seeds members into the live tree; it is not a membership authority.
 */
interface TeamMemberSpec {
  /** Delegation category or agent kind used when seeding the member. */
  readonly category: string
  /** Provider id for the seeded model; required together with `model`. */
  readonly provider?: string
  /** Optional model selection for the seeded member; requires `provider`. */
  readonly model?: string
  /** Initial task brief handed to the seeded member. */
  readonly prompt: string
}
```

```ts type-equiv
/** Validated resource limits declared by a named team definition. All fields are optional. */
interface TeamBoundaries {
  /** Maximum number of live members. */
  readonly maxMembers?: number
  /** Maximum number of tasks worked at once. */
  readonly maxParallel?: number
  /** Maximum wall-clock duration in milliseconds. */
  readonly wallClockMs?: number
  /** Maximum turns allowed to one member. */
  readonly maxTurnsPerMember?: number
  /** Maximum serialized message size in bytes. */
  readonly maxMessageBytes?: number
  /** Maximum retained unread bytes for one member. */
  readonly maxUnreadBytes?: number
}
```

```ts type-equiv
/**
 * A validated named team definition: the member seeds and boundaries a Team-enabled root may select.
 * `name` is the directory name the definition was loaded from; `scope` records which scope won.
 */
interface NamedTeamDefinition {
  /** Definition name shared by both scopes. */
  readonly name: string
  /** Scope whose file was loaded. */
  readonly scope: TeamDefinitionScope
  /** Absolute path of the loaded JSONC file. */
  readonly sourcePath: string
  /** Ordered member seeds from the definition. */
  readonly members: readonly TeamMemberSpec[]
  /** Validated boundaries from the definition. */
  readonly boundaries: TeamBoundaries
}
```

```ts type-equiv
/** Absolute directories searched for named team definitions. */
interface TeamDefinitionRoots {
  /** User scope, normally `$DSH_HOME/teams`. */
  readonly user: string
  /** Project scope, normally `<cwd>/.dsh/teams`. */
  readonly project: string
}
```

## 生命周期与关闭握手

`team_create` 把命名定义绑定到存活的根会话，并通过现有 `subagent` 工具 seed 成员；存活会话树仍是唯一的成员权威。负责人只能在所有任务进入终态后发起关闭。存活的可继续子代理批准或拒绝；全部批准后，该树的 Team 模式回到关闭，任务与子代理保留。被拒或成员无响应时 Team 模式保持开启，负责人可以重新发起。定义绑定与握手状态以仅日志会话事件记录，并折叠进 `agentTeam` 投影。

```ts type-equiv
/** One member's rejection of a Team shutdown request. */
interface TeamShutdownRejection {
  /** Rejecting member's Session identity. */
  readonly memberId: SessionId
  /** Optional reason supplied by the rejecting member. */
  readonly reason?: string
}
```

```ts type-equiv
/** Cooperative shutdown handshake owned by one Team Lead log. */
interface TeamShutdownState {
  /** Identity of the current request; a new request supersedes earlier ones. */
  readonly requestId: string
  /** Live continuable descendants asked to approve at request time. */
  readonly memberIds: readonly SessionId[]
  /** Members who approved the current request. */
  readonly approvedIds: readonly SessionId[]
  /** First rejection of the current request, once present. */
  readonly rejected?: TeamShutdownRejection
}
```

```ts type-equiv
/** Input for binding a named definition to a Team-enabled root Session. */
interface CreateTeamRequest {
  /** Name of the definition to load and bind. */
  readonly name: string
  /** Project root used for project-scoped definitions; defaults to the process directory. */
  readonly cwd?: string
}
```

```ts type-equiv
/** Result of binding a named definition and seeding its members. */
interface TeamCreateResult {
  /** Resolved definition bound to the root Session. */
  readonly definition: NamedTeamDefinition
  /** Names of the members started through the existing subagent tool. */
  readonly seeded: readonly string[]
}
```

```ts type-equiv
/** Result of recording one Lead broadcast to the live Team tree. */
interface TeamBroadcastResult {
  /** Identity of the recorded broadcast event. */
  readonly broadcastId: string
  /** Live reachable members that received the message; the sender is excluded. */
  readonly targetIds: readonly SessionId[]
}
```

```ts type-equiv
/** Diagnostic view of one Team-enabled tree. */
interface TeamStatus {
  /** Whether Team mode is currently enabled for the tree. */
  readonly enabled: boolean
  /** Named definition bound by `team_create`, if any. */
  readonly definition?: NamedTeamDefinition
  /** Boundaries resolved from the bound definition; empty when none is bound. */
  readonly boundaries: TeamBoundaries
  /** Current shutdown handshake, if one has been requested. */
  readonly shutdown?: TeamShutdownState
  /** Total tasks on the board, including deleted tombstones. */
  readonly totalTasks: number
  /** Tasks still pending or in progress; zero is required before shutdown. */
  readonly nonTerminalTasks: number
}
```

## 身份与历史名册

`TeamId` 品牌化根 `SessionId`；`TeamTaskId` 使用 `task-<n>`。`TeamMessageId` 和名册记录为历史解码保留。subagent 运行时解析树，并发现任意深度的有效任务所有者；历史名册条目不授予权限。

```ts type-equiv
/** Historical roster value written by earlier Team builds on every teammate lifecycle change. */
interface TeamMemberSnapshot {
  readonly id: SessionId
  readonly name: string
  readonly description: string
  readonly provider: string
  readonly context: 'fresh' | 'fork'
  readonly phase: TeamMemberPhase
  readonly error?: string
}
```

历史记录保留其记录的 `provisioning`、`active` 或 `failed` 阶段。当前轮次活动属于普通 subagent 发现和 Session 状态，与任务完成相互独立。

## 消息与历史 mailbox

成员交换普通 [subagent 消息](subagent.zh.md)，保留真实发送方 Session id。任务变更不会结束收件箱等待、添加收件箱消息或启动空闲 agent。需要 agent 处理任务更新时，发送明确消息。下列历史邮箱类型保持可读；Team 绝不投递其待处理记录。

```ts type-equiv
/** One peer message recorded by the historical Team mailbox. */
interface TeamMessageSnapshot {
  readonly id: TeamMessageId
  readonly senderId: SessionId
  readonly senderName: string
  readonly targetId: SessionId
  readonly content: ContentBlock[]
}
```

历史 `team-message` source 保留旧消息 id 与发送者归属；客户端用它们展示消息标题和图标。

```ts type-equiv
/** Source recorded by a target Session for one historical Team mailbox delivery. */
interface TeamMessageSource {
  readonly kind: 'team-message'
  readonly teamId: TeamId
  readonly messageId: TeamMessageId
  readonly senderId: SessionId
  readonly senderName: string
}
```

## 共享任务 DAG

每条 task event 都存储完整快照。`revision` 是 compare-and-set 值，每次变更递增 1。`blockedBy` edge 必须指向未删除任务，并维持无环图。`writeScopes` 是规范化的提示性路径前缀，不是锁。

```ts type-equiv
/** Whole durable task snapshot; every mutation increments {@link revision}. */
interface TeamTaskSnapshot {
  readonly id: TeamTaskId
  readonly revision: number
  readonly subject: string
  readonly description: string
  readonly status: TeamTaskStatus
  readonly ownerId?: SessionId
  /** Immutable agent path captured at assignment; absent on unnamed historical owners. */
  readonly ownerName?: string
  readonly blockedBy: TeamTaskId[]
  readonly writeScopes: string[]
}
```

`pending` 表示未开始或已释放，`in_progress` 携带负责人，`completed` 满足依赖，`deleted` 是保留的墓碑记录。视图提供 `ownerId`、就绪性和写入范围重叠提示，不改变持久快照。

<a id="web-projection"></a>

## Web 投影

`agentTeam.enabled` 提供根 Session 保存的选择。显式选择模式或因 `defaultEnabled` 在初始化时开启 Team 模式，都会写入 `team/mode`。历史任务在显式选择前视为开启。仅根可调用 `setEnabled`；后代共享该模式。Web 菜单通过 `remote.agentTeams.setEnabled` 调用同一方法，Gateway 将根 Session id 解析为其存活 Agent。[菜单](../../packages/client/ui-agent-team/README.zh.md#use-this-package)另行保存新根会话的默认值。模式写入先立即生效，再等待刷盘。Team 工具提供方依据已记录的选择更新整棵树的工具；提示词提供方在求值时读取选择。任务修改在排队操作开始时检查当前模式；已获准的修改可继续完成。模式变更不会结束收件箱等待。刷盘失败时已追加的选择仍然生效；重试相同选择会再次刷盘，不重复追加事件。

根 Session 通过 `SessionProjectionMap.agentTeam` 发布未删除任务视图。`failure` 在最后有效状态旁报告被拒绝的持久化任务或模式记录。历史名册与邮箱记录不参与投影。视图以 Session id 标识每个负责人；任务面板和任务工具显示负责人的 agent 名称，负责人没有名称时显示其 Session id。

```ts type-equiv
/** Runtime-enriched task view returned to tools and hosts. */
interface TeamTaskView {
  readonly id: TeamTaskId
  readonly revision: number
  readonly subject: string
  readonly description: string
  readonly status: TeamTaskStatus
  readonly blockedBy: TeamTaskId[]
  readonly writeScopes: string[]
  readonly ownerId?: SessionId
  /** Immutable agent path captured at assignment; absent on unnamed historical owners. */
  readonly ownerName?: string
  readonly ready: boolean
  readonly writeScopeWarnings: string[]
}
```

```ts type-equiv
/**
 * Durable Team state published to browser clients through the Lead Session's
 * `agentTeam` projection. `failure` names the first rejected persisted Team
 * record; tasks then stay at the last valid state.
 */
interface TeamProjection {
  readonly enabled: boolean
  readonly tasks: TeamTaskView[]
  readonly failure?: string
}
```

## 回放

`agentTeam` 投影按 `TeamId` 重放任务记录，并重放 Session 自身的模式选择。subagent 发现负责当前树成员关系，不将继承目录作为权限来源。Session 事件的 `seq` 和 `time` 负责排序和时间。已提交的持久化代次保持不变。[包 README](../../packages/team/agent-team/README.zh.md)定义任务操作和限制。

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.zh.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

<a id="ctxagentteams--teamservice"></a>

### `ctx.agentTeams` — `TeamService`

Agent Teams service backed by the exact live Lead Session log.

```ts cordis-catalog
/**
 * Read the Team selection shared by the caller's subagent tree.
 * @param caller - exact live root or descendant.
 * @returns whether Team tools and guidance are enabled.
 */
isEnabled(caller: Agent): boolean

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
@Remote async setEnabled(agent: Agent, enabled: boolean, signal?: AbortSignal): Promise<void>

/**
 * Create one unowned pending task in the Team Lead log.
 * @param caller - exact live Team member creating the task.
 * @param request - task text, blockers, and advisory write scopes.
 * @param signal - cancellation before the task event is appended; omitted means no cancellation.
 * @returns the revision-one task view.
 * @throws TEAM_TASK_PERSISTENCE_UNCONFIRMED when the task is visible but durability is unknown; read it before retrying.
 */
async createTask(caller: Agent, request: CreateTeamTaskRequest, signal?: AbortSignal): Promise<TeamTaskView>

/**
 * Return one task, including a deleted tombstone.
 * @param caller - exact live Team member reading the task.
 * @param id - Team-local task identity.
 * @returns the latest task value and derived readiness diagnostics.
 */
getTask(caller: Agent, id: TeamTaskId): TeamTaskView

/**
 * List current non-deleted tasks in numeric creation order.
 * @param caller - exact live Team member reading the board.
 * @returns detached current task views.
 */
listTasks(caller: Agent): TeamTaskView[]

/**
 * Compare-and-set one authorized task transition.
 * @param caller - exact live Team member authorizing the mutation.
 * @param request - task identity, expected revision, action, and action fields.
 * @param signal - cancellation before the task event is appended; omitted means no cancellation.
 * @returns the committed next task revision.
 * @throws TEAM_TASK_PERSISTENCE_UNCONFIRMED when the task is visible but durability is unknown; read it before retrying.
 */
async updateTask(caller: Agent, request: UpdateTeamTaskRequest, signal?: AbortSignal): Promise<TeamTaskView>

/**
 * Resolve one named team definition, preferring the project scope over the user scope.
 * @param name - definition name.
 * @param cwd - project root for project-scoped definitions; defaults to the process directory.
 * @returns the resolved member seeds and boundaries, or undefined when neither scope has the definition.
 * @throws TEAM_INVALID_DEFINITION naming the offending key when the winning file is malformed.
 */
async getDefinition(name: string, cwd: string = process.cwd()): Promise<NamedTeamDefinition | undefined>

/**
 * List all named definitions visible from a project root, with project scope winning duplicates.
 * @param cwd - project root for project-scoped definitions; defaults to the process directory.
 * @returns definitions sorted by name, each with resolved member seeds and boundaries.
 * @throws TEAM_INVALID_DEFINITION naming the offending key when any winning file is malformed.
 */
async listDefinitions(cwd: string = process.cwd()): Promise<NamedTeamDefinition[]>

/**
 * Bind one named definition to the live root Session and seed its members through the subagent tool.
 * @param caller - exact live Team Lead.
 * @param request - definition name and optional project root for project-scoped definitions.
 * @param signal - cancellation checked before appending and passed to member seeding.
 * @returns the bound definition and seeded member names. A failed seed leaves the binding visible;
 * retrying binds it again and seeds again.
 * @throws TEAM_DEFINITION_NOT_FOUND, TEAM_SEED_TOOL_UNAVAILABLE, TEAM_SEED_FAILED, or TEAM_PERSISTENCE_UNCONFIRMED.
 */
async createTeam(caller: Agent, request: CreateTeamRequest, signal?: AbortSignal): Promise<TeamCreateResult>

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
async broadcast(caller: Agent, message: string, signal?: AbortSignal): Promise<TeamBroadcastResult>

/**
 * Request a cooperative shutdown after every task has reached a terminal state.
 * A new request supersedes any pending or rejected request. With no live members,
 * Team mode returns to off immediately.
 * @param caller - exact live Team Lead.
 * @param signal - cancellation checked before appending the request.
 * @returns the resulting Team status.
 * @throws TEAM_TASKS_NOT_TERMINAL, TEAM_PERSISTENCE_UNCONFIRMED, or TEAM_NOT_ENABLED.
 */
async requestShutdown(caller: Agent, signal?: AbortSignal): Promise<TeamStatus>

/**
 * Approve the active shutdown request on behalf of one live Team member.
 * @param caller - exact live Team member included in the request.
 * @param requestId - optional request identity; rejects a superseded request.
 * @param signal - cancellation checked before appending the approval.
 * @returns the resulting Team status; Team mode turns off on full approval.
 * @throws TEAM_TASKS_NOT_TERMINAL, TEAM_SHUTDOWN_NOT_PENDING, TEAM_SHUTDOWN_STALE_REQUEST, or TEAM_MEMBER_REQUIRED.
 */
async approveShutdown(caller: Agent, requestId?: string, signal?: AbortSignal): Promise<TeamStatus>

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
async rejectShutdown(caller: Agent, reason?: string, requestId?: string, signal?: AbortSignal): Promise<TeamStatus>

/**
 * Report whether the tree is active, its bound definition and boundaries, handshake state, and task counts.
 * @param caller - exact live root or descendant.
 * @returns detached diagnostics derived from the Lead log.
 */
teamStatus(caller: Agent): TeamStatus

/**
 * Bind a validated definition's boundaries to the caller's Team root.
 * A later call replaces the previous limits for that root.
 * @param agent - exact live root whose team receives the limits.
 * @param boundaries - validated limits from a named team definition.
 * @throws TEAM_LEAD_REQUIRED when called by a descendant.
 */
bindBoundaries(agent: Agent, boundaries: TeamBoundaries): void

/**
 * Enforce one declared boundary against a prospective runtime value.
 * Call before mutating team state so a breach leaves no partial change.
 * @param caller - exact live Team root or descendant of the bounded team.
 * @param boundary - declared limit to check.
 * @param observed - prospective value after the attempted operation.
 * @throws TeamBoundaryError naming the boundary when observed exceeds its limit.
 */
checkBoundary(caller: Agent, boundary: keyof TeamBoundaries, observed: number): void
```

Types: [Agent](core.zh.md)

Source: [`packages/team/agent-team/src/index.ts`](../../packages/team/agent-team/src/index.ts)
<!-- END GENERATED cordis-surface -->
