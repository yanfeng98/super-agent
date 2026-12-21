/** Dependency-ordered waves, bounded concurrency, and handoff-file prompts. */
import { describe, expect, it } from 'vitest'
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

function nodes(ids: readonly string[]): Record<string, unknown>[] {
  return ids.map(id => ({ id, prompt: `Do ${id}.` }))
}

async function startWith(fixture: WorkflowFixture, definitionNodes: Record<string, unknown>[]) {
  return value(await callWorkflow(fixture, {
    action: 'start',
    definition: { key: 'wave-batch', name: 'Wave batch', nodes: definitionNodes },
  }))
}

async function verifyIds(fixture: WorkflowFixture, runId: string, ids: readonly string[]) {
  return value(await callWorkflow(fixture, {
    action: 'verify',
    runId,
    nodes: ids.map(id => ({ id, evidence: `checked ${id}`, result: `result ${id}` })),
  }))
}

async function snapshot(fixture: WorkflowFixture, runId: string) {
  return value(await callWorkflow(fixture, { action: 'snapshot', runId }))
}

describe('dependency-ordered waves', () => {
  it('starts independent nodes together and waits for every prerequisite before the dependent node', async () => {
    const started: SubagentStartRequest[] = []
    const fixture = await setup({ onStart: (request) => { started.push(request) } })
    const run = await startWith(fixture, [
      { id: 'a', prompt: 'Write part A.' },
      { id: 'b', prompt: 'Write part B.' },
      { id: 'c', prompt: 'Read the handoff files and combine A and B.', dependsOn: ['a', 'b'] },
    ])
    expect(statuses(run)).toEqual(['running', 'running', 'pending'])
    expect(started.map(promptText)).toEqual(['Write part A.', 'Write part B.'])

    const verified = await verifyIds(fixture, run.runId as string, ['a', 'b'])
    expect(statuses(verified)).toEqual(['completed', 'completed', 'running'])
    expect(started.map(promptText)).toEqual([
      'Write part A.',
      'Write part B.',
      'Read the handoff files and combine A and B.',
    ])
  })

  it('holds a dependent node pending while one prerequisite is still running', async () => {
    const started: SubagentStartRequest[] = []
    const fixture = await setup({ onStart: (request) => { started.push(request) } })
    const run = await startWith(fixture, [
      { id: 'a', prompt: 'Write part A.' },
      { id: 'b', prompt: 'Write part B.' },
      { id: 'c', prompt: 'Combine.', dependsOn: ['a', 'b'] },
    ])

    await verifyIds(fixture, run.runId as string, ['a'])
    expect(statuses(await snapshot(fixture, run.runId as string)))
      .toEqual(['completed', 'running', 'pending'])
    expect(started).toHaveLength(2)
  })

  it('delegates a shared dependent once when two prerequisites are verified concurrently', async () => {
    const started: SubagentStartRequest[] = []
    const fixture = await setup({ onStart: (request) => { started.push(request) } })
    const run = await startWith(fixture, [
      { id: 'a', prompt: 'Write A.' },
      { id: 'b', prompt: 'Write B.' },
      { id: 'c', prompt: 'Combine.', dependsOn: ['a', 'b'] },
    ])
    const runId = run.runId as string
    await Promise.all([verifyIds(fixture, runId, ['a']), verifyIds(fixture, runId, ['b'])])
    expect(started.map(promptText)).toEqual(['Write A.', 'Write B.', 'Combine.'])
    expect(statuses(await snapshot(fixture, runId))).toEqual(['completed', 'completed', 'running'])
  })

  it('passes handoff file names through the child prompt without injecting prerequisite data', async () => {
    const started: SubagentStartRequest[] = []
    const fixture = await setup({ onStart: (request) => { started.push(request) } })
    const upstream = 'Write the summary to workflow-handoff.md.'
    const downstream = 'Read workflow-handoff.md and continue.'
    const run = await startWith(fixture, [
      { id: 'upstream', prompt: upstream },
      { id: 'downstream', prompt: downstream, dependsOn: ['upstream'] },
    ])

    expect(promptText(started[0]!)).toBe(upstream)
    expect(promptText(started[0]!)).not.toContain('downstream')
    await verifyIds(fixture, run.runId as string, ['upstream'])
    expect(promptText(started[1]!)).toBe(downstream)
    expect(promptText(started[1]!)).not.toContain('result upstream')
  })

  it('queues nodes beyond the configured cap and starts them as slots free', async () => {
    const started: SubagentStartRequest[] = []
    const fixture = await setup({ maxActiveNodes: 2, onStart: (request) => { started.push(request) } })
    const run = await startWith(fixture, nodes(['a', 'b', 'c', 'd', 'e']))
    expect(statuses(run)).toEqual(['running', 'running', 'pending', 'pending', 'pending'])
    expect(started).toHaveLength(2)

    await verifyIds(fixture, run.runId as string, ['a', 'b'])
    expect(statuses(await snapshot(fixture, run.runId as string)))
      .toEqual(['completed', 'completed', 'running', 'running', 'pending'])
    expect(started).toHaveLength(4)

    await verifyIds(fixture, run.runId as string, ['c', 'd'])
    expect(statuses(await snapshot(fixture, run.runId as string)))
      .toEqual(['completed', 'completed', 'completed', 'completed', 'running'])
    expect(started).toHaveLength(5)
  })

  it('bounds waves by live subagent capacity when it is below the workflow cap', async () => {
    let release!: () => void
    const held = new Promise<void>((resolve) => { release = resolve })
    const fixture = await setup({
      maxActiveNodes: 4,
      maxActiveSubagents: 2,
      onStart: () => held,
    })
    try {
      const run = await startWith(fixture, nodes(['a', 'b', 'c', 'd']))
      expect(statuses(run)).toEqual(['running', 'running', 'pending', 'pending'])
      expect(fixture.ctx.subagents.capacityOf(fixture.agent)).toEqual({ running: 2, limit: 2 })
    } finally {
      release()
    }
  })
})
