/**
 * Workspace memory session integration: registers the `memory` tool and the
 * committed-memory baseline/update projection for top-level sessions.
 *
 * @module @deepseek-ai/dsh-memory-session
 */

import type { Context } from '@deepseek-ai/cordis'
import type { PreStepDecision } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-memory'
import type {} from '@deepseek-ai/dsh-session-projection'
import type {} from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-working-directory'
import { registerMemoryCommand } from './command.ts'
import {
  memoryContextProjectionDefinition,
  needsFreshBaseline,
  pinnedOf,
} from './context-projection.ts'
import { isTopLevelMemorySession } from './eligibility.ts'
import { memoryProjectionMessage } from './source.ts'
import { registerMemoryTool } from './tool.ts'

export type { MemoryContextProjectionState } from './context-projection.ts'
export type {
  MemoryBaselineSource,
  MemoryMessageSource,
  MemoryUpdateSource,
} from './source.ts'

/** Cordis plugin name. */
export const name = 'memory-session'

/** Services required by the memory tool and projection integration. */
export const inject = ['agents', 'memory', 'sessionProjections', 'tools', 'workingDirectory']

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Register the host-only memory pin projection, the `memory` tool, and the
 * pre-step baseline/update injection listener.
 * @param ctx - plugin context carrying the injected services.
 * @returns after the projection registration is ready.
 */
export async function apply(ctx: Context): Promise<void> {
  const projection = await ctx.sessionProjections.register(memoryContextProjectionDefinition)
  registerMemoryTool(ctx)
  registerMemoryCommand(ctx)
  ctx.on('agent/pre-step', async (
    { agent, messages, step, signal },
    next,
  ): Promise<PreStepDecision> => {
    const decision = await next()
    if (decision.kind === 'reject') return decision
    if (step === 1 && decision.messages.length === 0) return decision
    if (!isTopLevelMemorySession(agent.session)) return decision
    let plan
    try {
      const state = projection.stateOf(agent.session)
      const pinned = pinnedOf(state)
      const cwd = ctx.workingDirectory.get(agent.session)
      plan = await ctx.memory.compileProjection(cwd, {
        ...pinned === null ? {} : { pinned },
        ...needsFreshBaseline(state) ? { forceBaseline: true, forceBaselineReason: 'compaction' } : {},
        signal,
      })
    } catch (error) {
      if (signal.aborted) signal.throwIfAborted()
      ctx.logger.warn(`memory projection skipped: ${ctx.memory.mask(errorMessage(error))}`)
      return decision
    }
    signal.throwIfAborted()
    if (plan.kind === 'none') return decision
    const message = memoryProjectionMessage(plan)
    const lastClaimedIndex = decision.messages.findLastIndex(candidate => messages.includes(candidate))
    return {
      ...decision,
      messages: decision.messages.toSpliced(lastClaimedIndex + 1, 0, message),
    }
  })
}
