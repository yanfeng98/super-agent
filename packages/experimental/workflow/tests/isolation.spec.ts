/** Write-node worktree isolation: per-node checkouts, pinned base, source safety, and no auto-merge. */
import { describe, expect, it } from 'vitest'
import type { SubagentStartRequest } from '@deepseek-ai/dsh-subagent'
import { callWorkflow, setup, text, type WorkflowFixture } from './harness.ts'

function value(result: Awaited<ReturnType<typeof callWorkflow>>): Record<string, unknown> {
  expect(result.isError, text(result)).toBe(false)
  return JSON.parse(text(result)) as Record<string, unknown>
}

function start(fixture: WorkflowFixture, nodes: Record<string, unknown>[]) {
  return callWorkflow(fixture, {
    action: 'start',
    definition: { key: 'isolation', name: 'Isolation', nodes },
  })
}

function sourceOf(fixture: WorkflowFixture): string {
  return fixture.ctx.workingDirectory.get(fixture.agent.session)
}

describe('write-node worktree isolation', () => {
  it('gives each write node its own checkout and leaves read-only nodes in the source checkout', async () => {
    const started: SubagentStartRequest[] = []
    const fixture = await setup({ onStart: (request) => { started.push(request) } })
    const source = sourceOf(fixture)
    const run = value(await start(fixture, [
      { id: 'write', prompt: 'Write the file.', writesFiles: true },
      { id: 'read', prompt: 'Read the file.' },
    ]))
    expect(run.nodes).toEqual([
      { id: 'write', status: 'running', childName: 'agent-1' },
      { id: 'read', status: 'running', childName: 'agent-2' },
    ])
    expect(fixture.worktrees.creations).toHaveLength(1)
    expect(fixture.worktrees.exits).toHaveLength(1)
    expect(started[0]?.cwd).toBe(fixture.worktrees.creations[0]?.path)
    expect(started[1]?.cwd).toBe(source)
    expect(fixture.worktrees.creations[0]?.repositoryRoot).toBe(source)
    expect(sourceOf(fixture)).toBe(source)
  })

  it('keeps concurrent write nodes in distinct worktrees pinned to one commit', async () => {
    const started: SubagentStartRequest[] = []
    const fixture = await setup({ onStart: (request) => { started.push(request) } })
    const source = sourceOf(fixture)
    await start(fixture, [
      { id: 'a', prompt: 'Write A.', writesFiles: true },
      { id: 'b', prompt: 'Write B.', writesFiles: true },
      { id: 'c', prompt: 'Write C.', writesFiles: true },
    ])
    const creations = fixture.worktrees.creations
    expect(creations).toHaveLength(3)
    expect(new Set(creations.map(creation => creation.path)).size).toBe(3)
    expect(new Set(started.map(request => request.cwd)).size).toBe(3)
    expect(creations[0]?.from).toBeUndefined()
    expect(creations[1]?.from).toBe(creations[0]?.baseCommit)
    expect(creations[2]?.from).toBe(creations[0]?.baseCommit)
    expect(fixture.worktrees.exits).toHaveLength(3)
    expect(sourceOf(fixture)).toBe(source)
  })

  it('moves the workspace-write boundary with the node worktree, not the source checkout', async () => {
    const started: SubagentStartRequest[] = []
    const fixture = await setup({ onStart: (request) => { started.push(request) } })
    const source = sourceOf(fixture)
    await start(fixture, [{ id: 'w', prompt: 'Write the report.', writesFiles: true }])
    expect(started[0]?.cwd).toBe(fixture.worktrees.creations[0]?.path)
    expect(started[0]?.cwd).not.toBe(source)
    expect(sourceOf(fixture)).toBe(source)
  })

  it('never auto-merges or issues a commit when the run completes', async () => {
    const fixture = await setup()
    const run = value(await start(fixture, [{ id: 'w', prompt: 'Write.', writesFiles: true }]))
    const verified = value(await callWorkflow(fixture, {
      action: 'verify',
      runId: run.runId as string,
      nodes: [{ id: 'w', evidence: 'read the changed file', result: 'done' }],
    }))
    expect(verified.status).toBe('completed')
    expect(fixture.ctx.tools.getAll().map(tool => tool.name)).not.toContain('commit')
    expect(fixture.worktrees.creations).toHaveLength(1)
    expect(fixture.worktrees.exits).toHaveLength(1)
  })

  it('fails only the node whose worktree could not be created', async () => {
    const started: SubagentStartRequest[] = []
    const fixture = await setup({ failWorktrees: true, onStart: (request) => { started.push(request) } })
    const run = value(await start(fixture, [
      { id: 'w', prompt: 'Write.', writesFiles: true },
      { id: 'r', prompt: 'Read.' },
    ]))
    expect((run.nodes as { status: string }[]).map(node => node.status)).toEqual(['failed', 'running'])
    expect(started.map(request => request.prompt[0])).toEqual([
      { type: 'text', text: 'Read.' },
    ])
    const nodeEvents = fixture.agent.session.snapshotEvents().filter(event => event.type === 'workflow/node')
    expect(nodeEvents[0]?.data).toMatchObject({ node: { id: 'w', status: 'failed' } })
    expect(JSON.stringify(nodeEvents[0]?.data)).toContain('worktree isolation failed')
  })

  it('settles a run whose only write node cannot get a worktree, so retry is available', async () => {
    const fixture = await setup({ failWorktrees: true })
    const run = value(await start(fixture, [{ id: 'w', prompt: 'Write.', writesFiles: true }]))
    expect(run.status).toBe('failed')
    const retried = await callWorkflow(fixture, { action: 'retry', runId: run.runId as string })
    expect(retried.isError).toBe(false)
  })

  it('rejects a non-boolean writesFiles and fingerprints a change to it', async () => {
    const fixture = await setup()
    const bad = await callWorkflow(fixture, {
      action: 'define',
      definition: { key: 'k', name: 'N', nodes: [{ id: 'a', prompt: 'p', writesFiles: 'yes' }] },
    })
    expect(bad.isError).toBe(true)
    expect(text(bad)).toContain('writesFiles')

    const plain = value(await callWorkflow(fixture, {
      action: 'define',
      definition: { key: 'k', name: 'N', nodes: [{ id: 'a', prompt: 'p' }] },
    }))
    const withWorktree = value(await callWorkflow(fixture, {
      action: 'define',
      definition: { key: 'k', name: 'N', nodes: [{ id: 'a', prompt: 'p', writesFiles: true }] },
    }))
    expect(withWorktree.fingerprint).not.toBe(plain.fingerprint)
  })
})
