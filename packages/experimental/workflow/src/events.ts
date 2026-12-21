/**
 * Durable log-only workflow session events. Neither event derives a model
 * message: run and node state is reconstructed from the log by the projection
 * and read through the workflow service, never through model history.
 *
 * @module @deepseek-ai/dsh-workflow/events
 */

import type {} from '@deepseek-ai/dsh-session/types'
import type { WorkflowNodeEvent, WorkflowRunEvent } from './types.ts'

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /**
     * A run was created or changed state, carrying the complete post-change run
     * state. Log-only: the workflow projection folds it and no model message is
     * derived from it.
     * @param data - versioned run state.
     */
    'workflow/run': WorkflowRunEvent
    /**
     * One node changed state, carrying the complete post-change node state.
     * Log-only: the workflow projection folds it and no model message is
     * derived from it.
     * @param data - versioned run id and node state.
     */
    'workflow/node': WorkflowNodeEvent
  }
}
