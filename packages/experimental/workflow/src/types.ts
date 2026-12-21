/**
 * Client-neutral workflow vocabulary: definitions, run and node state, and the
 * projection fold. Every field is JSON-safe because run and node state is
 * persisted in log-only session events and reconstructed by replay. Optional
 * fields admit explicit `undefined` so Zod-inferred state satisfies the
 * repository's `exactOptionalPropertyTypes` setting without casts.
 *
 * @module @deepseek-ai/dsh-workflow/types
 */

import type { DelegationCategoryId } from '@deepseek-ai/dsh-tool-subagent/category'

/** Current workflow event payload version. */
export const WORKFLOW_EVENT_VERSION = 1

/** Stable user-supplied identity of a workflow definition, reused by idempotent start. */
export type WorkflowKey = string

/** Opaque identity of one started workflow run. */
export type WorkflowRunId = string

/** Identity of one node in a workflow definition. */
export type WorkflowNodeId = string

/** One required decision the person, not the agent, must answer before the run starts. */
export interface WorkflowDecision {
  /** Stable question id echoed in the answer. */
  readonly id: string
  /** Question shown to the person. */
  readonly question: string
  /** Optional short heading for the question card. */
  readonly header?: string | undefined
  /** Optional choices; when absent the person answers in free text. */
  readonly options?: readonly { readonly label: string; readonly description?: string | undefined }[] | undefined
}

/** One node of a workflow definition. */
export interface WorkflowNodeDefinition {
  /** Unique id within the definition. */
  readonly id: string
  /** Self-contained English task prompt, including any handoff file names. */
  readonly prompt: string
  /** Delegation category whose fixed guidance is appended to the child's initial prompt. */
  readonly category?: DelegationCategoryId | undefined
  /** Whether this node writes files; a write node runs in its own isolated worktree. */
  readonly writesFiles?: boolean | undefined
  /** Node ids that must settle before this node starts; an edge orders work and carries no data. */
  readonly dependsOn?: readonly string[] | undefined
  /** Optional human-readable label. */
  readonly label?: string | undefined
  /** Optional skill names recorded on the definition; excluded from scheduling fingerprints. */
  readonly loadSkills?: readonly string[] | undefined
}

/** A validated workflow definition supplied to `define` and `start`. */
export interface WorkflowDefinition {
  /** Stable key; a start with the same key and definition reuses the existing run. */
  readonly key: string
  /** Human name of the run. */
  readonly name: string
  /** Nodes, each with a self-contained prompt and delegation category. */
  readonly nodes: readonly WorkflowNodeDefinition[]
  /** Person-only decisions that must be answered before the run starts. */
  readonly decisions?: readonly WorkflowDecision[] | undefined
}

/** Lifecycle state of one node. */
export type WorkflowNodeStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled' | 'skipped'

/** Lifecycle state of one run. */
export type WorkflowRunStatus = 'running' | 'completed' | 'failed' | 'paused' | 'cancelled'

/** Current state of one node in a run. */
export interface WorkflowNodeState {
  /** Node id from the definition. */
  readonly id: string
  /** Current lifecycle state. */
  readonly status: WorkflowNodeStatus
  /** Definition label, when present. */
  readonly label?: string | undefined
  /** Delegation category, when present. */
  readonly category?: DelegationCategoryId | undefined
  /** Prerequisite node ids. */
  readonly dependsOn: readonly string[]
  /** Name of the child agent started for this node, once delegated. */
  readonly childName?: string | undefined
  /** Child's reported result, treated as a claim until the main agent verifies it. */
  readonly result?: string | undefined
  /** Structured failure detail when the node failed or was cancelled. */
  readonly error?: string | undefined
  /** Whether the main agent verified the node's deliverable through a real check. */
  readonly verified?: boolean | undefined
}

/** Current state of one run, including all nodes in definition order. */
export interface WorkflowRunState {
  /** Opaque run id. */
  readonly runId: WorkflowRunId
  /** Definition key this run was started from. */
  readonly key: string
  /** Fingerprint of the definition that produced this run, for idempotent reuse. */
  readonly fingerprint: string
  /** Human name of the run. */
  readonly name: string
  /** Run lifecycle state. */
  readonly status: WorkflowRunStatus
  /** Nodes in definition order. */
  readonly nodes: readonly WorkflowNodeState[]
  /** Creation time in epoch milliseconds. */
  readonly createdAt: number
  /** Last state-change time in epoch milliseconds. */
  readonly updatedAt: number
  /** Person-only decisions recorded for this run. */
  readonly decisions?: readonly WorkflowDecision[] | undefined
}

/** Payload of a log-only `workflow/run` event: the complete post-change run state. */
export interface WorkflowRunEvent {
  /** Payload version for forward-incompatible changes. */
  readonly version: typeof WORKFLOW_EVENT_VERSION
  /** Complete run state after the change. */
  readonly run: WorkflowRunState
}

/** Payload of a log-only `workflow/node` event: the complete post-change node state. */
export interface WorkflowNodeEvent {
  /** Payload version for forward-incompatible changes. */
  readonly version: typeof WORKFLOW_EVENT_VERSION
  /** Run the node belongs to. */
  readonly runId: WorkflowRunId
  /** Complete node state after the change. */
  readonly node: WorkflowNodeState
}

/** Folded state of all runs in one session. */
export interface WorkflowProjectionState {
  /** Runs by opaque run id. */
  readonly runs: Readonly<Record<WorkflowRunId, WorkflowRunState>>
  /** Most recent run id for each definition key. */
  readonly byKey: Readonly<Record<WorkflowKey, WorkflowRunId>>
}

/** Empty projection state; reused as a stable reference for unrelated events. */
export const EMPTY_WORKFLOW_STATE: WorkflowProjectionState = Object.freeze({
  runs: Object.freeze({}),
  byKey: Object.freeze({}),
})
