/** Public Agent Teams identities, durable records, and service request values. */

import type { Volatile } from '@deepseek-ai/cordis'
import type { Branded } from '@deepseek-ai/dsh-brand'
import type { ContentBlock } from '@deepseek-ai/dsh-llm/types'
import type { SessionId } from '@deepseek-ai/dsh-session/types'

/** Identifies the implicit team rooted at one top-level Session. */
export type TeamId = Branded<'TeamId'>

/**
 * Brand one root Session identity as its implicit Team identity.
 * @param id - Root Session identity.
 * @returns the same string branded as a Team identity.
 */
export function TeamId(id: SessionId | string): TeamId {
  return id as TeamId
}

/** Stable identifier for one task in a Team. */
export type TeamTaskId = Branded<'TeamTaskId'>

/**
 * Brand a validated task id.
 * @param id - Team-local task identity.
 * @returns the same string branded as a Team task identity.
 */
export function TeamTaskId(id: string): TeamTaskId {
  return id as TeamTaskId
}

/** Stable identifier for one durable peer message. */
export type TeamMessageId = Branded<'TeamMessageId'>

/**
 * Brand a generated peer-message id.
 * @param id - Durable mailbox message identity.
 * @returns the same string branded as a Team message identity.
 */
export function TeamMessageId(id: string): TeamMessageId {
  return id as TeamMessageId
}

/**
 * Teammate lifecycle. Continuable children of the Lead are always `active`;
 * `provisioning` and `failed` appear only in historical roster records.
 */
export type TeamMemberPhase = 'provisioning' | 'active' | 'failed'

/** Historical roster value written by earlier Team builds on every teammate lifecycle change. */
export interface TeamMemberSnapshot {
  readonly id: SessionId
  readonly name: string
  readonly description: string
  readonly provider: string
  readonly context: 'fresh' | 'fork'
  readonly phase: TeamMemberPhase
  readonly error?: string
}

/** Durable task lifecycle. */
export type TeamTaskStatus = 'pending' | 'in_progress' | 'completed' | 'deleted'

/** Whole durable task snapshot; every mutation increments {@link revision}. */
export interface TeamTaskSnapshot {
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

/** Runtime-enriched task view returned to tools and hosts. */
export interface TeamTaskView {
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

/**
 * Durable Team state published to browser clients through the Lead Session's
 * `agentTeam` projection. `failure` names the first rejected persisted Team
 * record; tasks then stay at the last valid state.
 */
export interface TeamProjection {
  readonly enabled: boolean
  readonly tasks: TeamTaskView[]
  readonly failure?: string
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /** Saved selection and non-deleted task board of the Team rooted at the projected Session. */
    agentTeam: TeamProjection
  }
}

/** One peer message recorded by the historical Team mailbox. */
export interface TeamMessageSnapshot {
  readonly id: TeamMessageId
  readonly senderId: SessionId
  readonly senderName: string
  readonly targetId: SessionId
  readonly content: ContentBlock[]
}

/** Source recorded by a target Session for one historical Team mailbox delivery. */
export interface TeamMessageSource {
  readonly kind: 'team-message'
  readonly teamId: TeamId
  readonly messageId: TeamMessageId
  readonly senderId: SessionId
  readonly senderName: string
}

declare module '@deepseek-ai/dsh-llm/types' {
  interface MessageSourceMap {
    'team-message': TeamMessageSource
  }
}

/** A named team definition stored in the user's settings document. */
export interface TeamConfigDefinition {
  /** Definition name shared by both file and settings scopes. */
  readonly name: string
  /** Ordered member seeds from the definition. */
  readonly members?: readonly TeamMemberSpec[]
  /** Validated boundaries from the definition. */
  readonly boundaries?: TeamBoundaries
}

/** Team-service resolved configuration. */
export interface Config {
  /** Enable new roots without a saved selection before their first step; defaults to false. Resumes retain saved mode. */
  readonly defaultEnabled: Volatile<boolean>
  /** Maximum non-deleted tasks retained by one Team. */
  readonly maxTasks: number
  /** JSON array of named team definitions editable from Web settings. */
  readonly definitions: Volatile<string>
}

/** Raw options accepted when mounting the Team service. */
export interface Options {
  /** Enable new roots without a saved selection before their first step. */
  readonly defaultEnabled?: boolean
  /** Maximum non-deleted tasks retained by one Team. */
  readonly maxTasks?: number
  /** JSON array of named team definitions editable from Web settings. */
  readonly definitions?: string
}

/** Scope that supplied a named team definition. */
export type TeamDefinitionScope = 'user' | 'project'

/**
 * One member seed declared by a named team definition.
 * A definition seeds members into the live tree; it is not a membership authority.
 */
export interface TeamMemberSpec {
  /** Delegation category or agent kind used when seeding the member. */
  readonly category: string
  /** Provider id for the seeded model; required together with `model`. */
  readonly provider?: string
  /** Optional model selection for the seeded member; requires `provider`. */
  readonly model?: string
  /** Initial task brief handed to the seeded member. */
  readonly prompt: string
}

/** Validated resource limits declared by a named team definition. All fields are optional. */
export interface TeamBoundaries {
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

/**
 * A validated named team definition: the member seeds and boundaries a Team-enabled root may select.
 * `name` is the directory name the definition was loaded from; `scope` records which scope won.
 */
export interface NamedTeamDefinition {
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

/** Absolute directories searched for named team definitions. */
export interface TeamDefinitionRoots {
  /** User scope, normally `$DSH_HOME/teams`. */
  readonly user: string
  /** Project scope, normally `<cwd>/.dsh/teams`. */
  readonly project: string
}

/** One member's rejection of a Team shutdown request. */
export interface TeamShutdownRejection {
  /** Rejecting member's Session identity. */
  readonly memberId: SessionId
  /** Optional reason supplied by the rejecting member. */
  readonly reason?: string
}

/** Cooperative shutdown handshake owned by one Team Lead log. */
export interface TeamShutdownState {
  /** Identity of the current request; a new request supersedes earlier ones. */
  readonly requestId: string
  /** Live continuable descendants asked to approve at request time. */
  readonly memberIds: readonly SessionId[]
  /** Members who approved the current request. */
  readonly approvedIds: readonly SessionId[]
  /** First rejection of the current request, once present. */
  readonly rejected?: TeamShutdownRejection
}

/** Input for binding a named definition to a Team-enabled root Session. */
export interface CreateTeamRequest {
  /** Name of the definition to load and bind. */
  readonly name: string
  /** Project root used for project-scoped definitions; defaults to the process directory. */
  readonly cwd?: string
}

/** Result of binding a named definition and seeding its members. */
export interface TeamCreateResult {
  /** Resolved definition bound to the root Session. */
  readonly definition: NamedTeamDefinition
  /** Names of the members started through the existing subagent tool. */
  readonly seeded: readonly string[]
}

/** Result of recording one Lead broadcast to the live Team tree. */
export interface TeamBroadcastResult {
  /** Identity of the recorded broadcast event. */
  readonly broadcastId: string
  /** Live reachable members that received the message; the sender is excluded. */
  readonly targetIds: readonly SessionId[]
}

/** Diagnostic view of one Team-enabled tree. */
export interface TeamStatus {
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

/** Input for creating one shared task. */
export interface CreateTeamTaskRequest {
  readonly subject: string
  readonly description: string
  readonly blockedBy?: readonly TeamTaskId[]
  readonly writeScopes?: readonly string[]
}

/** Supported task mutation actions. */
export type TeamTaskAction =
  | 'claim'
  | 'release'
  | 'edit'
  | 'set_dependencies'
  | 'complete'
  | 'reopen'
  | 'reassign'
  | 'delete'

/** Compare-and-set mutation of one shared task. */
export interface UpdateTeamTaskRequest {
  readonly taskId: TeamTaskId
  readonly expectedRevision: number
  readonly action: TeamTaskAction
  readonly subject?: string
  readonly description?: string
  readonly blockedBy?: readonly TeamTaskId[]
  readonly writeScopes?: readonly string[]
  readonly owner?: SessionId
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /** User-selected Team mode; child Agents use the selection of their runtime root. */
    'team/mode': { enabled: boolean }
    /** Resolved named definition bound to the Team Lead; log-only. */
    'team/definition': { version: 1; teamId: TeamId; definition: NamedTeamDefinition }
    /** Lead broadcast to every live reachable member; log-only. */
    'team/broadcast': { version: 1; teamId: TeamId; broadcastId: string; senderId: SessionId; targetIds: SessionId[]; message: string }
    /** Lead request for a cooperative shutdown handshake; log-only. */
    'team/shutdown/request': { version: 1; teamId: TeamId; requestId: string; memberIds: SessionId[] }
    /** One member's approval of the current shutdown request; log-only. */
    'team/shutdown/approve': { version: 1; teamId: TeamId; requestId: string; memberId: SessionId }
    /** One member's rejection of the current shutdown request; log-only. */
    'team/shutdown/reject': { version: 1; teamId: TeamId; requestId: string; memberId: SessionId; reason?: string }
    /** Historical teammate lifecycle value; new teammates are continuable entries in the Lead's subagent catalog. */
    'team/member': { version: 2; teamId: TeamId; member: TeamMemberSnapshot }
    /** Whole shared-task value, stored only in the Team Lead Session. */
    'team/task': { version: 2; teamId: TeamId; task: TeamTaskSnapshot }
    /** Historical mailbox enqueue; new sends use the target Agent inbox. */
    'team/message/queued': { version: 2; teamId: TeamId; message: TeamMessageSnapshot }
    /** Historical acknowledgement that the target Session recorded a queued message. */
    'team/message/delivered': {
      version: 2
      teamId: TeamId
      messageId: TeamMessageId
      targetId: SessionId
    }
  }
}
