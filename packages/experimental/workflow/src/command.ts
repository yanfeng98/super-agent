/**
 * `/workflow` status command. The command registry renders its result in the
 * dispatching UI and logs only the log-only `command/run`/`command/done` pair,
 * so the status text never enters model history.
 *
 * @module @deepseek-ai/dsh-workflow/command
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-commands'
import type { WorkflowRuntime } from './service.ts'

/**
 * Register the one-off status command.
 * @param ctx - context carrying the command registry.
 * @param runtime - workflow runtime that reads projected state.
 * @param commandName - model-independent command name from configuration.
 */
export function registerWorkflowCommand(ctx: Context, runtime: WorkflowRuntime, commandName: string): void {
  ctx.effect(() => ctx.commands.register({
    name: commandName,
    description: 'Report workflow run and node status for this session',
    input: { hint: '' },
    recordInput: false,
    handler: invocation => ({ kind: 'success', text: runtime.statusText(invocation.agent) }),
  }))
}
