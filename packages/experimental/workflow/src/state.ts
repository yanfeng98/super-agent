/**
 * Runtime state constants for workflow events and the empty projection.
 *
 * @module @deepseek-ai/dsh-workflow/state
 */

import type { WorkflowProjectionState } from './types.ts'

/** Current workflow event payload version. */
export const WORKFLOW_EVENT_VERSION = 1 as const

/** Empty projection state; reused as a stable reference for unrelated events. */
export const EMPTY_WORKFLOW_STATE: WorkflowProjectionState = Object.freeze({
  runs: Object.freeze({}),
  byKey: Object.freeze({}),
})
