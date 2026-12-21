/** Workflow run and node events fold into the projection and stay out of model history. */
import { describe, expect, it } from 'vitest'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import {
  EMPTY_WORKFLOW_STATE,
  WORKFLOW_EVENT_VERSION,
  type WorkflowNodeState,
  type WorkflowRunState,
} from '../src/types.ts'
import { workflowProjectionDefinition } from '../src/projection.ts'

const run = (overrides: Partial<WorkflowRunState> = {}): WorkflowRunState => ({
  runId: 'run-1',
  key: 'batch',
  fingerprint: 'fp-1',
  name: 'Batch',
  status: 'running',
  nodes: [],
  createdAt: 1,
  updatedAt: 1,
  ...overrides,
})

const node = (overrides: Partial<WorkflowNodeState> = {}): WorkflowNodeState => ({
  id: 'a',
  status: 'pending',
  dependsOn: [],
  ...overrides,
})

const event = (type: string, data: unknown): SessionEvent => ({
  type,
  seq: 0,
  time: 1,
  data,
} as SessionEvent)

const runEvent = (value: WorkflowRunState): SessionEvent => event('workflow/run', {
  version: WORKFLOW_EVENT_VERSION,
  run: value,
})

const nodeEvent = (runId: string, value: WorkflowNodeState): SessionEvent => event('workflow/node', {
  version: WORKFLOW_EVENT_VERSION,
  runId,
  node: value,
})

describe('workflow projection', () => {
  it('starts from the empty state', () => {
    expect(workflowProjectionDefinition.init()).toBe(EMPTY_WORKFLOW_STATE)
  })

  it('folds a run event and indexes it by key', () => {
    const value = run({ nodes: [node()] })
    const state = workflowProjectionDefinition.apply(EMPTY_WORKFLOW_STATE, runEvent(value))
    expect(state.runs['run-1']).toEqual(value)
    expect(state.byKey.batch).toBe('run-1')
  })

  it('folds a node event into the matching run', () => {
    const started = workflowProjectionDefinition.apply(
      EMPTY_WORKFLOW_STATE,
      runEvent(run({ nodes: [node(), node({ id: 'b', dependsOn: ['a'] })] })),
    )
    const next = workflowProjectionDefinition.apply(started, nodeEvent('run-1', node({ status: 'completed' })))
    expect(next.runs['run-1']?.nodes[0]?.status).toBe('completed')
    expect(next.runs['run-1']?.nodes[1]?.status).toBe('pending')
  })

  it('returns the same reference for unrelated and malformed events', () => {
    expect(workflowProjectionDefinition.apply(EMPTY_WORKFLOW_STATE, event('turn/start', {})))
      .toBe(EMPTY_WORKFLOW_STATE)
    expect(workflowProjectionDefinition.apply(EMPTY_WORKFLOW_STATE, event('workflow/run', { version: 999, run: {} })))
      .toBe(EMPTY_WORKFLOW_STATE)
    expect(workflowProjectionDefinition.apply(EMPTY_WORKFLOW_STATE, event('workflow/node', { version: 1, runId: 'missing', node: {} })))
      .toBe(EMPTY_WORKFLOW_STATE)
    const started = workflowProjectionDefinition.apply(EMPTY_WORKFLOW_STATE, runEvent(run()))
    expect(workflowProjectionDefinition.apply(started, nodeEvent('run-1', node({ id: 'unknown' }))))
      .toBe(started)
  })

  it('validates persisted state and rejects incompatible versions', () => {
    expect(workflowProjectionDefinition.stateSchema.parse(EMPTY_WORKFLOW_STATE)).toEqual(EMPTY_WORKFLOW_STATE)
    expect(() => workflowProjectionDefinition.stateSchema.parse({ runs: {}, byKey: 1 })).toThrow()
    expect(workflowProjectionDefinition.stateVersion).toBe(1)
  })
})
