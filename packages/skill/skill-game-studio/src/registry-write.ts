/** Report append-only registry violations after DSH saves a change. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-working-directory'
import { registryWriteAdvisory } from './registry-check.ts'
import { workspaceRelativePath } from './workspace-path.ts'

/**
 * Attach a non-blocking diagnostic using the file tool's actual mutation result.
 * @param ctx - Context providing tools and the active working directory.
 */
export function registerRegistryWritePolicy(ctx: Context): void {
  ctx.on('tools/post-execute', async (exec, result, next) => {
    const downstream = await next()
    if ((exec.name !== 'write' && exec.name !== 'edit') || !exec.agent || result.isError || downstream.kind !== 'accept' ||
      downstream.value !== undefined || downstream.content !== undefined) return downstream
    const value = result.value
    if (typeof value !== 'object' || value === null || Array.isArray(value) || typeof value.path !== 'string' ||
      (value.before !== null && typeof value.before !== 'string') || typeof value.after !== 'string') return downstream
    const cwd = await ctx.workingDirectory.ensure(exec.agent, exec.signal)
    const relative = workspaceRelativePath(cwd, value.path)
    if (!relative) return downstream
    const advisory = registryWriteAdvisory(relative, value.before, value.after)
    return advisory ? { ...downstream, content: [...result.content, { type: 'text', text: advisory }] } : downstream
  })
}
