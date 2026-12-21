/** Retry recovery, typed refusals, and cancel with a recorded reason. */
import { describe, expect, it, vi } from 'vitest'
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

function failOnce(id: string): (request: SubagentStartRequest) => Promise<void> | undefined {
  let failed = false
  return (request) => {
    if (request.label !== id || failed) return undefined
    failed = true
    // Reject the deferred result, not `start()`: the child must be published so
    // the runtime can fold its failure into node state.
    return Promise.reject(new Error('transient child failure'))
  }
}

async function start(fixture: WorkflowFixture, nodes: Record<string, unknown>[]) {
  return value(await callWorkflow(fixture, {
    action: 'start',
    definition: { key: 'recovery-batch', name: 'Recovery batch', nodes },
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

async function waitForStatus(
  fixture: WorkflowFixture, runId: string, predicate: (state: Record<string, unknown>) => boolean,
): Promise<void> {
  await vi.waitFor(async () => {
    expect(predicate(await snapshot(fixture, runId))).toBe(true)
  }, { timeout: 3000, interval: 10 })
}

describe('retry', () => {
  it('re-attempts a failed node with an edited prompt and reuses completed results', async () => {
    const started: SubagentStartRequest[] = []
    const failA = failOnce('a')
    const fixture = await setup({
      onStart: (request) => {
        started.push(request)
        return failA(request)
      },
    })
    const run = await start(fixture, [
      { id: 'a', prompt: 'Do A.' },
      { id: 'b', prompt: 'Do B.' },
      { id: 'c', prompt: 'Combine.', dependsOn: ['a', 'b'] },
    ])
    const runId = run.runId as string
    await waitForStatus(fixture, runId, state => statuses(state)[0] === 'failed')
    expect(statuses(await snapshot(fixture, runId))).toEqual(['failed', 'running', 'skipped'])
    await verifyIds(fixture, runId, ['b'])

    const retried = value(await callWorkflow(fixture, {
      action: 'retry', runId, prompts: [{ id: 'a', prompt: 'Do A again with corrected scope.' }],
    }))
    expect(retried.status).toBe('running')
    expect(statuses(retried)).toEqual(['running', 'completed', 'pending'])
    expect(retried.nodes).toEqual([
      { id: 'a', status: 'running', childName: 'agent-3' },
      { id: 'b', status: 'completed', verified: true, result: 'result b', childName: 'agent-2' },
      { id: 'c', status: 'pending' },
    ])
    expect(started).toHaveLength(3)
    expect(promptText(started[2]!)).toBe('Do A again with corrected scope.')
    expect(JSON.stringify(fixture.agent.session.snapshotEvents().filter(event => event.type === 'workflow/node')))
      .toContain('Do A again with corrected scope.')
    expect(started.filter(request => promptText(request) === 'Do B.')).toHaveLength(1)

    await verifyIds(fixture, runId, ['a'])
    expect(started).toHaveLength(4)
    expect(promptText(started[3]!)).toBe('Combine.')
    expect(statuses(await snapshot(fixture, runId))).toEqual(['completed', 'completed', 'running'])
  })

  it('retries a cancelled node after a cancelled run', async () => {
    const fixture = await setup()
    const run = await start(fixture, [{ id: 'a', prompt: 'Do A.' }])
    const runId = run.runId as string
    value(await callWorkflow(fixture, { action: 'cancel', runId, reason: 'redirected' }))
    const retried = value(await callWorkflow(fixture, { action: 'retry', runId }))
    expect(retried.status).toBe('running')
    expect(statuses(retried)).toEqual(['running'])
  })

  it('refuses a completed node, a running run, and an unknown node with typed codes', async () => {
    const fixture = await setup()
    const run = await start(fixture, [{ id: 'a', prompt: 'Do A.' }])
    const runId = run.runId as string

    const running = await callWorkflow(fixture, { action: 'retry', runId })
    expect(running.error?.info).toEqual({ name: 'WorkflowError', code: 'RUN_STILL_RUNNING' })

    await verifyIds(fixture, runId, ['a'])
    const completed = await callWorkflow(fixture, { action: 'retry', runId, nodeIds: ['a'] })
    expect(completed.error?.info).toEqual({ name: 'WorkflowError', code: 'NODE_ALREADY_COMPLETED' })

    const unknown = await callWorkflow(fixture, { action: 'retry', runId, nodeIds: ['missing'] })
    expect(unknown.error?.info).toEqual({ name: 'WorkflowError', code: 'NODE_NOT_FOUND' })

    const missingRun = await callWorkflow(fixture, { action: 'retry', runId: 'run-absent' })
    expect(missingRun.error?.info).toEqual({ name: 'WorkflowError', code: 'RUN_NOT_FOUND' })
  })

  it('refuses a skipped node unless the same batch retries its failed ancestor', async () => {
    const started: SubagentStartRequest[] = []
    const failA = failOnce('a')
    const fixture = await setup({
      onStart: (request) => {
        started.push(request)
        return failA(request)
      },
    })
    const run = await start(fixture, [
      { id: 'a', prompt: 'Do A.' },
      { id: 'b', prompt: 'Combine.', dependsOn: ['a'] },
    ])
    const runId = run.runId as string
    await waitForStatus(fixture, runId, state => state.status === 'failed')

    const skipped = await callWorkflow(fixture, { action: 'retry', runId, nodeIds: ['b'] })
    expect(skipped.error?.info).toEqual({ name: 'WorkflowError', code: 'NODE_SKIPPED' })
    expect(started).toHaveLength(1)

    const retried = value(await callWorkflow(fixture, { action: 'retry', runId, nodeIds: ['a', 'b'] }))
    expect(statuses(retried)).toEqual(['running', 'pending'])
    expect(started).toHaveLength(2)
    expect(promptText(started[1]!)).toBe('Do A.')
  })
})

describe('cancel', () => {
  it('records the reason in log-only events and stops the run from advancing', async () => {
    const started: SubagentStartRequest[] = []
    const fixture = await setup({ onStart: (request) => { started.push(request) } })
    const run = await start(fixture, [
      { id: 'a', prompt: 'Do A.' },
      { id: 'b', prompt: 'Do B.' },
    ])
    const runId = run.runId as string
    const cancelled = value(await callWorkflow(fixture, {
      action: 'cancel', runId, reason: 'scope changed',
    }))
    expect(cancelled.status).toBe('cancelled')
    expect(cancelled.reason).toBe('scope changed')
    expect(statuses(cancelled)).toEqual(['cancelled', 'cancelled'])

    const events = fixture.agent.session.snapshotEvents().filter(event => (
      event.type === 'workflow/node' || event.type === 'workflow/run'
    ))
    expect(JSON.stringify(events)).toContain('Cancelled: scope changed')

    const verify = await callWorkflow(fixture, {
      action: 'verify', runId, nodes: [{ id: 'a', evidence: 'late check' }],
    })
    expect(verify.error?.info).toEqual({ name: 'WorkflowError', code: 'RUN_NOT_RUNNING' })
    expect(started).toHaveLength(2)

    const again = await callWorkflow(fixture, { action: 'cancel', runId, reason: 'again' })
    expect(again.error?.info).toEqual({ name: 'WorkflowError', code: 'RUN_NOT_RUNNING' })
  })

  it('requires a non-empty reason and a known run', async () => {
    const fixture = await setup()
    const run = await start(fixture, [{ id: 'a', prompt: 'Do A.' }])
    const missingReason = await callWorkflow(fixture, { action: 'cancel', runId: run.runId, reason: '  ' })
    expect(missingReason.isError).toBe(true)
    expect(missingReason.error?.info).toEqual({ name: 'ToolArgsError', code: 'INVALID_ARGS' })
    expect(text(missingReason)).toContain('cancel.reason')

    const unknown = await callWorkflow(fixture, { action: 'cancel', runId: 'run-absent', reason: 'stop' })
    expect(unknown.error?.info).toEqual({ name: 'WorkflowError', code: 'RUN_NOT_FOUND' })
  })
})
