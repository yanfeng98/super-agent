# Agent Teams

English | [中文](agent-team.zh.md)

Types shared by the shared task board, model tools, and host adapters. The [package README](../../packages/team/agent-team/README.md) owns coordination semantics; this page records durable and client-visible forms from [`packages/team/agent-team/src/types.ts`](../../packages/team/agent-team/src/types.ts).

## Named team definitions

A named team definition fixes member seeds and boundaries for reuse across sessions. Definitions can be edited in **Settings → Integrated capabilities → Named team definitions** (saved in the `agent-team` settings namespace as user-scoped definitions), or supplied as JSONC files at `$DSH_HOME/teams/{name}/config.json` (user scope) and `<cwd>/.dsh/teams/{name}/config.json` (project scope). On a name clash, priority is project file > settings definition > user file. Every key is validated at load and raises `TEAM_INVALID_DEFINITION` naming the offending key. Every visible definition is validated during Team service initialization, so an invalid one fails startup with the offending key stated. A definition seeds members into the live tree without granting membership authority.

Runtime enforcement binds a validated definition's limits to the root with `bindBoundaries`. `checkBoundary`, the task board's `maxParallel` transition check, the `agent/pre-step` checks for `wallClockMs` and `maxTurnsPerMember`, and the `agent/inbox/admit` check for `maxUnreadBytes` throw `TeamBoundaryError` (`TEAM_BOUNDARY_LIMIT_REACHED`) with a `boundary` field naming the breached limit.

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

## Lifecycle and shutdown handshake

`team_create` binds a named definition to the live root Session and seeds its members through the existing `subagent` tool; the live tree remains the only membership authority. Shutdown is requested by the Lead only after every task is terminal. Live continuable descendants approve or reject; full approval returns the tree's Team mode to off while retaining tasks and subagents. A rejection or a non-responsive member leaves Team mode on so the Lead can request shutdown again. Definition binding and handshake state are recorded as log-only session events and folded into the `agentTeam` projection.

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

## Identity and historical roster

`TeamId` brands the root `SessionId`; `TeamTaskId` uses `task-<n>`. `TeamMessageId` and roster records remain for historical decoding. The subagent runtime resolves the tree and discovers eligible task owners at arbitrary depth; historical roster entries grant no authority.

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

Historical records retain their recorded `provisioning`, `active`, or `failed` phase. Current turn activity belongs to ordinary subagent discovery and Session status, independently of task completion.

## Messages and historical mailbox

Members exchange ordinary [subagent messages](subagent.md), retaining the real sender Session id. Task changes do not end inbox waits, add inbox messages, or start idle agents. Send an explicit message when an agent needs to act on a task update. The following historical mailbox types remain readable; Team never delivers their pending records.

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

Historical `team-message` sources retain the old message id and sender attribution; the client uses them for the message title and icon.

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

## Shared task DAG

Every task event stores a complete snapshot. `revision` is the compare-and-set value and increments by one per mutation. `blockedBy` edges must name non-deleted tasks and keep the graph acyclic. `writeScopes` are normalized advisory path prefixes rather than locks.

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

`pending` is unstarted or released, `in_progress` carries an owner, `completed` satisfies blockers, and `deleted` is a retained tombstone. Views expose `ownerId`, readiness, and advisory write-scope overlap without changing the durable snapshot.

<a id="web-projection"></a>

## Web projection

`agentTeam.enabled` exposes the root Session’s saved selection. The `team/mode` event records explicit selections and any initial activation from `defaultEnabled`. Historical tasks imply enabled until an explicit selection. Only the root can call `setEnabled`; descendants share that mode. The Web menu calls the same method through `remote.agentTeams.setEnabled`, with the root Session id resolved to its live Agent by the Gateway. The [menu](../../packages/client/ui-agent-team/README.md#use-this-package) saves the default for new roots separately. Mode writes take effect before awaiting persistence. The Team tool provider updates the tree's tools from the logged selection; prompt providers read the selection when evaluated. Task mutations check the current mode when their queued operation starts; admitted mutations may finish. Mode changes do not end inbox waits. A failed flush leaves the appended selection active; retrying the same selection flushes it without a duplicate event.

The root Session publishes non-deleted task views through `SessionProjectionMap.agentTeam`. `failure` reports a rejected persisted task or mode record beside the last valid state. Historical roster and mailbox records are not projected. Views identify every owner by its Session id; the task panel and task tools display the owner's agent name, or the Session id when the owner has no name.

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

## Replay

The `agentTeam` projection replays task records selected by `TeamId` and the Session’s own mode selections. Subagent discovery owns current tree membership and ignores inherited catalog authority. Session event `seq` and `time` own ordering and timing. Committed durable generations are preserved. The [package README](../../packages/team/agent-team/README.md) defines task operations and limits.

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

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

Types: [Agent](core.md)

Source: [`packages/team/agent-team/src/index.ts`](../../packages/team/agent-team/src/index.ts)
<!-- END GENERATED cordis-surface -->
