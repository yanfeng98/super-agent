/**
 * The `ultrawork` session-projection unit: it folds the log-only mode event
 * and the `/ultrawork` command lifecycle into the client view.
 *
 * @module @deepseek-ai/dsh-ultrawork-mode/projection
 */

import { z as zod } from 'zod'
import type { ZodType } from 'zod'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import type { UltraworkProjection, UltraworkUnitState } from './types.ts'

const ultraworkUnitStateSchema: ZodType<UltraworkUnitState> = zod.object({
  active: zod.boolean(),
  wanted: zod.boolean().nullable(),
  running: zod.object({
    commandId: zod.string(),
    wanted: zod.boolean(),
  }).strict().nullable(),
  entered: zod.boolean(),
}).strict()

/** Wire payload schema of the `ultrawork` projection. */
const ultraworkProjectionSchema: ZodType<UltraworkProjection> = zod.object({
  active: zod.boolean(),
  pending: zod.boolean(),
})

/** Projection of logged ultrawork selections and committed mode. */
export const ultraworkProjectionDefinition = {
  key: 'ultrawork',
  stateVersion: 1,
  stateSchema: ultraworkUnitStateSchema,
  init: (): UltraworkUnitState => ({ active: false, wanted: null, running: null, entered: false }),
  apply: (state, event) => {
    if (event.type === 'command/run' && event.data.name === 'ultrawork') {
      if (event.data.args === undefined) return state
      const wanted = event.data.args.trim() !== 'off'
      return { ...state, running: { commandId: event.data.commandId, wanted } }
    }
    if (event.type === 'command/done' && event.data.commandId === state.running?.commandId) {
      const wanted = event.data.kind === 'success' && state.running.wanted !== state.active
        ? state.running.wanted
        : null
      return { ...state, wanted, running: null }
    }
    if (event.type === 'ultrawork/mode') {
      return { ...state, active: event.data.active, wanted: null, entered: state.entered || event.data.active }
    }
    return state
  },
  wire: {
    viewSchema: ultraworkProjectionSchema,
    view: (state) => {
      const wanted = state.running?.wanted ?? state.wanted
      return { active: state.active, pending: wanted !== null && wanted !== state.active }
    },
  },
} satisfies ProjectionDefinition<'ultrawork', UltraworkUnitState>
