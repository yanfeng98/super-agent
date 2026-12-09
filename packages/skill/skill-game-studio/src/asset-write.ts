/** Post-write checks for data assets inside the active game's working directory. */
import type { Context } from '@deepseek-ai/cordis'
import { FsError } from '@deepseek-ai/dsh-fs'
import type {} from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-working-directory'
import { workspaceRelativePath } from './workspace-path.ts'

/**
 * Register the asset write check after a normal authorized write or edit has completed.
 * @param ctx - Plugin context with filesystem access and Session directory ownership.
 * @param maxBytes - Maximum bytes to inspect when validating an edited data file.
 */
export function registerAssetWritePolicy(ctx: Context, maxBytes: number): void {
  ctx.on('tools/post-execute', async (exec, result, next) => {
    const downstream = await next()
    if ((exec.name !== 'write' && exec.name !== 'edit') || !exec.agent || result.isError || downstream.kind !== 'accept'
      || downstream.value !== undefined || downstream.content !== undefined) return downstream

    const value = result.value
    if (typeof value !== 'object' || value === null || Array.isArray(value) || typeof value.path !== 'string') return downstream

    const cwd = await ctx.workingDirectory.ensure(exec.agent, exec.signal)
    const relative = workspaceRelativePath(cwd, value.path)
    if (!relative || !/^(?:assets|Assets|Content)\//u.test(relative)) return downstream

    const naming = relative.startsWith('assets/') && /[A-Z\s-]/u.test(relative.split('/').at(-1) ?? '')
    const data = /^(?:assets|Assets|Content)\/(?:[^/]+\/)*[Dd]ata\/./u.test(relative) && relative.toLowerCase().endsWith('.json')
    if (!naming && !data) return downstream

    const options = { cwd, signal: exec.signal }
    const project = await ctx.fs.resolve('project.yaml', options)
    if ((await ctx.fs.stat(project, exec.signal))?.type !== 'file') return downstream
    const warnings: string[] = []
    if (naming) warnings.push(`Asset naming: ${relative} should use lowercase and underscores under assets/.`)
    if (data) {
      let bytes: Uint8Array | undefined
      let skipped = `Asset JSON was written but could not be reopened for validation: ${relative}.`
      try {
        const target = await ctx.fs.resolve(value.path, options)
        if (workspaceRelativePath(cwd, ctx.fs.processPath(target)) === relative) {
          bytes = await ctx.fs.readBytes(target, exec.signal, maxBytes)
        }
      } catch (error: unknown) {
        exec.signal.throwIfAborted()
        if (error instanceof FsError && error.code === 'FS_TOO_LARGE') {
          skipped = `Asset JSON was written but exceeds the validation limit of ${maxBytes} bytes: ${relative}.`
        }
      }
      if (!bytes) warnings.push(skipped)
      else {
        try {
          const content = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
          JSON.parse(content)
        } catch (error: unknown) {
          if (!(error instanceof SyntaxError || error instanceof TypeError)) throw error
          return {
            kind: 'block',
            feedback: [{ type: 'text', text: [`The file was written, but ${relative} is not valid UTF-8 JSON. Fix the file before continuing.`, ...warnings].join('\n') }],
            ...downstream.additionalContexts === undefined ? {} : { additionalContexts: downstream.additionalContexts },
          }
        }
      }
    }
    if (warnings.length === 0) return downstream
    return { ...downstream, content: [...result.content, { type: 'text', text: warnings.join('\n') }] }
  })
}
