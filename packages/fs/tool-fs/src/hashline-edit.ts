/**
 * Model-facing hash-anchored edit tool. It replaces, appends, or prepends lines
 * identified by `LINE#HASH` anchors from `read`, rejects stale anchors with
 * remapped references, and writes through the same observation and sandbox
 * gates as `edit`.
 * @module @deepseek-ai/dsh-tool-fs/hashline-edit
 */

import type { Context } from '@deepseek-ai/cordis'
import { ToolArgsError, defineTool } from '@deepseek-ai/dsh-tools'
import { ESCALATION_SCHEMA_FIELDS } from '@deepseek-ai/dsh-sandbox'
import type { GenericCallView, DiffResultView, ToolResult } from '@deepseek-ai/dsh-tools'
import { FsError } from '@deepseek-ai/dsh-fs'
import type { FsWriteOutcome } from '@deepseek-ai/dsh-fs'
import { computeHunkDiffs, diffsFromMeta } from './diff.ts'
import { remediateFsError } from './error.ts'
import {
  applyHashlineEditsWithReport,
  canonicalizeFileText,
  HashlineError,
  normalizeHashlineEdits,
  restoreFileText,
} from './hashline.ts'
import type { HashlineEdit, RawHashlineEdit } from './hashline.ts'
import { mutationResult } from './mutation-result.ts'
import type { CallFileSelection } from './exec-host.ts'
import type { FsSandboxController } from './sandbox.ts'

/** Validated tool arguments after defaults. */
interface HashlineEditInput {
  filePath: string
  edits: RawHashlineEdit[]
  deleteFile: boolean
}

/** Schema-validated model arguments, including sandbox escalation fields. */
interface HashlineEditToolArgs {
  file_path: string
  edits: RawHashlineEdit[]
  delete?: boolean
  sandbox_permissions?: string
  justification?: string
}

function canCreateFromMissingFile(edits: readonly HashlineEdit[]): boolean {
  return edits.length > 0
    && edits.every(edit => (edit.op === 'append' || edit.op === 'prepend') && edit.pos === undefined)
}

/**
 * Validate value constraints the schema cannot express: non-blank path, delete
 * conflicts, and non-empty edits for a non-delete call.
 * @param args - schema-validated model arguments.
 * @returns the normalized input.
 * @throws ToolArgsError for conflicting or empty edit lists.
 */
export function parseHashlineEditArgs(args: { file_path: string; edits: RawHashlineEdit[]; delete?: boolean }): HashlineEditInput {
  if (args.file_path.trim().length === 0) throw new ToolArgsError(['file_path must be a non-empty string'])
  if (args.delete === true) {
    if (args.edits.length > 0) throw new ToolArgsError(['delete requires edits to be an empty array'])
    return { filePath: args.file_path, edits: [], deleteFile: true }
  }
  if (args.edits.length === 0) throw new ToolArgsError(['edits must be a non-empty array'])
  return { filePath: args.file_path, edits: args.edits, deleteFile: false }
}

/**
 * Format a successful hash-anchored edit for the model.
 * @param displayPath - backend-resolved path.
 * @param operation - create, update, or delete.
 * @returns concise confirmation sentence.
 */
export function formatHashlineEditOutput(displayPath: string, operation: 'create' | 'update' | 'delete'): string {
  if (operation === 'delete') return `The file ${displayPath} has been deleted successfully.`
  return operation === 'create'
    ? `The file ${displayPath} has been created successfully.`
    : `The file ${displayPath} has been updated successfully.`
}

const HASHLINE_EDIT_DESCRIPTION = `Edit a UTF-8 text file using LINE#HASH line anchors from read output.

WORKFLOW:
1. Read the target file or range and copy exact LINE#HASH anchors.
2. Submit one call per file with all related operations in edits.
3. Re-read the file before another edit call on the same file.
4. Use anchors as LINE#HASH only; never include trailing "|content".

OPERATIONS:
- replace with pos only replaces one line at pos.
- replace with pos and end replaces the inclusive range pos..end; ranges must not overlap.
- append inserts after pos (or at EOF when pos is omitted).
- prepend inserts before pos (or at BOF when pos is omitted).
- lines is a string or string[]; null or [] with replace deletes the range.
- delete=true deletes the file and requires edits=[].

RULES:
- All operations in one call reference the ORIGINAL file snapshot; the tool applies them bottom-up, so never adjust line numbers for earlier edits.
- Replacement lines contain only the content inside the consumed range; lines before pos or after end survive unchanged.
- Copy anchors exactly; never guess hashes. If a mismatch error repeats, copy the updated anchors it shows instead of re-reading blindly.
- Prefer small targeted operations and keep formatting, indentation, and trailing commas unchanged.
- append/prepend without anchors create a missing file.`

/**
 * Register `hashline_edit` when hash-anchored editing is enabled.
 * @param ctx - plugin context; registrations are effects scoped to it.
 * @param sandbox - shared sandbox-escalation API.
 * @param selection - per-call filesystem selection across execution hosts.
 */
export function applyHashlineEditTool(ctx: Context, sandbox: FsSandboxController, selection: CallFileSelection): void {
  ctx.tools.register(defineTool({
    name: 'hashline_edit',
    guidance: {
      order: 'TOOL_HASH_LINE_EDIT',
      text: 'Prefer hashline_edit for targeted edits: read the file first, then reference its exact LINE#HASH anchors. '
        + 'Batch related edits in one call; the anchors are validated before any write.',
      retirement: 'The hashline_edit tool is no longer available. Its guidance no longer applies.',
    },
    description: HASHLINE_EDIT_DESCRIPTION,
    parameters: {
      file_path: {
        type: 'string', required: true,
        description: 'Path to edit, resolved by the filesystem backend.',
      },
      edits: {
        type: 'array',
        required: true,
        description: 'Array of hash-anchored edit operations (empty only when delete=true).',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            op: {
              type: 'string',
              enum: ['replace', 'append', 'prepend'],
              required: true,
              description: 'Operation mode: replace lines, insert after an anchor (append), or insert before an anchor (prepend).',
            },
            pos: { type: 'string', description: 'Primary anchor in LINE#HASH format; optional for unanchored append/prepend.' },
            end: { type: 'string', description: 'Optional range end anchor in LINE#HASH format for multi-line replace.' },
            lines: {
              required: true,
              description: 'Replacement or inserted lines; null or [] deletes the replaced range.',
              oneOf: [
                { type: 'string' },
                { type: 'array', items: { type: 'string' } },
                { type: 'null' },
              ],
            },
          },
        },
      },
      delete: { type: 'boolean', description: 'Delete the file instead of editing; requires edits=[].' },
      ...sandbox.escalationModes.length > 0 ? ESCALATION_SCHEMA_FIELDS.operation : {},
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string', required: true, description: 'Canonical absolute path in the filesystem execution world.' },
          operation: { type: 'string', required: true, enum: ['create', 'update', 'delete'] },
          before: {
            required: true,
            oneOf: [
              { type: 'string' },
              { type: 'null' },
            ],
          },
          after: { type: 'string', required: true },
          noopEdits: { type: 'integer', required: true },
          deduplicatedEdits: { type: 'integer', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: formatHashlineEditOutput(value.path, value.operation) }],
      presentationMeta: (_args, value) => ({
        operation: value.operation,
        path: value.path,
        diffs: computeHunkDiffs(value.path, value.before ?? '', value.after)
          .map(({ path, oldText, newText }) => ({ path, oldText, newText })),
      }),
    },
    host: 'bound',
    async execute(args: HashlineEditToolArgs, exec) {
      const input = parseHashlineEditArgs(args)
      const policy = await sandbox.resolvePolicy('hashline_edit', args, exec)
      const files = await selection.files(exec)
      const target = await files.fs.resolve(input.filePath, files.resolveOptions)

      if (input.deleteFile) {
        try {
          const intent = await ctx.waterfall('fs/delete-intent', target, exec, () => undefined)
          const outcome = await files.fs.deleteFile(target, intent, exec.signal, policy)
          ctx.emit('fs/observed', target, { kind: 'absent' }, exec)
          return {
            path: files.fs.processPath(target),
            operation: 'delete' as const,
            before: outcome.before,
            after: '',
            noopEdits: 0,
            deduplicatedEdits: 0,
          }
        } catch (error: unknown) {
          throw remediateFsError(sandbox.mapError(error, policy), target.displayPath)
        }
      }

      const edits = normalizeHashlineEdits(input.edits)
      const info = await files.fs.stat(target, exec.signal)
      if (info !== undefined && info.type !== 'file') {
        throw new FsError(`cannot edit "${target.displayPath}": not a regular file`, 'FS_NOT_REGULAR_FILE')
      }
      if (info === undefined && !canCreateFromMissingFile(edits)) {
        throw new FsError(`cannot edit "${target.displayPath}": not found`, 'FS_NOT_FOUND')
      }
      const rawOldContent = info === undefined ? '' : await files.fs.readText(target, exec.signal)
      const envelope = canonicalizeFileText(rawOldContent)
      const applied = applyHashlineEditsWithReport(envelope.content, edits)
      if (applied.content === envelope.content) {
        const noopDetail = applied.noopEdits > 0 ? ` No-op edits: ${applied.noopEdits}.` : ''
        throw new HashlineError(
          `No changes made to "${target.displayPath}". The edits produced identical content.${noopDetail} Re-read the file and provide content that differs from the current lines.`,
          'HASHLINE_NO_CHANGES',
        )
      }
      const writeContent = restoreFileText(applied.content, envelope)
      let outcome: FsWriteOutcome
      try {
        const intent = await ctx.waterfall('fs/write-intent', target, exec, () => undefined)
        outcome = await files.fs.writeText(target, writeContent, { createMode: 0o644, expected: intent }, exec.signal, policy)
      } catch (error: unknown) {
        throw remediateFsError(sandbox.mapError(error, policy), target.displayPath)
      }
      const result = mutationResult(ctx, files.fs, target, outcome, exec)
      return {
        ...result,
        noopEdits: applied.noopEdits,
        deduplicatedEdits: applied.deduplicatedEdits,
      }
    },
    presentCall(args): GenericCallView {
      const deleteMode = args.delete === true
      return {
        card: 'generic',
        title: deleteMode ? `Delete ${args.file_path}` : `Edit ${args.file_path}`,
        kind: deleteMode ? 'delete' : 'edit',
        locations: [{ path: args.file_path }],
      }
    },
    presentResult(args, result: ToolResult): DiffResultView | undefined {
      if (result.isError) return undefined
      const diffs = diffsFromMeta(result.meta)
      if (diffs === undefined) return undefined
      return { card: 'diff', title: `Edit ${args.file_path}`, diffs }
    },
  }))
}
