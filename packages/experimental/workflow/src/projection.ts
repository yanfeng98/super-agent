/**
 * Host-only session projection folding log-only workflow run and node events
 * into current run state. The registry drives it; the workflow service keeps
 * the registration handle private and exposes domain reads.
 *
 * @module @deepseek-ai/dsh-workflow/projection
 */

import { z } from 'zod'
import { DELEGATION_CATEGORY_IDS } from '@deepseek-ai/dsh-tool-subagent/category'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { EMPTY_WORKFLOW_STATE, WORKFLOW_EVENT_VERSION } from './state.ts'
import type { WorkflowNodeState, WorkflowProjectionState, WorkflowRunState } from './types.ts'
import './events.ts'

const decisionSchema = z.object({
  id: z.string(),
  question: z.string(),
  header: z.string().optional(),
  options: z.array(z.object({
    label: z.string(),
    description: z.string().optional(),
  })).optional(),
}).strict()

const nodeStateSchema = z.object({
  id: z.string(),
  status: z.enum(['pending', 'running', 'completed', 'failed', 'cancelled', 'skipped']),
  dependsOn: z.array(z.string()),
  label: z.string().optional(),
  category: z.enum(DELEGATION_CATEGORY_IDS).optional(),
  prompt: z.string().optional(),
  childName: z.string().optional(),
  result: z.string().optional(),
  error: z.string().optional(),
  verified: z.boolean().optional(),
}).strict()

const runStateSchema = z.object({
  runId: z.string(),
  key: z.string(),
  fingerprint: z.string(),
  name: z.string(),
  status: z.enum(['running', 'completed', 'failed', 'paused', 'cancelled']),
  nodes: z.array(nodeStateSchema),
  createdAt: z.number(),
  updatedAt: z.number(),
  decisions: z.array(decisionSchema).optional(),
}).strict()

const stateSchema: z.ZodType<WorkflowProjectionState> = z.object({
  runs: z.record(z.string(), runStateSchema),
  byKey: z.record(z.string(), z.string()),
}).strict()

/** Read the payload version as unknown so a future version folds to no value. */
function eventVersion(event: SessionEvent): unknown {
  return (event.data as { version?: unknown }).version
}

/** Whether a log event is a current workflow run snapshot. */
function isRunEvent(event: SessionEvent): event is SessionEvent<'workflow/run'> {
  return event.type === 'workflow/run' && eventVersion(event) === WORKFLOW_EVENT_VERSION
}

/** Whether a log event is a current workflow node snapshot. */
function isNodeEvent(event: SessionEvent): event is SessionEvent<'workflow/node'> {
  return event.type === 'workflow/node' && eventVersion(event) === WORKFLOW_EVENT_VERSION
}

/** Fold one run snapshot into state, replacing the run and its key index. */
function foldRun(state: WorkflowProjectionState, run: WorkflowRunState): WorkflowProjectionState {
  return {
    runs: { ...state.runs, [run.runId]: run },
    byKey: { ...state.byKey, [run.key]: run.runId },
  }
}

/** Fold one node snapshot into its run, leaving unrelated state references intact. */
function foldNode(state: WorkflowProjectionState, runId: string, node: WorkflowNodeState): WorkflowProjectionState {
  const run = state.runs[runId]
  if (run === undefined) return state
  const index = run.nodes.findIndex(entry => entry.id === node.id)
  if (index === -1) return state
  const nodes = [...run.nodes]
  nodes[index] = node
  return {
    ...state,
    runs: { ...state.runs, [runId]: { ...run, nodes } },
  }
}

/**
 * Projection definition for workflow run and node state. State is host-only:
 * consumers read it through the workflow service, not as a client wire view.
 */
export const workflowProjectionDefinition = {
  key: 'workflow',
  stateSchema,
  stateVersion: 1,
  init: () => EMPTY_WORKFLOW_STATE,
  apply: (state, event) => {
    if (isRunEvent(event)) return foldRun(state, event.data.run)
    if (isNodeEvent(event)) return foldNode(state, event.data.runId, event.data.node)
    return state
  },
} satisfies ProjectionDefinition<'workflow', WorkflowProjectionState>
