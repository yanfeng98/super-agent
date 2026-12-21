/**
 * Opt-in workflow orchestration bundle: one action-discriminated tool and a
 * status command, mounted only while the bundle is enabled. Run and node state
 * lives in log-only session events folded by a host-only projection.
 *
 * @module @deepseek-ai/dsh-workflow
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { registerWorkflowCommand } from './command.ts'
import { WorkflowRuntime } from './service.ts'
import { defineWorkflowTool } from './tool.ts'
// Retains the log-only Session event declarations in emitted declarations.
import './events.ts'

/** Cordis plugin name. */
export const name = 'workflow'

/** Tool registry, command registry, subagents, projection, questions, and the worktree gate. */
export const inject = [
  'tools',
  'commands',
  'subagents',
  'sessionProjections',
  'userQuestions',
  'worktrees',
]

/** Operator configuration of the workflow bundle. */
export interface Config {
  /** `ctx.subagents` provider for node children; the in-process spawn provider by default. */
  readonly provider?: string
  /** Model-visible tool name. */
  readonly toolName?: string
  /** Slash command name. */
  readonly commandName?: string
  /** Maximum concurrent nodes; excess nodes queue instead of failing. */
  readonly maxActiveNodes?: number
}

/** Validated operator configuration; the Loader rejects invalid values at load. */
export const Config: z<Config> = z.object({
  provider: z.string().min(1).default('spawn'),
  toolName: z.string().min(1).default('workflow'),
  commandName: z.string().min(1).default('workflow'),
  maxActiveNodes: z.natural().min(1).max(64).default(4),
})

/**
 * Mount the workflow tool and status command after the projection is ready.
 * Registration lives on this fiber, so disabling the bundle unmounts both.
 * @param ctx - composed host context.
 * @param config - resolved operator configuration.
 */
export async function apply(ctx: Context, config: Config): Promise<void> {
  const runtime = new WorkflowRuntime(ctx, {
    provider: config.provider ?? 'spawn',
    maxActiveNodes: config.maxActiveNodes ?? 4,
  })
  await runtime.start()
  ctx.tools.register(defineWorkflowTool(runtime, config.toolName ?? 'workflow'))
  registerWorkflowCommand(ctx, runtime, config.commandName ?? 'workflow')
}
