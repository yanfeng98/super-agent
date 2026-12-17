import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createTempMemory, createWorkspace, git, note, type TempMemory,
} from './helpers.ts'

const cleanups: TempMemory[] = []

afterEach(async () => {
  await Promise.all(cleanups.splice(0).map(async item => item.dispose()))
})

async function setup(): Promise<{ memory: TempMemory; cwd: string }> {
  const memory = await createTempMemory()
  cleanups.push(memory)
  const cwd = await createWorkspace(memory.root)
  return { memory, cwd }
}

function signal(): AbortSignal {
  return new AbortController().signal
}

describe('workspace memory Remote operations', () => {
  it('snapshots an empty workspace without creating a repository', async () => {
    const { memory, cwd } = await setup()
    const identity = await memory.service.resolveIdentity(cwd, signal())
    const snapshot = await memory.service.workspaceSnapshot({ workspacePath: cwd }, signal())
    expect(snapshot).toEqual({
      identity: identity.id,
      repositoryPath: identity.repositoryPath,
      runtimePath: identity.runtimePath,
      revision: null,
      notes: [],
      model: {
        source: 'inherited',
        available: false,
        degradation: 'No session is selected; background memory work inherits the triggering session model.',
      },
      jobs: [],
    })
  })

  it('writes, reads, snapshots, and deletes notes as user commits with optimistic revisions', async () => {
    const { memory, cwd } = await setup()
    const identity = await memory.service.resolveIdentity(cwd, signal())
    const created = await memory.service.workspaceWrite({
      workspacePath: cwd,
      path: 'system/conventions.md',
      content: note('Conventions', 'Use tabs.'),
      expectedRevision: null,
    }, signal())
    expect(created).toMatchObject({ path: 'system/conventions.md', action: 'created' })
    expect(created.revision).toMatch(/^[0-9a-f]{40}$/u)

    const external = await memory.service.workspaceWrite({
      workspacePath: cwd,
      path: 'notes/deploy.md',
      content: note('Deploy checklist', 'Smoke test first.'),
      expectedRevision: created.revision,
    }, signal())
    expect(external).toMatchObject({ path: 'notes/deploy.md', action: 'created' })

    const snapshot = await memory.service.workspaceSnapshot({ workspacePath: cwd }, signal())
    expect(snapshot.revision).toBe(external.revision)
    expect(snapshot.notes).toEqual([
      { path: 'notes/deploy.md', description: 'Deploy checklist', system: false },
      { path: 'system/conventions.md', description: 'Conventions', system: true },
    ])

    const read = await memory.service.workspaceRead({ workspacePath: cwd, path: 'notes/deploy.md' }, signal())
    expect(read).toEqual({
      revision: external.revision,
      path: 'notes/deploy.md',
      description: 'Deploy checklist',
      content: note('Deploy checklist', 'Smoke test first.'),
    })

    await expect(memory.service.workspaceWrite({
      workspacePath: cwd,
      path: 'notes/deploy.md',
      content: note('Stale edit', 'Should fail.'),
      expectedRevision: created.revision,
    }, signal())).rejects.toMatchObject({
      code: 'memory/conflict',
      details: { currentRevision: external.revision, expectedRevision: created.revision },
    })
    expect((await memory.service.workspaceRead({ workspacePath: cwd, path: 'notes/deploy.md' }, signal())).content)
      .toBe(note('Deploy checklist', 'Smoke test first.'))

    const deleted = await memory.service.workspaceDelete({
      workspacePath: cwd,
      path: 'notes/deploy.md',
      expectedRevision: external.revision,
    }, signal())
    expect(deleted.path).toBe('notes/deploy.md')
    expect(deleted.action).toBe('deleted')
    expect((await memory.service.workspaceSnapshot({ workspacePath: cwd }, signal())).notes).toEqual([
      { path: 'system/conventions.md', description: 'Conventions', system: true },
    ])

    const messages = git(identity.repositoryPath, 'log', '--format=%B%x00', '--reverse')
      .split('\0').filter(text => text.trim() !== '')
    expect(messages).toHaveLength(3)
    expect(messages[0]).toContain('Memory-Writer-Kind: user')
    expect(messages[2]).toContain('memory: delete notes/deploy.md')
  })

  it('reports typed validation, credential, not-found, and workspace failures without echoing secrets', async () => {
    const { memory, cwd } = await setup()
    const secret = 'password = hunter22'
    let credentialError: unknown
    try {
      await memory.service.workspaceWrite({
        workspacePath: cwd,
        path: 'notes/secret.md',
        content: note('Secret', secret),
        expectedRevision: null,
      }, signal())
    } catch (error) {
      credentialError = error
    }
    expect(credentialError).toMatchObject({
      code: 'memory/credential-rejected',
      details: { categories: ['assignment'] },
    })
    expect(credentialError).toBeInstanceOf(Error)
    expect(credentialError instanceof Error ? credentialError.message : '').not.toContain('hunter22')

    await expect(memory.service.workspaceWrite({
      workspacePath: cwd,
      path: 'notes/bad.md',
      content: '# missing frontmatter',
      expectedRevision: null,
    }, signal())).rejects.toMatchObject({
      code: 'memory/invalid-note',
      details: { path: 'notes/bad.md' },
    })
    await expect(memory.service.workspaceWrite({
      workspacePath: cwd,
      path: '../escape.md',
      content: note('Escape', 'Body'),
      expectedRevision: null,
    }, signal())).rejects.toMatchObject({ code: 'memory/invalid-path' })
    await expect(memory.service.workspaceRead({
      workspacePath: cwd,
      path: 'notes/missing.md',
    }, signal())).rejects.toMatchObject({ code: 'memory/note-not-found' })
    await expect(memory.service.workspaceDelete({
      workspacePath: cwd,
      path: 'notes/missing.md',
      expectedRevision: null,
    }, signal())).rejects.toMatchObject({ code: 'memory/note-not-found' })
    await expect(memory.service.workspaceSnapshot({
      workspacePath: join(memory.root, 'missing-directory'),
    }, signal())).rejects.toMatchObject({ code: 'memory/workspace-unavailable' })
    await expect(memory.service.workspaceWrite({
      workspacePath: cwd,
      path: 'notes/invalid.md',
      content: note('Invalid', 'Body'),
      expectedRevision: '',
    }, signal())).rejects.toMatchObject({ code: 'memory/invalid-request', details: { field: 'expectedRevision' } })
  })
})
