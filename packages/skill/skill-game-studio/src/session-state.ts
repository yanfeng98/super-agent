/** Save bounded recovery notes in the current DSH game workspace. */
import { createHash } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { FsError } from '@deepseek-ai/dsh-fs'
import type { FsTarget } from '@deepseek-ai/dsh-fs'
import type {} from '@deepseek-ai/dsh-sandbox-policy'
import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-working-directory'
import { readProjectSettings } from './project-settings.ts'
import { CHECKPOINT_END, CHECKPOINT_PATH, CHECKPOINT_START, MAX_CHECKPOINT_FIELD } from './recovery.ts'
import { workspaceRelativePath } from './workspace-path.ts'

/** Full-file limit for explicit edits and automatic checkpoint snapshots. */
export const MAX_STATE_BYTES = 1024 * 1024
const MAX_NOTE_BYTES = 8192
/** Decode checkpoint bytes without normalizing BOM or line endings. */
export const sessionStateDecoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const fieldNames = {
  branch: 'Branch', current_task: 'Current task', next_step: 'Next step', blocked_on: 'Blocked on',
  files: 'Files in progress', run_result: 'Run result', open_questions: 'Open questions',
} as const

/**
 * Find the single complete checkpoint without interpreting quoted markers.
 * @param source - Existing session-state file text.
 * @returns The marker span, or undefined when the file has no checkpoint.
 */
export function checkpointBounds(source: string): { start: number; end: number } | undefined {
  const markers = [...source.matchAll(/^[ \t]*<!-- (\/?)CHECKPOINT -->[ \t]*(?:\r?\n|$)/gmu)]
  if (!markers.length) return undefined
  const [open, close] = markers
  if (markers.length !== 2 || !open || open[1] || close?.[1] !== '/') {
    throw new Error('Repair the checkpoint markers before changing session state.')
  }
  return { start: open.index, end: close.index + close[0].length }
}

function writeCheckpoint(source: string, fields: string, eol: string): string {
  const block = [CHECKPOINT_START, fields, CHECKPOINT_END, ''].join(eol)
  const bounds = checkpointBounds(source)
  if (bounds) return source.slice(0, bounds.start) + block + source.slice(bounds.end)
  if (!source) return '# Active game session' + eol + eol + block + eol + '## Notes' + eol
  const status = /^[ \t]*<!-- \/STATUS -->[ \t]*(?:\r?\n|$)/mu.exec(source)
  const start = status ? status.index + status[0].length : 0
  const lead = start > 0 && source[start - 1] !== '\n' ? eol : ''
  return source.slice(0, start) + lead + block + eol + source.slice(start)
}

/**
 * Create an archive once. A repeated write succeeds when it targets identical bytes.
 * @param ctx - Current DSH execution context.
 * @param destination - A checked, workspace-local regular-file target.
 * @param archive - Exact contents to retain.
 * @param signal - Cancels writes and reads for verification.
 * @param policy - The Session's standing filesystem policy.
 */
export async function createSessionArchive(ctx: Context, destination: FsTarget, archive: string, signal: AbortSignal,
  policy: Parameters<Context['fs']['writeText']>[4]): Promise<void> {
  try {
    await ctx.fs.writeText(destination, archive, { createMode: 0o644, expected: { kind: 'createIfAbsent' } }, signal, policy)
  } catch (error) {
    if (!(error instanceof FsError) || error.code !== 'FS_NOT_OBSERVED' ||
        sessionStateDecoder.decode(await ctx.fs.readBytes(destination, signal, MAX_STATE_BYTES)) !== archive) throw error
  }
}

/**
 * Register checkpoint updates with the same directory and sandbox policy as DSH file tools.
 * @param ctx - Context with tools, filesystem and working-directory services.
 */
export function registerCheckpointTool(ctx: Context): void {
  const fields = { type: 'string' as const, description: 'A single-line checkpoint field, up to 320 characters.' }
  ctx.tools.register(defineTool({
    name: 'game_studio_checkpoint',
    description: 'Save a worktree recovery checkpoint, append a handoff note, or preview and rotate the narrative into an archive. Use in the current game or Superagent Ticket worktree. Read it with game_studio_artifacts view resume.',
    parameters: {
      action: { type: 'string', enum: ['save', 'append', 'rotation-preview', 'rotate'], required: true },
      branch: fields,
      current_task: fields,
      next_step: fields,
      blocked_on: fields,
      files: fields,
      run_result: fields,
      open_questions: fields,
      note: { type: 'string', description: 'Narrative to append, up to 8 KiB. Use this only with append.' },
    },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    async execute(args, { agent, signal }) {
      if (!agent) throw new ToolArgsError(['An active DSH Session is required.'])
      const cwd = await ctx.workingDirectory.ensure(agent, signal)
      const settings = await readProjectSettings(ctx, cwd, signal)
      if (settings.sessionState.value === 'off') return 'Game Studio session state is off (' + settings.sessionState.source + ').'
      const scope = { cwd, signal }

      async function resolve(path: string) {
        const target = await ctx.fs.resolve(path, scope)
        if (workspaceRelativePath(cwd, ctx.fs.processPath(target)) !== path) throw new Error('Linked session-state path: ' + path)
        return target
      }

      const target = await resolve(CHECKPOINT_PATH)
      const info = await ctx.fs.stat(target, signal)
      if (info && info.type !== 'file') throw new Error('The checkpoint path must be an ordinary file.')
      const source = info ? sessionStateDecoder.decode(await ctx.fs.readBytes(target, signal, MAX_STATE_BYTES)) : ''
      const eol = source.match(/\r?\n/u)?.[0] ?? '\n'
      let updated: string
      let archive: { path: string; content: string } | undefined
      const provided = Object.keys(fieldNames).some(field => Object.hasOwn(args, field))
      if (args.action !== 'save' && provided || args.action !== 'append' && args.note !== undefined) {
        throw new ToolArgsError(['Use checkpoint fields with save and a note with append.'])
      }

      if (args.action === 'save') {
        if (!args.current_task?.trim() || !args.next_step?.trim()) {
          throw new ToolArgsError(['Saving a checkpoint requires current_task and next_step.'])
        }
        const rows = Object.entries(fieldNames).flatMap(([key, label]) => {
          const value = args[key as keyof typeof fieldNames]?.trim()
          if (!value) return []
          if (value.length > MAX_CHECKPOINT_FIELD || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(value)) {
            throw new ToolArgsError([label + ' must fit on one line within 320 characters.'])
          }
          return ['**' + label + ':** ' + value]
        })
        const fields = ['**Updated:** ' + new Date().toISOString(), ...rows].join(eol)
        updated = writeCheckpoint(source, fields, eol)
      } else if (args.action === 'append') {
        const note = args.note?.trim().replace(/\r\n?/gu, '\n')
        if (!note || Buffer.byteLength(note) > MAX_NOTE_BYTES || /\u0000|^\s*<!-- \/?(?:CHECKPOINT|STATUS) -->\s*$/mu.test(note)) {
          throw new ToolArgsError(['Provide a note of up to 8 KiB without session-state markers.'])
        }
        const record = writeCheckpoint('', '', eol)
        checkpointBounds(source)
        const base = (source || record).trimEnd()
        const text = note.replaceAll('\n', eol)
        if (base === text || base.endsWith(eol + text)) return 'The same note already ends the checkpoint.'
        updated = (source || record).replace(/(?:\r?\n)*$/u, '') + eol + eol + text + eol
      } else {
        const bounds = checkpointBounds(source)
        if (!bounds) throw new Error('A complete checkpoint is required before rotating notes.')
        const narrative = source.slice(bounds.end)
        if (!narrative.replace(/^\s*## Notes\s*/u, '').trim()) return 'No session narrative to rotate.'
        const hash = createHash('sha256').update(narrative).digest('hex')
        archive = { path: `production/session-logs/checkpoint-${hash}.md`, content: narrative }
        if (args.action === 'rotation-preview') return `Would archive ${Buffer.byteLength(narrative)} bytes to ${archive.path}.`
        updated = source.slice(0, bounds.end) + eol + '## Notes' + eol
      }

      if (Buffer.byteLength(updated) > MAX_STATE_BYTES) throw new Error('The checkpoint exceeds 1 MiB. Rotate its narrative before appending.')
      const policy = ctx.get('sandboxPolicy')?.resolve({ session: agent.session })
      const session = agent.session
      function confirmScope() {
        signal.throwIfAborted()
        if (ctx.workingDirectory.get(session) !== cwd) throw new Error('The Session directory changed. Retry from the intended worktree.')
      }
      if (archive) {
        const destination = await resolve(archive.path)
        confirmScope()
        await createSessionArchive(ctx, destination, archive.content, signal, policy)
      }
      const currentTarget = await resolve(CHECKPOINT_PATH)
      confirmScope()
      await ctx.fs.writeText(currentTarget, updated, info
        ? { createMode: 0o644, expected: { kind: 'replaceIfVersion', version: info.version } }
        : { createMode: 0o644, expected: { kind: 'createIfAbsent' } }, signal, policy)
      return archive ? 'Archived session narrative to ' + archive.path + ' and kept the active checkpoint.'
        : 'Saved ' + CHECKPOINT_PATH + ' in this Session workspace.'
    },
  }))
}
