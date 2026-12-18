/**
 * Isolated memory draft checkout and the restricted draft-note tool set.
 * The draft is materialized from committed notes at the job base revision;
 * the worker can only list, read, write, and delete repository-relative
 * Markdown note paths inside that directory. The parent scans the draft and
 * commits validated differences through the memory service.
 *
 * @module @deepseek-ai/dsh-memory-automation/draft
 */

import { lstat, mkdir, readdir, readFile, rm, unlink, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { ToolSchema } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-memory'
import { MemoryError } from '@deepseek-ai/dsh-memory'
import type { MemoryNote } from '@deepseek-ai/dsh-memory'

/** Maximum files accepted in one memory draft. */
const MAX_DRAFT_FILES = 128

/** Model-facing names of the closed memory draft tool set. */
export const DRAFT_TOOL_NAMES = {
  list: 'memory_draft_list',
  read: 'memory_draft_read',
  write: 'memory_draft_write',
  delete: 'memory_draft_delete',
} as const

/** Tool schemas offered to the internal memory worker model. */
export const DRAFT_TOOLS: readonly ToolSchema[] = [
  {
    name: DRAFT_TOOL_NAMES.list,
    description: 'List Markdown memory notes in the isolated memory draft. Takes no arguments.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: DRAFT_TOOL_NAMES.read,
    description: 'Read one Markdown memory note from the isolated memory draft.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Repository-relative .md note path.' },
      },
      required: ['path'],
      additionalProperties: false,
    },
  },
  {
    name: DRAFT_TOOL_NAMES.write,
    description: 'Create or replace one complete Markdown note in the isolated memory draft. Content must include YAML frontmatter with a non-empty description.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Repository-relative .md note path.' },
        content: { type: 'string', description: 'Complete Markdown note including YAML frontmatter with a non-empty description.' },
      },
      required: ['path', 'content'],
      additionalProperties: false,
    },
  },
  {
    name: DRAFT_TOOL_NAMES.delete,
    description: 'Delete one Markdown memory note from the isolated memory draft.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Repository-relative .md note path.' },
      },
      required: ['path'],
      additionalProperties: false,
    },
  },
]

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' ? code : undefined
}

function draftPath(root: string, path: string, validate: (path: string) => string): string {
  const normalized = validate(path)
  const target = resolve(root, ...normalized.split('/'))
  if (target !== root && !target.startsWith(`${root}${sep}`)) {
    throw new MemoryError('memory note path escapes the memory draft', 'MEMORY_INVALID_PATH')
  }
  return target
}

async function assertNoSymlink(root: string, target: string): Promise<void> {
  const rel = relative(root, target)
  if (rel === '' || rel.startsWith('..')) return
  let current = root
  for (const segment of rel.split(sep)) {
    current = join(current, segment)
    let info
    try {
      info = await lstat(current)
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return
      throw error
    }
    if (info.isSymbolicLink()) {
      throw new MemoryError('memory note path crosses a symlink in the memory draft', 'MEMORY_INVALID_PATH')
    }
  }
}

/**
 * Materialize committed notes into a fresh isolated draft directory.
 * @param draftDir - empty draft directory to create.
 * @param notes - committed notes at the base revision.
 */
export async function materializeDraft(draftDir: string, notes: readonly MemoryNote[]): Promise<void> {
  await rm(draftDir, { recursive: true, force: true })
  await mkdir(draftDir, { recursive: true })
  for (const note of notes) {
    const target = join(draftDir, ...note.path.split('/'))
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, note.raw, 'utf8')
  }
}

/**
 * Scan a draft directory and return every committed-path candidate's raw Markdown.
 * Symlinks, directories at file paths, unsafe paths, and oversized files fail closed.
 * @param ctx - plugin context carrying the memory service.
 * @param draftDir - isolated draft directory.
 * @param maxNoteBytes - configured note byte limit.
 * @param base - unchanged committed notes at the draft base revision; when supplied, only
 *   added, changed, or deleted notes count against the bounded changed-file limit.
 * @returns map from validated note path to draft text.
 */
export async function scanDraft(
  ctx: Context,
  draftDir: string,
  maxNoteBytes: number,
  base?: ReadonlyMap<string, string>,
): Promise<Map<string, string>> {
  const root = resolve(draftDir)
  const files = new Map<string, string>()
  let changedFiles = 0
  const walk = async (dir: string): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      const full = join(dir, entry.name)
      if (entry.isSymbolicLink()) {
        throw new MemoryError('memory draft contains a symbolic link', 'MEMORY_INVALID_PATH')
      }
      if (entry.isDirectory()) {
        await walk(full)
        continue
      }
      if (!entry.isFile()) {
        throw new MemoryError('memory draft contains a non-regular file', 'MEMORY_INVALID_PATH')
      }
      const rel = relative(root, full).split(sep).join('/')
      const path = ctx.memory.validateNotePath(rel)
      const info = await lstat(full)
      if (info.size > maxNoteBytes) {
        throw new MemoryError(`memory note exceeds the configured ${maxNoteBytes}-byte limit`, 'MEMORY_NOTE_TOO_LARGE')
      }
      const content = await readFile(full, 'utf8')
      if (base === undefined || base.get(path) !== content) {
        if (changedFiles >= MAX_DRAFT_FILES) {
          throw new MemoryError('memory draft contains too many changed note files', 'MEMORY_WORKER_FAILED')
        }
        changedFiles += 1
      }
      files.set(path, content)
    }
  }
  await walk(root)
  if (base !== undefined) {
    let removedFiles = 0
    for (const path of base.keys()) {
      if (!files.has(path)) {
        removedFiles += 1
        if (changedFiles + removedFiles > MAX_DRAFT_FILES) {
          throw new MemoryError('memory draft contains too many changed note files', 'MEMORY_WORKER_FAILED')
        }
      }
    }
  }
  return files
}

/**
 * Execute one closed draft tool call against the isolated draft.
 * @param ctx - plugin context carrying the memory service.
 * @param draftDir - isolated draft directory.
 * @param maxNoteBytes - configured note byte limit.
 * @param name - tool name.
 * @param args - parsed JSON arguments object.
 * @param base - committed notes at the draft base revision, used to bound only changed draft files.
 * @returns the tool's canonical JSON result payload.
 */
export async function executeDraftTool(
  ctx: Context,
  draftDir: string,
  maxNoteBytes: number,
  name: string,
  args: Record<string, unknown>,
  base?: ReadonlyMap<string, string>,
): Promise<unknown> {
  const validate = (path: unknown): string => {
    if (typeof path !== 'string' || path === '') throw new MemoryError('memory note path must be a non-empty string', 'MEMORY_INVALID_PATH')
    return ctx.memory.validateNotePath(path)
  }
  switch (name) {
    case DRAFT_TOOL_NAMES.list: {
      const files = await scanDraft(ctx, draftDir, maxNoteBytes, base)
      return {
        notes: [...files.entries()].map(([path, content]) => ({
          path: ctx.memory.mask(path),
          bytes: Buffer.byteLength(content, 'utf8'),
        })),
      }
    }
    case DRAFT_TOOL_NAMES.read: {
      const path = validate(args['path'])
      const target = draftPath(resolve(draftDir), path, validate)
      await assertNoSymlink(resolve(draftDir), target)
      try {
        const info = await lstat(target)
        if (info.isSymbolicLink()) throw new MemoryError('memory note path crosses a symlink in the memory draft', 'MEMORY_INVALID_PATH')
        if (info.size > maxNoteBytes) {
          throw new MemoryError(`memory note exceeds the configured ${maxNoteBytes}-byte limit`, 'MEMORY_NOTE_TOO_LARGE')
        }
        const content = await readFile(target, 'utf8')
        return { path: ctx.memory.mask(path), content: ctx.memory.mask(content) }
      } catch (error) {
        if (errorCode(error) === 'ENOENT') throw new MemoryError('memory note was not found in the memory draft', 'MEMORY_NOTE_NOT_FOUND')
        throw error
      }
    }
    case DRAFT_TOOL_NAMES.write: {
      const path = validate(args['path'])
      if (typeof args['content'] !== 'string') throw new MemoryError('memory note content must be a string', 'MEMORY_INVALID_NOTE')
      const content = ctx.memory.validateNoteContent(args['content'])
      const root = resolve(draftDir)
      const target = draftPath(root, path, validate)
      await assertNoSymlink(root, target)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, content, 'utf8')
      return { path: ctx.memory.mask(path), action: 'written' }
    }
    case DRAFT_TOOL_NAMES.delete: {
      const path = validate(args['path'])
      const root = resolve(draftDir)
      const target = draftPath(root, path, validate)
      await assertNoSymlink(root, target)
      try {
        const info = await lstat(target)
        if (info.isSymbolicLink()) throw new MemoryError('memory note path crosses a symlink in the memory draft', 'MEMORY_INVALID_PATH')
        await unlink(target)
        return { path: ctx.memory.mask(path), action: 'deleted' }
      } catch (error) {
        if (errorCode(error) === 'ENOENT') throw new MemoryError('memory note was not found in the memory draft', 'MEMORY_NOTE_NOT_FOUND')
        throw error
      }
    }
    default:
      throw new MemoryError(`unknown memory draft tool "${name}"`, 'MEMORY_WORKER_FAILED')
  }
}
