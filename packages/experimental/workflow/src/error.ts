/**
 * Expected workflow failures. Each carries a stable machine code so tool
 * results keep their class through the registry and replay.
 *
 * @module @deepseek-ai/dsh-workflow/error
 */

import { HarnessError } from '@deepseek-ai/dsh-error'

/** Stable failure classes callers can route on. */
export type WorkflowErrorCode =
  | 'DECISION_UNANSWERED'
  | 'RUN_NOT_FOUND'
  | 'RUN_NOT_LIVE'
  | 'DEFINITION_MISMATCH'
  | 'NODE_NOT_FOUND'
  | 'NOTHING_TO_VERIFY'
  | 'RUN_STILL_RUNNING'
  | 'RUN_NOT_RUNNING'
  | 'NODE_ALREADY_COMPLETED'
  | 'NODE_STILL_RUNNING'
  | 'NODE_SKIPPED'
  | 'NODE_NOT_CONTINUABLE'
  | 'NOTHING_TO_RETRY'

/** A typed workflow domain failure carrying a stable machine code. */
export class WorkflowError extends HarnessError {}
