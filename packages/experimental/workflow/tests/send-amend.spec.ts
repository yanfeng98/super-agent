/** In-place steering, resident-child revival, and fingerprint-diff amendment. */
import { describe, expect, it, vi } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { MessageId } from '@deepseek-ai/dsh-llm/types'
import type { SubagentStartRequest } from '@deepseek-ai/dsh-subagent'
import { callWorkflow, setup, text, type WorkflowFixture } from './harness.ts'

function value(result: Awaited<ReturnType<typeof callWorkflow>>): Record<string, unknown> {
  expect(result.isError, text(result)).toBe(false)
  return JSON.parse(text(result)) as Record<string, unknown>
}

function statuses(result: Record<string, unknown>): string[] {
  return (result.nodes as { status: string }[]).map(node => node.status)
}

function promptText(request: SubagentStartRequest): string {
  const block = request.prompt[0]
  return block?.type === 'text' ? block.text : ''
}

async function start(fixture: WorkflowFixture, nodes: Record<string, unknown>[], name = 'Recovery batch') {
  return value(await callWorkflow(fixture, {
    action: 'start',
    definition: { key: 'recovery-batch', name, nodes },
  }))
}

async function snapshot(fixture: WorkflowFixture, runId: string) {
  return value(await callWorkflow(fixture, { action: 'snapshot', runId }))
}

async function verifyIds(fixture: WorkflowFixture, runId: string, ids: readonly string[]) {
  return value(await callWorkflow(fixture, {
    action: 'verify',
    runId,
    nodes: ids.map(id => ({ id, evidence: `checked ${id}`, result: `result ${id}` })),
  }))
}

/** Replace only the delivery seam; the rest of the Host stack stays real. */
function steer(fixture: WorkflowFixture) {
  return vi.spyOn(fixture.ctx.subagents, 'sendMessage')
    .mockResolvedValue(brandString<MessageId>('inbox-message-1'))
}

function deliveredText(spy: ReturnType<typeof steer>): string {
  const content = spy.mock.calls[0]?.[2] ?? []
  const block = content[0]
  return block?.type === 'text' ? block.text : ''
}

describe('send', () => {
  it('steers a running child in place without starting another activation', async () => {
    const started: SubagentStartRequest[] = []
    const fixture = await setup({ onStart: (request) => { started.push(request) } })
    const run = await start(fixture, [{ id: 'a', prompt: 'Do A.' }])
    const runId = run.runId as string
    const send = steer(fixture)

    const sent = value(await callWorkflow(fixture, {
      action: 'send', runId, nodeId: 'a', message: 'Narrow the scope to unit tests.',
    }))

    expect(sent.action).toBe('send')
    expect(sent.nodeId).toBe('a')
    expect(sent.messageId).toBe('inbox-message-1')
    expect(sent.revived).toBeUndefined()
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0]?.[0]).toBe(fixture.agent)
    expect(deliveredText(send)).toBe('Narrow the scope to unit tests.')
    expect(started).toHaveLength(1)
    expect(statuses(await snapshot(fixture, runId))).toEqual(['running'])
  })

  it('revives a finished resident child with its prior result as context', async () => {
    const fixture = await setup()
    const run = await start(fixture, [{ id: 'a', prompt: 'Do A.' }])
    const runId = run.runId as string
    await verifyIds(fixture, runId, ['a'])
    const send = steer(fixture)

    const sent = value(await callWorkflow(fixture, {
      action: 'send', runId, nodeId: 'a', message: 'Re-check the migration path.',
    }))

    expect(sent.revived).toBe(true)
    const text = deliveredText(send)
    expect(text).toContain('result a')
    expect(text).toContain('Re-check the migration path.')
  })

  it('refuses a node with no child and a child that cannot be continued', async () => {
    const fixture = await setup()
    const run = await start(fixture, [
      { id: 'a', prompt: 'Do A.' },
      { id: 'b', prompt: 'Wait.', dependsOn: ['a'] },
    ])
    const runId = run.runId as string

    const pending = await callWorkflow(fixture, {
      action: 'send', runId, nodeId: 'b', message: 'wake up',
    })
    expect(pending.error?.info).toEqual({ name: 'WorkflowError', code: 'NODE_NOT_CONTINUABLE' })

    const external = await callWorkflow(fixture, {
      action: 'send', runId, nodeId: 'a', message: 'narrow scope',
    })
    expect(external.error?.info).toEqual({ name: 'WorkflowError', code: 'NODE_NOT_CONTINUABLE' })
  })

  it('rejects an empty message and an unknown node with typed codes', async () => {
    const fixture = await setup()
    const run = await start(fixture, [{ id: 'a', prompt: 'Do A.' }])
    const runId = run.runId as string

    const empty = await callWorkflow(fixture, { action: 'send', runId, nodeId: 'a', message: '  ' })
    expect(empty.error?.info).toEqual({ name: 'ToolArgsError', code: 'INVALID_ARGS' })

    const unknown = await callWorkflow(fixture, {
      action: 'send', runId, nodeId: 'missing', message: 'hello',
    })
    expect(unknown.error?.info).toEqual({ name: 'WorkflowError', code: 'NODE_NOT_FOUND' })
  })
})

describe('amend', () => {
  it('re-runs changed nodes and transitive dependents while keeping cached results', async () => {
    const started: SubagentStartRequest[] = []
    const fixture = await setup({ onStart: (request) => { started.push(request) } })
    const run = await start(fixture, [
      { id: 'a', prompt: 'Do A.' },
      { id: 'b', prompt: 'Do B.' },
      { id: 'c', prompt: 'Combine.', dependsOn: ['a', 'b'] },
    ])
    const runId = run.runId as string
    await verifyIds(fixture, runId, ['a', 'b'])
    await verifyIds(fixture, runId, ['c'])
    expect(started).toHaveLength(3)

    const amended = value(await callWorkflow(fixture, {
      action: 'amend',
      runId,
      definition: {
        key: 'recovery-batch',
        name: 'Recovery batch',
        nodes: [
          { id: 'a', prompt: 'Do A with revised scope.' },
          { id: 'b', prompt: 'Do B.' },
          { id: 'c', prompt: 'Combine.', dependsOn: ['a', 'b'] },
        ],
      },
    }))

    expect(amended.changedNodes).toEqual(['a', 'c'])
    expect(statuses(amended)).toEqual(['running', 'completed', 'pending'])
    expect(amended.nodes).toEqual([
      { id: 'a', status: 'running', childName: 'agent-4' },
      { id: 'b', status: 'completed', verified: true, result: 'result b', childName: 'agent-2' },
      { id: 'c', status: 'pending' },
    ])
    expect(started).toHaveLength(4)
    expect(promptText(started[3]!)).toBe('Do A with revised scope.')

    await verifyIds(fixture, runId, ['a'])
    expect(started).toHaveLength(5)
    expect(promptText(started[4]!)).toBe('Combine.')
    expect(statuses(await snapshot(fixture, runId))).toEqual(['completed', 'completed', 'running'])
  })

  it('does not re-run any node when only load_skills changed', async () => {
    const started: SubagentStartRequest[] = []
    const fixture = await setup({ onStart: (request) => { started.push(request) } })
    const run = await start(fixture, [{ id: 'a', prompt: 'Do A.' }])
    const runId = run.runId as string
    await verifyIds(fixture, runId, ['a'])

    const amended = value(await callWorkflow(fixture, {
      action: 'amend',
      runId,
      definition: {
        key: 'recovery-batch',
        name: 'Recovery batch',
        nodes: [{ id: 'a', prompt: 'Do A.', load_skills: ['migration-review'] }],
      },
    }))

    expect(amended.changedNodes).toEqual([])
    expect(statuses(amended)).toEqual(['completed'])
    expect(started).toHaveLength(1)
  })

  it('asks and persists person-only decisions added by an amendment', async () => {
    const fixture = await setup({ answer: { answers: [{ id: 'scope', selected: ['Proceed'] }] } })
    const run = await start(fixture, [{ id: 'a', prompt: 'Do A.' }])
    const runId = run.runId as string
    await verifyIds(fixture, runId, ['a'])

    const amended = value(await callWorkflow(fixture, {
      action: 'amend',
      runId,
      definition: {
        key: 'recovery-batch',
        name: 'Recovery batch',
        nodes: [{ id: 'a', prompt: 'Do A.' }],
        decisions: [{ id: 'scope', question: 'Approve this scope?' }],
      },
    }))

    expect(amended.changedNodes).toEqual([])
    expect(fixture.questions.asks).toHaveLength(1)
    const runEvents = fixture.agent.session.snapshotEvents().filter(event => event.type === 'workflow/run')
    expect(JSON.stringify(runEvents[runEvents.length - 1]?.data)).toContain('Approve this scope?')
  })

  it('adds new nodes, drops removed ones, and refuses changing a running node', async () => {
    const started: SubagentStartRequest[] = []
    const fixture = await setup({ onStart: (request) => { started.push(request) } })
    const run = await start(fixture, [
      { id: 'a', prompt: 'Do A.' },
      { id: 'b', prompt: 'Do B.' },
    ])
    const runId = run.runId as string

    const running = await callWorkflow(fixture, {
      action: 'amend',
      runId,
      definition: {
        key: 'recovery-batch',
        name: 'Recovery batch',
        nodes: [{ id: 'a', prompt: 'Do A differently.' }, { id: 'b', prompt: 'Do B.' }],
      },
    })
    expect(running.error?.info).toEqual({ name: 'WorkflowError', code: 'NODE_STILL_RUNNING' })

    const removingRunning = await callWorkflow(fixture, {
      action: 'amend',
      runId,
      definition: {
        key: 'recovery-batch',
        name: 'Recovery batch',
        nodes: [{ id: 'a', prompt: 'Do A.' }],
      },
    })
    expect(removingRunning.error?.info).toEqual({ name: 'WorkflowError', code: 'NODE_STILL_RUNNING' })

    await verifyIds(fixture, runId, ['a', 'b'])
    const amended = value(await callWorkflow(fixture, {
      action: 'amend',
      runId,
      definition: {
        key: 'recovery-batch',
        name: 'Recovery batch',
        nodes: [
          { id: 'a', prompt: 'Do A differently.' },
          { id: 'c', prompt: 'New work.', dependsOn: ['a'] },
        ],
      },
    }))

    expect(amended.changedNodes).toEqual(['a', 'c'])
    expect(statuses(amended)).toEqual(['running', 'pending'])
    expect(started).toHaveLength(3)
  })
})
