import { lstat, mkdir, readFile, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import SubprocessLocal from '@deepseek-ai/dsh-subprocess-local'
import MemoryService from '@deepseek-ai/dsh-memory'
import type { MemoryError } from '../src/error.ts'
import type { MemoryWriter } from '../src/repository.ts'
import { afterEach, describe, expect, it } from 'vitest'
import { createTempMemory, createWorkspace, git, note, TEST_WRITER, type TempMemory } from './helpers.ts'

const cleanups: TempMemory[] = []

afterEach(async () => {
  await Promise.all(cleanups.splice(0).map(async item => item.dispose()))
})

async function setup(): Promise<{ memory: TempMemory; cwd: string }> {
  const memory = await createTempMemory()
  cleanups.push(memory)
  const cwd = join(memory.root, 'workspace')
  await mkdir(cwd)
  return { memory, cwd }
}

function signal(): AbortSignal {
  return new AbortController().signal
}

describe('committed memory repository and tool operations', () => {
  it('writes, lists, reads, searches, and deletes committed notes with commit trailers', async () => {
    const { memory, cwd } = await setup()
    const writer: MemoryWriter = { kind: 'tool', sessionId: 'session-7', turnId: '3' }
    const systemResult = await memory.service.write(cwd, {
      path: 'system/conventions.md',
      content: note('Conventions', 'Prefer tabs over spaces.'),
    }, writer, { signal: signal() })
    expect(systemResult).toMatchObject({ path: 'system/conventions.md', action: 'created' })

    const externalResult = await memory.service.write(cwd, {
      path: 'notes/deploy.md',
      content: note('Deployment checklist', 'Run the smoke test before release.'),
    }, { kind: 'web', sessionId: 'session-8' }, { signal: signal() })
    expect(externalResult.action).toBe('created')

    const listed = await memory.service.list(cwd, signal())
    expect(listed.revision).toBe(externalResult.revision)
    expect(listed.notes).toEqual([
      { path: 'notes/deploy.md', description: 'Deployment checklist' },
      { path: 'system/conventions.md', description: 'Conventions' },
    ])

    const read = await memory.service.read(cwd, 'notes/deploy.md', signal())
    expect(read).toEqual({
      revision: externalResult.revision,
      path: 'notes/deploy.md',
      description: 'Deployment checklist',
      content: note('Deployment checklist', 'Run the smoke test before release.'),
    })

    const searched = await memory.service.search(cwd, 'smoke release', signal())
    expect(searched.revision).toBe(externalResult.revision)
    expect(searched.matches).toEqual([
      {
        path: 'notes/deploy.md',
        description: 'Deployment checklist',
        excerpt: 'Run the smoke test before release.',
      },
    ])
    expect(await memory.service.search(cwd, 'absent-term', signal())).toEqual({
      revision: externalResult.revision,
      matches: [],
    })

    const identity = await memory.service.resolveIdentity(cwd, signal())
    const messages = git(identity.repositoryPath, 'log', '--format=%B%x00', '--reverse').split('\0').filter(text => text.trim() !== '')
    expect(messages[0]).toContain('memory: write system/conventions.md')
    expect(messages[0]).toContain('Memory-Writer-Kind: tool')
    expect(messages[0]).toContain('Memory-Session-Id: session-7')
    expect(messages[0]).toContain('Memory-Turn-Id: 3')
    expect(messages[1]).toContain('Memory-Writer-Kind: web')
    expect(messages[1]).toContain('Memory-Session-Id: session-8')
    expect(messages[1]).not.toContain('Memory-Turn-Id')

    const deleted = await memory.service.delete(cwd, 'notes/deploy.md', writer, { signal: signal() })
    expect(deleted).toMatchObject({ path: 'notes/deploy.md', action: 'deleted' })
    expect((await memory.service.list(cwd, signal())).notes).toEqual([
      { path: 'system/conventions.md', description: 'Conventions' },
    ])
    await expect(memory.service.delete(cwd, 'notes/deploy.md', writer, { signal: signal() }))
      .rejects.toMatchObject({ code: 'MEMORY_NOTE_NOT_FOUND' })
    await expect(memory.service.read(cwd, 'absent.md', signal())).rejects.toMatchObject({ code: 'MEMORY_NOTE_NOT_FOUND' })
  })

  it('treats only committed HEAD as authoritative; working-tree edits stay invisible until committed', async () => {
    const { memory, cwd } = await setup()
    const initial = await memory.service.write(cwd, {
      path: 'notes/state.md',
      content: note('Committed state', 'alpha'),
    }, TEST_WRITER, { signal: signal() })
    const identity = await memory.service.resolveIdentity(cwd, signal())
    const file = join(identity.repositoryPath, 'notes/state.md')
    await writeFile(file, note('Uncommitted edit', 'beta'), 'utf8')
    await writeFile(join(identity.repositoryPath, 'notes/untracked.md'), note('Untracked', 'gamma'), 'utf8')

    const listed = await memory.service.list(cwd, signal())
    expect(listed.revision).toBe(initial.revision)
    expect(listed.notes).toEqual([{ path: 'notes/state.md', description: 'Committed state' }])
    expect((await memory.service.read(cwd, 'notes/state.md', signal())).content).toBe(note('Committed state', 'alpha'))
    await expect(memory.service.read(cwd, 'notes/untracked.md', signal())).rejects.toMatchObject({ code: 'MEMORY_NOTE_NOT_FOUND' })

    git(identity.repositoryPath, 'add', '-A')
    git(identity.repositoryPath, 'commit', '-q', '-m', 'manual commit')
    const after = await memory.service.list(cwd, signal())
    expect(after.revision).not.toBe(initial.revision)
    expect(after.notes).toEqual([
      { path: 'notes/state.md', description: 'Uncommitted edit' },
      { path: 'notes/untracked.md', description: 'Untracked' },
    ])
  })

  it('rejects unsafe paths, malformed notes, oversized notes, and credentials without echoing secrets', async () => {
    const memory = await createTempMemory({ maxNoteBytes: 256 })
    cleanups.push(memory)
    const cwd = join(memory.root, 'workspace')
    await mkdir(cwd)

    for (const path of ['/abs.md', '../escape.md', 'a/../b.md', 'a\\b.md', 'notes.txt', '.git/config.md', 'system//x.md', './x.md']) {
      await expect(memory.service.write(cwd, { path, content: note('Valid', 'body') }, TEST_WRITER, { signal: signal() }))
        .rejects.toMatchObject({ code: 'MEMORY_INVALID_PATH' })
    }
    for (const content of [
      'no frontmatter',
      '---\ndescription: Missing closing\nbody',
      '---\n---\nbody',
      '---\ndescription: "   "\n---\nbody',
      '---\ndescription: [not, a, string]\n---\nbody',
      '---\ndescription: Valid\n: broken: yaml\n---\nbody',
    ]) {
      await expect(memory.service.write(cwd, { path: 'notes/bad.md', content }, TEST_WRITER, { signal: signal() }))
        .rejects.toMatchObject({ code: 'MEMORY_INVALID_NOTE' })
    }
    await expect(memory.service.write(cwd, {
      path: 'notes/large.md',
      content: note('Large', 'x'.repeat(300)),
    }, TEST_WRITER, { signal: signal() })).rejects.toMatchObject({ code: 'MEMORY_NOTE_TOO_LARGE' })

    const secret = 'sk-live-1234567890abcdef'
    let contentError: MemoryError | undefined
    try {
      await memory.service.write(cwd, {
        path: 'notes/secret.md',
        content: note('Secret', `use ${secret}`),
      }, TEST_WRITER, { signal: signal() })
    } catch (error) {
      contentError = error as MemoryError
    }
    expect(contentError).toMatchObject({ code: 'MEMORY_CREDENTIAL_REJECTED', name: 'MemoryError' })
    expect(contentError?.message).toContain('prefixed-key')
    expect(contentError?.message).not.toContain(secret)
    expect(contentError?.categories).toEqual(['prefixed-key'])

    const pathSecret = 'sk-live-abcdef1234567890'
    let pathError: MemoryError | undefined
    try {
      await memory.service.write(cwd, {
        path: `notes/${pathSecret}.md`,
        content: note('Safe', 'body'),
      }, TEST_WRITER, { signal: signal() })
    } catch (error) {
      pathError = error as MemoryError
    }
    expect(pathError).toMatchObject({ code: 'MEMORY_CREDENTIAL_REJECTED' })
    expect(pathError?.message).toContain('prefixed-key')
    expect(pathError?.message).not.toContain(pathSecret)

    // No rejected attempt created a repository or commit.
    await expect(memory.service.list(cwd, signal())).resolves.toEqual({ revision: null, notes: [] })
  })

  it('masks credentials already present in stored committed notes across model-bound reads', async () => {
    const { memory, cwd } = await setup()
    await memory.service.write(cwd, {
      path: 'system/safe.md',
      content: note('Safe', 'normal'),
    }, TEST_WRITER, { signal: signal() })
    const identity = await memory.service.resolveIdentity(cwd, signal())
    const secret = 'ghp_abcdefghijklmnopqrstuvwxyz012345'
    await mkdir(join(identity.repositoryPath, 'notes'), { recursive: true })
    await writeFile(join(identity.repositoryPath, 'notes/stored.md'), note(`token ${secret}`, `body ${secret}`), 'utf8')
    git(identity.repositoryPath, 'add', '-A')
    git(identity.repositoryPath, 'commit', '-q', '-m', 'external secret note')

    const listed = await memory.service.list(cwd, signal())
    expect(JSON.stringify(listed)).not.toContain(secret)
    expect(listed.notes.find(note => note.path === 'notes/stored.md')?.description).toContain('***')
    const read = await memory.service.read(cwd, 'notes/stored.md', signal())
    expect(JSON.stringify(read)).not.toContain(secret)
    expect(read.content).toContain('***')
    const searched = await memory.service.search(cwd, 'body', signal())
    expect(JSON.stringify(searched)).not.toContain(secret)
    const projection = await memory.service.compileProjection(cwd, { signal: signal() })
    expect(JSON.stringify(projection)).not.toContain(secret)
  })

  it('masks a stored credential that straddles the search excerpt boundary', async () => {
    const { memory, cwd } = await setup()
    await memory.service.write(cwd, {
      path: 'system/safe.md',
      content: note('Safe', 'normal'),
    }, TEST_WRITER, { signal: signal() })
    const identity = await memory.service.resolveIdentity(cwd, signal())
    const secret = 'ghp_abcdefghijklmnopqrstuvwxyz012345'
    await mkdir(join(identity.repositoryPath, 'notes'), { recursive: true })
    await writeFile(
      join(identity.repositoryPath, 'notes/boundary.md'),
      note('Boundary', `body ${'x'.repeat(226)} ${secret} tail`),
      'utf8',
    )
    git(identity.repositoryPath, 'add', '-A')
    git(identity.repositoryPath, 'commit', '-q', '-m', 'external boundary secret')
    const searched = await memory.service.search(cwd, 'body', signal())
    expect(searched.matches).toHaveLength(1)
    expect(JSON.stringify(searched)).not.toContain('ghp_')
    expect(JSON.stringify(searched)).toContain('***')
  })

  it('releases the write lock when a commit signal aborts before acquisition', async () => {
    const memory = await createTempMemory({ lockTimeoutMs: 300 })
    cleanups.push(memory)
    const cwd = await createWorkspace(memory.root)
    await memory.service.resolveIdentity(cwd, signal())
    const controller = new AbortController()
    controller.abort(new Error('cancelled before commit'))
    await expect(memory.service.write(cwd, {
      path: 'notes/aborted.md',
      content: note('Aborted', 'must not commit'),
    }, TEST_WRITER, { signal: controller.signal })).rejects.toThrow(/cancelled before commit/u)
    const committed = await memory.service.write(cwd, {
      path: 'notes/after-abort.md',
      content: note('After abort', 'commits normally'),
    }, TEST_WRITER, { signal: signal() })
    expect(committed.action).toBe('created')
  })

  it('serializes commits and rejects optimistic revision conflicts without partial commits', async () => {
    const { memory, cwd } = await setup()
    const first = (await memory.service.write(cwd, {
      path: 'notes/a.md',
      content: note('A', 'one'),
    }, TEST_WRITER, { signal: signal() })).revision

    const second = (await memory.service.write(cwd, {
      path: 'notes/b.md',
      content: note('B', 'two'),
    }, TEST_WRITER, { expectedRevision: first, signal: signal() })).revision
    expect(second).not.toBe(first)

    await expect(memory.service.write(cwd, {
      path: 'notes/c.md',
      content: note('C', 'three'),
    }, TEST_WRITER, { expectedRevision: first, signal: signal() })).rejects.toMatchObject({
      code: 'MEMORY_CONFLICT',
      currentRevision: second,
      expectedRevision: first,
    })
    expect((await memory.service.list(cwd, signal())).revision).toBe(second)
    await expect(memory.service.write(cwd, {
      path: 'notes/d.md',
      content: note('D', 'four'),
    }, TEST_WRITER, { expectedRevision: null, signal: signal() })).rejects.toMatchObject({ code: 'MEMORY_CONFLICT' })

    const beforeFailure = (await memory.service.list(cwd, signal())).revision
    await expect(memory.service.commit(cwd, [
      { kind: 'write', path: 'notes/partial.md', content: note('Partial', 'must not appear') },
      { kind: 'delete', path: 'notes/missing.md' },
    ], TEST_WRITER, { signal: signal() })).rejects.toMatchObject({ code: 'MEMORY_NOTE_NOT_FOUND' })
    expect((await memory.service.list(cwd, signal())).revision).toBe(beforeFailure)
    const identity = await memory.service.resolveIdentity(cwd, signal())
    await expect(lstat(join(identity.repositoryPath, 'notes/partial.md'))).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('serializes concurrent writes across service instances sharing one repository', async () => {
    const memory = await createTempMemory()
    cleanups.push(memory)
    const cwd = join(memory.root, 'workspace')
    await mkdir(cwd)

    const otherCtx = new Context()
    await otherCtx.plugin(SubprocessLocal)
    await otherCtx.plugin(MemoryService, { memoryRoot: memory.memoryRoot, runtimeRoot: memory.runtimeRoot })
    const otherService = otherCtx.memory
    try {
      const writes = [...Array.from({ length: 6 }, (_, index) => index)]
      const results = await Promise.all(writes.map(async (index) => {
        const service = index % 2 === 0 ? memory.service : otherService
        return service.write(cwd, {
          path: `notes/concurrent-${index}.md`,
          content: note(`Concurrent ${index}`, `body ${index}`),
        }, { kind: 'tool', sessionId: `session-${index}` }, { signal: signal() })
      }))
      expect(new Set(results.map(result => result.revision)).size).toBe(6)
      const listed = await memory.service.list(cwd, signal())
      expect(listed.notes.map(entry => entry.path)).toEqual(
        writes.map(index => `notes/concurrent-${index}.md`).sort((a, b) => a.localeCompare(b)),
      )
      const identity = await memory.service.resolveIdentity(cwd, signal())
      const count = git(identity.repositoryPath, 'rev-list', '--count', 'HEAD').trim()
      expect(Number(count)).toBe(6)
      const subjects = git(identity.repositoryPath, 'log', '--format=%s').trim().split('\n')
      expect(subjects.every(subject => subject.startsWith('memory: write notes/concurrent-'))).toBe(true)
    } finally {
      await otherCtx.fiber.dispose()
    }
  })

  it('refreshes the session commit lookup after another service commits for the same session', async () => {
    const memory = await createTempMemory()
    cleanups.push(memory)
    const cwd = join(memory.root, 'workspace')
    await mkdir(cwd)
    const otherCtx = new Context()
    await otherCtx.plugin(SubprocessLocal)
    await otherCtx.plugin(MemoryService, { memoryRoot: memory.memoryRoot, runtimeRoot: memory.runtimeRoot })
    const otherService = otherCtx.memory
    try {
      expect(await memory.service.lastCommitForSession(cwd, 'shared-session', signal())).toBeNull()
      const written = await otherService.write(cwd, {
        path: 'notes/shared.md',
        content: note('Shared', 'written by the other service'),
      }, { kind: 'tool', sessionId: 'shared-session', turnId: '2' }, { signal: signal() })
      expect(await memory.service.lastCommitForSession(cwd, 'shared-session', signal())).toMatchObject({
        revision: written.revision,
      })
    } finally {
      await otherCtx.fiber.dispose()
    }
  })

  it('rejects symlink paths, omits committed symlinks, and accepts a note at the exact byte limit', async () => {
    const memory = await createTempMemory({ maxNoteBytes: 256 })
    cleanups.push(memory)
    const cwd = join(memory.root, 'workspace')
    await mkdir(cwd)
    await memory.service.write(cwd, {
      path: 'system/base.md',
      content: note('Base', 'safe'),
    }, TEST_WRITER, { signal: signal() })
    const identity = await memory.service.resolveIdentity(cwd, signal())
    const outside = join(memory.root, 'outside')
    await mkdir(outside)
    await symlink(outside, join(identity.repositoryPath, 'escape'))
    await expect(memory.service.write(cwd, {
      path: 'escape/evil.md',
      content: note('Escape', 'must not write outside'),
    }, TEST_WRITER, { signal: signal() })).rejects.toMatchObject({ code: 'MEMORY_INVALID_PATH' })
    await expect(lstat(join(outside, 'evil.md'))).rejects.toMatchObject({ code: 'ENOENT' })

    await symlink('/etc/hosts', join(identity.repositoryPath, 'notes-link.md'))
    git(identity.repositoryPath, 'add', 'notes-link.md')
    git(identity.repositoryPath, 'commit', '-q', '-m', 'add symlink')
    await expect(memory.service.read(cwd, 'notes-link.md', signal()))
      .rejects.toMatchObject({ code: 'MEMORY_INVALID_PATH' })
    expect((await memory.service.list(cwd, signal())).notes.some(entry => entry.path === 'notes-link.md')).toBe(false)

    const frontmatter = '---\ndescription: Exact\n---\n'
    const content = frontmatter + 'y'.repeat(256 - Buffer.byteLength(frontmatter, 'utf8'))
    expect(Buffer.byteLength(content, 'utf8')).toBe(256)
    await expect(memory.service.write(cwd, { path: 'notes/exact.md', content }, TEST_WRITER, { signal: signal() }))
      .resolves.toMatchObject({ path: 'notes/exact.md', action: 'created' })
    await expect(memory.service.write(cwd, {
      path: 'notes/too-large.md',
      content: `${content}y`,
    }, TEST_WRITER, { signal: signal() })).rejects.toMatchObject({ code: 'MEMORY_NOTE_TOO_LARGE' })
  })

  it('fails loud for invalid configuration', async () => {
    const memory = await createTempMemory()
    cleanups.push(memory)
    const ctx = new Context()
    await ctx.plugin(SubprocessLocal)
    await expect(ctx.plugin(MemoryService, { memoryRoot: 'relative/path' })).rejects.toMatchObject({
      code: 'MEMORY_INVALID_CONFIG',
    })
    await expect(ctx.plugin(MemoryService, { systemBudgetChars: 4 })).rejects.toThrow()
    await ctx.fiber.dispose()
  })

  it('does not expose raw file writes outside the memory repository', async () => {
    const { memory, cwd } = await setup()
    const outside = join(memory.root, 'outside.md')
    await expect(memory.service.write(cwd, {
      path: outside,
      content: note('Outside', 'never written'),
    }, TEST_WRITER, { signal: signal() })).rejects.toMatchObject({ code: 'MEMORY_INVALID_PATH' })
    await expect(readFile(outside, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
  })
})
