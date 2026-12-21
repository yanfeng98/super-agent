/** Journal pause, resume, attach, and one-off reads across a runtime restart. */
import { describe, expect, it, vi } from 'vitest'
import { deriveEventMessage } from '@deepseek-ai/dsh-session'
import type { SubagentStartRequest } from '@deepseek-ai/dsh-subagent'
import * as workflow from '../src/index.ts'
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

const definition = (name = 'Journal batch') => ({
  key: 'journal-batch',
  name,
  nodes: [
    { id: 'a', prompt: 'Do A.' },
    { id: 'b', prompt: 'Do B.' },
    { id: 'c', prompt: 'Combine.', dependsOn: ['a', 'b'] },
  ],
})

async function start(fixture: WorkflowFixture, supplied = definition()) {
  return value(await callWorkflow(fixture, { action: 'start', definition: supplied }))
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

async function waitForStatus(
  fixture: WorkflowFixture, runId: string, predicate: (state: Record<string, unknown>) => boolean,
): Promise<void> {
  await vi.waitFor(async () => {
    expect(predicate(await snapshot(fixture, runId))).toBe(true)
  }, { timeout: 3000, interval: 10 })
}

/** Replace the runtime while the Session and its projected log survive. */
async function restart(fixture: WorkflowFixture): Promise<void> {
  await fixture.workflowFiber.dispose()
  await fixture.ctx.plugin(workflow, { provider: 'spawn' })
}

describe('journal resume', () => {
  it('pauses on runtime disposal and resumes by key without redoing completed nodes', async () => {
    const started: SubagentStartRequest[] = []
    const fixture = await setup({ onStart: (request) => { started.push(request) } })
    const run = await start(fixture)
    const runId = run.runId as string
    await waitForStatus(fixture, runId, state => statuses(state).slice(0, 2).every(status => status === 'running'))
    await verifyIds(fixture, runId, ['a'])

    await restart(fixture)
    const paused = await snapshot(fixture, runId)
    expect(paused.status).toBe('paused')
    expect(paused.nodes).toEqual([
      { id: 'a', status: 'completed', verified: true, result: 'result a', childName: 'agent-1' },
      { id: 'b', status: 'pending' },
      { id: 'c', status: 'pending' },
    ])

    const resumed = await start(fixture)
    expect(resumed.runId).toBe(runId)
    expect(resumed.reused).toBe(true)
    expect(resumed.status).toBe('running')
    expect(statuses(resumed)).toEqual(['completed', 'running', 'pending'])
    expect(started).toHaveLength(3)
    expect(started.filter(request => promptText(request) === 'Do A.')).toHaveLength(1)
    expect(started.filter(request => promptText(request) === 'Do B.')).toHaveLength(2)

    await verifyIds(fixture, runId, ['b'])
    expect(statuses(await snapshot(fixture, runId))).toEqual(['completed', 'completed', 'running'])
    expect(started.filter(request => promptText(request) === 'Combine.')).toHaveLength(1)

    const runIds = new Set(fixture.agent.session.snapshotEvents()
      .filter(event => event.type === 'workflow/run')
      .map(event => (event.data as { run: { runId: string } }).run.runId))
    expect([...runIds]).toEqual([runId])
  })

  it('attach rebinds an owned live run and refuses settled or mismatched runs', async () => {
    const started: SubagentStartRequest[] = []
    const fixture = await setup({ onStart: (request) => { started.push(request) } })
    const run = await start(fixture, definition('Attach batch'))
    const runId = run.runId as string
    await restart(fixture)

    const attached = value(await callWorkflow(fixture, {
      action: 'attach', runId, definition: definition('Attach batch'),
    }))
    expect(attached.action).toBe('attach')
    expect(attached.runId).toBe(runId)
    expect(attached.status).toBe('running')
    expect(statuses(attached)).toEqual(['running', 'running', 'pending'])
    expect(started).toHaveLength(4)

    const mismatch = await callWorkflow(fixture, {
      action: 'attach', runId, definition: definition('Different name'),
    })
    expect(mismatch.error?.info).toEqual({ name: 'WorkflowError', code: 'DEFINITION_MISMATCH' })

    const missing = await callWorkflow(fixture, { action: 'attach', runId: 'run-absent' })
    expect(missing.error?.info).toEqual({ name: 'WorkflowError', code: 'RUN_NOT_FOUND' })

    value(await callWorkflow(fixture, { action: 'cancel', runId, reason: 'redirected' }))
    const settled = await callWorkflow(fixture, { action: 'attach', runId })
    expect(settled.error?.info).toEqual({ name: 'WorkflowError', code: 'RUN_NOT_LIVE' })
  })

  it('pauses a live run when the session turn ends by disposal', async () => {
    const fixture = await setup()
    const run = await start(fixture)
    const runId = run.runId as string
    fixture.agent.session.append('turn/end', {
      turn: 1,
      reason: { kind: 'aborted', reason: { kind: 'disposed' } },
    })
    await vi.waitFor(async () => {
      expect((await snapshot(fixture, runId)).status).toBe('paused')
    }, { timeout: 1000, interval: 5 })
    expect(statuses(await snapshot(fixture, runId))).toEqual(['pending', 'pending', 'pending'])
  })

  it('keeps snapshot a one-off read with all run and node state out of model history', async () => {
    const fixture = await setup()
    const run = await start(fixture)
    const runId = run.runId as string
    const workflowEvents = () => fixture.agent.session.snapshotEvents()
      .filter(event => event.type === 'workflow/run' || event.type === 'workflow/node')
    const before = workflowEvents().length

    await snapshot(fixture, runId)
    await snapshot(fixture, runId)
    expect(workflowEvents()).toHaveLength(before)

    await restart(fixture)
    for (const event of workflowEvents()) expect(deriveEventMessage(event)).toBeNull()
  })
})
