import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import { provideWorkingDirectoryFixture } from '@deepseek-ai/dsh-agent-loop-testkit'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import { LocalFileSystem } from '@deepseek-ai/dsh-fs-local'
import * as FsPolicy from '@deepseek-ai/dsh-fs-observation-policy'
import * as ToolFs from '@deepseek-ai/dsh-tool-fs'
import { brandString } from '@deepseek-ai/dsh-brand'
import { computeLineHash, formatHashLine } from '../src/hashline.ts'
import type { ToolExecutionResult } from '@deepseek-ai/dsh-tools'

const testToolSignal = new AbortController().signal

let dir: string
let ctx: Context
let fiber: Awaited<ReturnType<Context['plugin']>>
const session = { header: { get cwd() { return dir } } }

let callCounter = 0
function call(name: string, args: unknown): Promise<ToolExecutionResult> {
  return executeToolFixture(ctx, {
    signal: testToolSignal,
    callId: brandString<ToolCallId>(`call-${++callCounter}`),
    name,
    arguments: args,
    agent: { session } as never,
  })
}

function text(result: ToolExecutionResult): string {
  return result.content.filter(block => block.type === 'text').map(block => block.text).join('')
}

async function setup(config: ToolFs.Config = {}): Promise<void> {
  dir = await mkdtemp(join(tmpdir(), 'dsh-hashline-'))
  ctx = new Context()
  provideWorkingDirectoryFixture(ctx)
  await ctx.plugin(PersistedSessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(NativeToolRegistry)
  await ctx.plugin(LocalFileSystem, { cwd: dir })
  await ctx.plugin(FsPolicy)
  fiber = await ctx.plugin(ToolFs, config)
}

beforeEach(async () => {
  await setup()
})

afterEach(async () => {
  await fiber.dispose()
  await rm(dir, { recursive: true, force: true })
})

describe('hashline read anchors', () => {
  it('renders complete lines as LINE#HASH|content and keeps structured metadata clean', async () => {
    await writeFile(join(dir, 'a.txt'), 'hello\nworld')
    const result = await call('read', { file_path: 'a.txt' })
    expect(result.isError).toBe(false)
    expect(text(result)).toContain(`${formatHashLine(1, 'hello')}\n${formatHashLine(2, 'world')}`)
    expect(result.meta).toMatchObject({ path: join(dir, 'a.txt'), lines: [{ number: 1, text: 'hello' }, { number: 2, text: 'world' }] })
  })

  it('leaves a truncated line unanchored so an invalid hash cannot be copied', async () => {
    await fiber.dispose()
    await setup({ readMaxLineLength: 4 })
    await writeFile(join(dir, 'long.txt'), 'abcdefgh')
    const result = await call('read', { file_path: 'long.txt' })
    expect(result.isError).toBe(false)
    expect(text(result)).toContain('1: abcd... (line truncated to 4 chars)')
    expect(text(result)).not.toContain('1#')
  })

  it('requires read while hashlineEdit enables by default or explicitly', async () => {
    await fiber.dispose()
    await expect(ctx.plugin(ToolFs, { read: false })).rejects.toThrow(/hashlineEdit requires read/)
    await expect(ctx.plugin(ToolFs, { read: false, hashlineEdit: true })).rejects.toThrow(/hashlineEdit requires read/)
    fiber = await ctx.plugin(ToolFs)
  })

  it('registers hashline_edit with its own guidance alongside the selected tools', async () => {
    expect(ctx.tools.getAll().map(tool => tool.name).sort()).toEqual(['apply_patch', 'edit', 'hashline_edit', 'read', 'write'])
    expect(ctx.tools.get('hashline_edit')?.guidance?.order).toBe('TOOL_HASH_LINE_EDIT')
  })

  it('omits hashline_edit and read anchors when hashlineEdit is false', async () => {
    await fiber.dispose()
    await setup({ hashlineEdit: false })
    await writeFile(join(dir, 'a.txt'), 'hello\nworld')
    const result = await call('read', { file_path: 'a.txt' })
    expect(result.isError).toBe(false)
    expect(text(result)).toContain('1: hello\n2: world')
    expect(ctx.tools.get('hashline_edit')).toBeUndefined()
  })
})

describe('hashline_edit tool', () => {
  it('applies anchored edits after a read and records the new version', async () => {
    await writeFile(join(dir, 'a.txt'), 'one\ntwo\nthree')
    const read = await call('read', { file_path: 'a.txt' })
    expect(read.isError).toBe(false)
    const result = await call('hashline_edit', {
      file_path: 'a.txt',
      edits: [
        { op: 'replace', pos: `2#${computeLineHash(2, 'two')}`, lines: ['TWO', 'TWO-B'] },
        { op: 'append', pos: `3#${computeLineHash(3, 'three')}`, lines: 'four' },
      ],
    })
    expect(result.isError).toBe(false)
    expect(await readFile(join(dir, 'a.txt'), 'utf8')).toBe('one\nTWO\nTWO-B\nthree\nfour')
    expect(result.value).toMatchObject({ operation: 'update', path: join(dir, 'a.txt') })
    expect(text(result)).toContain('has been updated successfully')
  })

  it('reports stale anchors with updated references and changes nothing', async () => {
    await writeFile(join(dir, 'a.txt'), 'one\ntwo')
    await call('read', { file_path: 'a.txt' })
    await writeFile(join(dir, 'a.txt'), 'ONE\ntwo')
    const stale = `1#${computeLineHash(1, 'one')}`
    const result = await call('hashline_edit', {
      file_path: 'a.txt',
      edits: [{ op: 'replace', pos: stale, lines: 'changed' }],
    })
    expect(result.isError).toBe(true)
    expect(result.error).toMatchObject({ info: { name: 'HashlineMismatchError', code: 'HASHLINE_MISMATCH' } })
    expect(text(result)).toContain(`>>> ${formatHashLine(1, 'ONE')}`)
    expect(await readFile(join(dir, 'a.txt'), 'utf8')).toBe('ONE\ntwo')
  })

  it('requires a prior read under the observation policy', async () => {
    await writeFile(join(dir, 'a.txt'), 'one')
    const result = await call('hashline_edit', {
      file_path: 'a.txt',
      edits: [{ op: 'replace', pos: `1#${computeLineHash(1, 'one')}`, lines: 'uno' }],
    })
    expect(result.isError).toBe(true)
    expect(result.error).toMatchObject({ info: { code: 'FS_NOT_OBSERVED' } })
    expect(await readFile(join(dir, 'a.txt'), 'utf8')).toBe('one')
  })

  it('rejects anchored edits on a missing file and creates one from unanchored append/prepend', async () => {
    const missing = await call('hashline_edit', {
      file_path: 'missing.txt',
      edits: [{ op: 'replace', pos: '1#AA', lines: 'x' }],
    })
    expect(missing.isError).toBe(true)
    expect(missing.error).toMatchObject({ info: { code: 'FS_NOT_FOUND' } })
    const created = await call('hashline_edit', {
      file_path: 'missing.txt',
      edits: [{ op: 'append', lines: ['first', 'second'] }],
    })
    expect(created.isError).toBe(false)
    expect(created.value).toMatchObject({ operation: 'create', before: null })
    expect(await readFile(join(dir, 'missing.txt'), 'utf8')).toBe('first\nsecond')
  })

  it('rejects no-op edits with a stable code', async () => {
    await writeFile(join(dir, 'a.txt'), 'one\ntwo')
    await call('read', { file_path: 'a.txt' })
    const result = await call('hashline_edit', {
      file_path: 'a.txt',
      edits: [{ op: 'replace', pos: `1#${computeLineHash(1, 'one')}`, lines: 'one' }],
    })
    expect(result.isError).toBe(true)
    expect(result.error).toMatchObject({ info: { name: 'HashlineError', code: 'HASHLINE_NO_CHANGES' } })
    expect(text(result)).toContain('identical content')
  })

  it('preserves CRLF line endings', async () => {
    await writeFile(join(dir, 'crlf.txt'), 'one\r\ntwo\r\n')
    const read = await call('read', { file_path: 'crlf.txt' })
    expect(read.isError).toBe(false)
    const result = await call('hashline_edit', {
      file_path: 'crlf.txt',
      edits: [{ op: 'replace', pos: `1#${computeLineHash(1, 'one')}`, lines: 'uno' }],
    })
    expect(result.isError).toBe(false)
    expect(await readFile(join(dir, 'crlf.txt'), 'utf8')).toBe('uno\r\ntwo\r\n')
  })

  it('deletes a file after a read and records its absence', async () => {
    await writeFile(join(dir, 'gone.txt'), 'bye\n')
    await call('read', { file_path: 'gone.txt' })
    const deleteWithEdits = await call('hashline_edit', {
      file_path: 'gone.txt', delete: true, edits: [{ op: 'append', lines: 'x' }],
    })
    expect(deleteWithEdits.isError).toBe(true)
    expect(deleteWithEdits.error).toMatchObject({ info: { code: 'INVALID_ARGS' } })
    const deleted = await call('hashline_edit', { file_path: 'gone.txt', delete: true, edits: [] })
    expect(deleted.isError).toBe(false)
    expect(deleted.value).toMatchObject({ operation: 'delete', after: '' })
    expect(existsSync(join(dir, 'gone.txt'))).toBe(false)
    const recreate = await call('hashline_edit', { file_path: 'gone.txt', edits: [{ op: 'append', lines: 'again' }] })
    expect(recreate.isError).toBe(false)
    expect(await readFile(join(dir, 'gone.txt'), 'utf8')).toBe('again')
  })

  it('presents edit calls and completed diff metadata', async () => {
    const pending = ctx.tools.get('hashline_edit')?.presentCall?.({
      file_path: 'a.txt', edits: [{ op: 'append', lines: 'x' }],
    })
    expect(pending).toMatchObject({ card: 'generic', title: 'Edit a.txt', kind: 'edit' })
    const deleted = ctx.tools.get('hashline_edit')?.presentCall?.({
      file_path: 'a.txt', delete: true, edits: [],
    })
    expect(deleted).toMatchObject({ card: 'generic', title: 'Delete a.txt', kind: 'delete' })
    await writeFile(join(dir, 'a.txt'), 'one')
    await call('read', { file_path: 'a.txt' })
    const edited = await call('hashline_edit', {
      file_path: 'a.txt',
      edits: [{ op: 'replace', pos: `1#${computeLineHash(1, 'one')}`, lines: 'uno' }],
    })
    const view = ctx.tools.get('hashline_edit')?.presentResult?.(
      { file_path: 'a.txt', edits: [] },
      { content: edited.content, isError: false, ...edited.isError ? {} : { meta: edited.meta } },
    )
    expect(view).toMatchObject({ card: 'diff', title: 'Edit a.txt' })
  })
})
