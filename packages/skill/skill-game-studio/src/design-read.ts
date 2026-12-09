/** Bound model-visible reads of game design documents while retaining section navigation. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-working-directory'

import { readProjectSettings } from './project-settings.ts'
import { workspaceRelativePath } from './workspace-path.ts'

/**
 * Replace an oversized default read under the current game's design/gdd with headings from the approved read window.
 * @param ctx - Plugin context with filesystem and Session working-directory services.
 * @param maxBytes - Maximum UTF-8 bytes in an unrestricted read's returned lines.
 */
export function registerDesignReadPolicy(ctx: Context, maxBytes: number): void {
  ctx.on('tools/post-execute', async (exec, result, next) => {
    const downstream = await next()
    if (exec.name !== 'read' || !exec.agent || result.isError || downstream.kind !== 'accept'
      || downstream.value !== undefined || downstream.content !== undefined) return downstream

    const args = exec.arguments
    if (typeof args !== 'object' || args === null || 'limit' in args) return downstream

    const value = result.value
    if (typeof value !== 'object' || value === null || Array.isArray(value) || typeof value.path !== 'string'
      || !Array.isArray(value.lines)) return downstream

    const cwd = await ctx.workingDirectory.ensure(exec.agent, exec.signal)
    const relative = workspaceRelativePath(cwd, value.path)
    if (!relative?.startsWith('design/gdd/') || !relative.toLowerCase().endsWith('.md')) return downstream

    let byteCount = 0
    let fence: string | undefined
    const headings: string[] = []
    for (const line of value.lines) {
      if (typeof line !== 'object' || line === null || Array.isArray(line)
        || typeof line.number !== 'number' || typeof line.text !== 'string') continue
      byteCount += Buffer.byteLength(line.text) + 1
      const fenceMatch = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line.text)
      if (fenceMatch?.[1]) {
        if (fence === undefined) fence = fenceMatch[1]
        else if (fenceMatch[1].startsWith(fence) && fenceMatch[2]?.trim() === '') fence = undefined
        continue
      }
      if (fence === undefined && headings.length < 32 && /^ {0,3}#{1,6}\s/u.test(line.text)) {
        headings.push(`${line.number}: ${line.text.trim().slice(0, 160)}`)
      }
    }
    const settings = await readProjectSettings(ctx, cwd, exec.signal)
    const limit = settings.readGuardKb.value === undefined ? maxBytes : settings.readGuardKb.value * 1024
    if (!settings.readGuard.value || byteCount <= limit) return downstream
    const guidance = headings.length
      ? ['Headings in the inspected window:', ...headings].join('\n')
      : 'No headings found in the inspected window.'
    return {
      kind: 'block',
      feedback: [{ type: 'text', text: `This game design document exceeds the default read budget. Read a section with explicit offset and limit.\n${guidance}` }],
      ...downstream.additionalContexts === undefined ? {} : { additionalContexts: downstream.additionalContexts },
    }
  })
}
