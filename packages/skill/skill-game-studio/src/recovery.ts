/** Read only the bounded checkpoint region from an adopted Game Studio game. */
import type { Context } from '@deepseek-ai/cordis'
import type { FsTarget } from '@deepseek-ai/dsh-fs'
import { workspaceRelativePath } from './workspace-path.ts'

/** Standard workspace path for cross-Session game recovery. */
export const CHECKPOINT_PATH = 'production/session-state/active.md'

const MAX_PREFIX = 24_000
/** Per-field character budget shared by the checkpoint writer and reader. */
export const MAX_CHECKPOINT_FIELD = 320
/** Marker before the bounded recovery region. */
export const CHECKPOINT_START = '<!-- CHECKPOINT -->'
/** Marker after the bounded recovery region. */
export const CHECKPOINT_END = '<!-- /CHECKPOINT -->'
const FIELDS = ['Updated', 'Branch', 'Current task', 'Next step', 'Blocked on', 'Files in progress', 'Run result', 'Open questions']
const FIELD_LINE = /^\*\*([^*:]+)(?::\*\*|\*\*:)[ \t]*(.*)$/u

async function targetOf(ctx: Context, cwd: string, signal?: AbortSignal): Promise<FsTarget | undefined> {
  const path = await ctx.fs.resolve(CHECKPOINT_PATH, signal ? { cwd, signal } : { cwd })
  if (workspaceRelativePath(cwd, ctx.fs.processPath(path)) !== CHECKPOINT_PATH) return undefined
  return (await ctx.fs.stat(path, signal))?.type === 'file' ? path : undefined
}

/**
 * Locate an ordinary checkpoint in the current workspace without opening it.
 * @param ctx - DSH context holding the workspace filesystem.
 * @param cwd - Active Session directory.
 * @param signal - Cancels filesystem discovery.
 * @returns Whether a contained checkpoint exists.
 */
export async function hasGameCheckpoint(ctx: Context, cwd: string, signal?: AbortSignal): Promise<boolean> {
  try {
    return Boolean(await targetOf(ctx, cwd, signal))
  } catch {
    signal?.throwIfAborted()
    return false
  }
}

function checkpointFields(lines: readonly string[]): string[] {
  const values = new Map<string, string>()
  for (const line of lines) {
    const field = FIELD_LINE.exec(line.trim())
    const key = field?.[1]
    const value = field?.[2]?.trim()
    if (!key || !value || !FIELDS.includes(key) || values.has(key)) continue
    values.set(key, value.length > MAX_CHECKPOINT_FIELD ? value.slice(0, MAX_CHECKPOINT_FIELD) + '…' : value)
  }
  return FIELDS.flatMap((key) => {
    const value = values.get(key)
    return value ? [`${key}: ${JSON.stringify(value)}`] : []
  })
}

/**
 * Recover quoted checkpoint fields from an ordinary file in this Session.
 * @param ctx - DSH context with the workspace filesystem.
 * @param cwd - Session directory, typically the assigned Superagent worktree.
 * @param signal - Cancels discovery and reads.
 * @returns The bounded checkpoint view or a precise reason it is unavailable.
 */
export async function resumeGameCheckpoint(ctx: Context, cwd: string, signal: AbortSignal): Promise<string> {
  const unavailable = `No readable game checkpoint at ${CHECKPOINT_PATH} in this Session.`
  let target: FsTarget | undefined
  try {
    target = await targetOf(ctx, cwd, signal)
    if (!target) return unavailable
    const stream = await ctx.fs.streamText(target, signal)
    let pending = ''
    const state = { opened: false }
    let seen = 0
    const lines: string[] = []

    function accept(line: string): string | undefined {
      const marker = line.trim()
      if (marker === CHECKPOINT_START) {
        if (state.opened) return 'Checkpoint has a duplicate opening marker. Repair the checkpoint before using it.'
        state.opened = true
      } else if (marker === CHECKPOINT_END) {
        if (!state.opened) return 'Checkpoint has a closing marker before its opening marker.'
        const fields = checkpointFields(lines)
        if (!fields.length) return 'Checkpoint contains no recognized fields.'
        return [
          'Workspace checkpoint data. Verify the branch and current Ticket before acting on it.',
          ...fields,
        ].join('\n')
      } else if (state.opened) {
        lines.push(line)
        if (lines.length > 25) return 'Checkpoint exceeds the 25-line recovery limit. Shorten its checkpoint block.'
      }
    }

    for await (const chunk of stream) {
      signal.throwIfAborted()
      const remaining = MAX_PREFIX - seen
      const part = chunk.slice(0, remaining)
      seen += part.length
      const fragments = (pending + part).split('\n')
      pending = fragments.pop() ?? ''
      for (const line of fragments) {
        const result = accept(line)
        if (result !== undefined) return result
      }
      if (seen >= MAX_PREFIX) return 'Checkpoint could not be verified within the recovery prefix limit.'
    }

    return accept(pending) ?? (state.opened ? 'Checkpoint opening marker has no matching closing marker.'
      : 'No checkpoint marker block found. Use the packaged Game Studio checkpoint template when saving state.')
  } catch {
    signal.throwIfAborted()
    return unavailable
  }
}
