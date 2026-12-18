import { access, lstat, mkdir, realpath, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createTempMemory, git, note, TEST_WRITER, type TempMemory } from './helpers.ts'

const cleanups: TempMemory[] = []

afterEach(async () => {
  await Promise.all(cleanups.splice(0).map(async item => item.dispose()))
})

describe('workspace memory identity resolution', () => {
  it('shares one identity across a git checkout, its subdirectories, and its linked worktrees', async () => {
    const memory = await createTempMemory()
    cleanups.push(memory)
    const main = join(memory.root, 'main')
    await mkdir(main)
    git(main, 'init', '-q')
    git(main, 'commit', '-q', '--allow-empty', '-m', 'init')
    await mkdir(join(main, 'nested', 'deeper'), { recursive: true })
    const worktree = join(memory.root, 'worktree')
    git(main, 'worktree', 'add', '-q', '-b', 'feature', worktree)
    await mkdir(join(worktree, 'sub'), { recursive: true })

    const signal = new AbortController().signal
    const fromMain = await memory.service.resolveIdentity(main, signal)
    const fromSubdir = await memory.service.resolveIdentity(join(main, 'nested', 'deeper'), signal)
    const fromWorktree = await memory.service.resolveIdentity(join(worktree, 'sub'), signal)
    const mainRoot = await realpath(main)

    expect(fromMain.id).toBe(mainRoot)
    expect(fromSubdir.id).toBe(mainRoot)
    expect(fromWorktree.id).toBe(mainRoot)
    expect(fromWorktree.repositoryPath).toBe(fromMain.repositoryPath)
  })

  it('uses the canonical directory outside git and keeps different directories separate', async () => {
    const memory = await createTempMemory()
    cleanups.push(memory)
    const plain = join(memory.root, 'plain')
    const other = join(memory.root, 'other')
    await mkdir(plain)
    await mkdir(other)
    const link = join(memory.root, 'plain-link')
    await symlink(plain, link)

    const signal = new AbortController().signal
    const direct = await memory.service.resolveIdentity(plain, signal)
    const viaLink = await memory.service.resolveIdentity(link, signal)
    const distinct = await memory.service.resolveIdentity(other, signal)

    expect(direct.id).toBe(await realpath(plain))
    expect(viaLink.id).toBe(direct.id)
    expect(distinct.id).not.toBe(direct.id)
    expect(distinct.repositoryPath).not.toBe(direct.repositoryPath)
  })

  it('creates the repository lazily on first write and keeps runtime state beside it', async () => {
    const memory = await createTempMemory()
    cleanups.push(memory)
    const cwd = join(memory.root, 'workspace')
    await mkdir(cwd)
    const signal = new AbortController().signal

    const identity = await memory.service.resolveIdentity(cwd, signal)
    expect(await memory.service.list(cwd, signal)).toEqual({ revision: null, notes: [] })
    await expect(lstat(identity.repositoryPath)).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(lstat(identity.runtimePath)).rejects.toMatchObject({ code: 'ENOENT' })

    const result = await memory.service.write(cwd, {
      path: 'system/convention.md',
      content: note('Project convention', 'Use tabs.'),
    }, TEST_WRITER, { signal })
    expect(result.action).toBe('created')
    expect(result.revision).toMatch(/^[0-9a-f]{40}$/)
    expect(identity.repositoryPath.startsWith(identity.runtimePath)).toBe(false)
    expect(identity.runtimePath.startsWith(`${identity.repositoryPath}/`)).toBe(false)
    await expect(access(join(identity.repositoryPath, '.git'))).resolves.toBeUndefined()
  })

  it('keeps different clones with separate repositories', async () => {
    const memory = await createTempMemory()
    cleanups.push(memory)
    for (const name of ['clone-a', 'clone-b']) {
      const dir = join(memory.root, name)
      await mkdir(dir)
      git(dir, 'init', '-q')
      git(dir, 'commit', '-q', '--allow-empty', '-m', 'init')
    }
    const signal = new AbortController().signal
    const first = await memory.service.resolveIdentity(join(memory.root, 'clone-a'), signal)
    const second = await memory.service.resolveIdentity(join(memory.root, 'clone-b'), signal)
    expect(first.id).not.toBe(second.id)
    expect(first.repositoryPath).not.toBe(second.repositoryPath)
  })

  it('resolves touched files only for containing projects with an existing memory repository', async () => {
    const memory = await createTempMemory()
    cleanups.push(memory)
    const signal = new AbortController().signal
    const repo = join(memory.root, 'repo')
    await mkdir(join(repo, 'src', 'nested'), { recursive: true })
    git(repo, 'init', '-q')
    const file = join(repo, 'src', 'nested', 'app.ts')
    await writeFile(file, 'export const value = 1\n')
    const repoIdentity = await memory.service.resolveIdentity(repo, signal)

    expect(await memory.service.resolveTouchedProject(file, signal)).toBeNull()
    await expect(lstat(repoIdentity.repositoryPath)).rejects.toMatchObject({ code: 'ENOENT' })

    await memory.service.write(repo, {
      path: 'notes/guide.md',
      content: note('Guide', 'Repo guidance.'),
    }, TEST_WRITER, { signal })
    const touched = await memory.service.resolveTouchedProject(file, signal)
    expect(touched).toMatchObject({ id: repoIdentity.id, repositoryPath: repoIdentity.repositoryPath })
    expect((await memory.service.snapshotByIdentity(touched!.id, signal)).notes.map(entry => entry.path))
      .toEqual(['notes/guide.md'])
    expect((await memory.service.readByIdentity(touched!.id, 'notes/guide.md', signal)).content)
      .toContain('Repo guidance.')

    const plain = join(memory.root, 'plain')
    await mkdir(join(plain, 'src'), { recursive: true })
    const plainFile = join(plain, 'src', 'entry.ts')
    await writeFile(plainFile, 'export {}\n')
    expect(await memory.service.resolveTouchedProject(plainFile, signal)).toBeNull()
    await memory.service.write(plain, {
      path: 'notes/plain.md',
      content: note('Plain', 'Plain guidance.'),
    }, TEST_WRITER, { signal })
    const plainIdentity = await memory.service.resolveIdentity(plain, signal)
    expect((await memory.service.resolveTouchedProject(plainFile, signal))?.id).toBe(plainIdentity.id)

    await expect(memory.service.snapshotByIdentity('/unknown/identity', signal))
      .rejects.toMatchObject({ code: 'MEMORY_IDENTITY_UNAVAILABLE', name: 'MemoryError' })
    await expect(memory.service.readByIdentity('/unknown/identity', 'notes/guide.md', signal))
      .rejects.toMatchObject({ code: 'MEMORY_IDENTITY_UNAVAILABLE', name: 'MemoryError' })
    await expect(memory.service.searchByIdentity('/unknown/identity', 'guide', signal))
      .rejects.toMatchObject({ code: 'MEMORY_IDENTITY_UNAVAILABLE', name: 'MemoryError' })
  })

  it('reports an unavailable working directory as an identity error', async () => {
    const memory = await createTempMemory()
    cleanups.push(memory)
    await expect(memory.service.list(join(memory.root, 'missing'), new AbortController().signal))
      .rejects.toMatchObject({ code: 'MEMORY_IDENTITY_UNAVAILABLE', name: 'MemoryError' })
  })
})
