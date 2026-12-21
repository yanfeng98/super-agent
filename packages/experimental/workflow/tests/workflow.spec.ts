/** Workflow tool surface, idempotent start, category delegation, log-only state, and verification. */
import { describe, expect, it } from 'vitest'
import { deriveEventMessage } from '@deepseek-ai/dsh-session'
import type { SubagentStartRequest } from '@deepseek-ai/dsh-subagent'
import { DELEGATION_CATEGORIES } from '@deepseek-ai/dsh-tool-subagent/category'
import { callWorkflow, setup, text, type WorkflowFixture } from './harness.ts'

const definition = (overrides: Record<string, unknown> = {}) => ({
  key: 'review-batch',
  name: 'Review the batch',
  nodes: [{ id: 'a', prompt: 'Read the report and summarize it.', category: 'deep-analysis' }],
  ...overrides,
})

function value(result: Awaited<ReturnType<typeof callWorkflow>>): Record<string, unknown> {
  expect(result.isError, text(result)).toBe(false)
  return JSON.parse(text(result)) as Record<string, unknown>
}

async function start(fixture: WorkflowFixture, args: Record<string, unknown> = {}) {
  return value(await callWorkflow(fixture, { action: 'start', definition: definition(), ...args }))
}

describe('workflow bundle surface', () => {
  it('registers one action tool and one status command with input kept out of the log', async () => {
    const fixture = await setup()
    const schema = fixture.ctx.tools.getAll().find(tool => tool.name === 'workflow')
    expect((schema?.parameters.properties as Record<string, unknown> | undefined)?.action).toMatchObject({
      type: 'string',
      enum: ['define', 'start', 'attach', 'snapshot', 'verify', 'retry', 'cancel', 'send', 'amend'],
    })
    expect(fixture.commands.registered.map(command => command.name)).toContain('workflow')
    expect(fixture.commands.registered.find(command => command.name === 'workflow')?.recordInput).toBe(false)
  })

  it('removes the tool and command when the workflow plugin is disabled', async () => {
    const fixture = await setup()
    expect(fixture.ctx.tools.getAll().some(tool => tool.name === 'workflow')).toBe(true)
    expect(fixture.commands.registered.some(command => command.name === 'workflow')).toBe(true)
    await fixture.workflowFiber.dispose()
    expect(fixture.ctx.tools.getAll().some(tool => tool.name === 'workflow')).toBe(false)
    expect(fixture.commands.registered.some(command => command.name === 'workflow')).toBe(false)
    expect(fixture.commands.find(fixture.agent, 'workflow')).toBeUndefined()
  })

  it('rejects an invalid definition before any child starts', async () => {
    const started: SubagentStartRequest[] = []
    const fixture = await setup({ onStart: (request) => { started.push(request) } })
    const result = await callWorkflow(fixture, {
      action: 'define',
      definition: {
        key: 'bad',
        name: 'Bad',
        nodes: [{ id: 'a', prompt: 'a' }, { id: 'b', prompt: 'b', dependsOn: ['missing'] }],
      },
    })
    expect(result.isError).toBe(true)
    expect(result.error?.info).toEqual({ name: 'ToolArgsError', code: 'INVALID_ARGS' })
    expect(text(result)).toContain('depends on unknown node')
    expect(started).toHaveLength(0)
  })
})

describe('single node start', () => {
  it('delegates to an in-process child with category guidance and an unchanged model route', async () => {
    const started: SubagentStartRequest[] = []
    const fixture = await setup({ reply: 'the report is green', onStart: (request) => { started.push(request) } })
    const run = await start(fixture)
    expect(started).toHaveLength(1)
    const category = DELEGATION_CATEGORIES.find(entry => entry.id === 'deep-analysis')
    expect(started[0]?.prompt).toEqual([{ type: 'text', text: `Read the report and summarize it.\n\n${category?.prompt}` }])
    expect(started[0]?.agentOptions).toBeUndefined()
    expect(started[0]?.agentPreset).toBeUndefined()
    expect(run.status).toBe('running')
    expect(run.reused).toBe(false)
    expect(run.nodes).toEqual([{ id: 'a', status: 'running', childName: 'agent-1' }])
  })

  it('reuses the run for the same key and definition without a second child', async () => {
    const started: SubagentStartRequest[] = []
    const fixture = await setup({ onStart: (request) => { started.push(request) } })
    const first = await start(fixture)
    const second = await start(fixture)
    expect(second.runId).toBe(first.runId)
    expect(second.reused).toBe(true)
    expect(started).toHaveLength(1)
  })

  it('records run and node state as log-only events absent from model history', async () => {
    const fixture = await setup()
    await start(fixture)
    const events = fixture.agent.session.snapshotEvents().filter(event => (
      event.type === 'workflow/run' || event.type === 'workflow/node'
    ))
    expect(events.map(event => event.type)).toEqual(['workflow/run', 'workflow/node'])
    for (const event of events) expect(deriveEventMessage(event)).toBeNull()
  })
})

describe('verification and the human decision gate', () => {
  it('keeps the run unverified until the main agent records a real check, and never commits', async () => {
    const fixture = await setup()
    const run = await start(fixture)
    expect(value(await callWorkflow(fixture, { action: 'snapshot', key: 'review-batch' })).status).toBe('running')
    expect(fixture.ctx.tools.getAll().map(tool => tool.name)).not.toContain('commit')
    const verified = value(await callWorkflow(fixture, {
      action: 'verify',
      runId: run.runId,
      nodes: [{ id: 'a', evidence: 'pnpm exec vitest run --maxWorkers=2', result: 'the report is green' }],
    }))
    expect(verified.status).toBe('completed')
    expect(verified.nodes).toEqual([{ id: 'a', status: 'completed', childName: 'agent-1', verified: true, result: 'the report is green' }])
  })

  it('asks person-only decisions from the main session before starting a dependent node', async () => {
    const started: SubagentStartRequest[] = []
    const decisions = [{ id: 'scope', question: 'Approve this scope?', options: [{ label: 'Proceed' }] }]
    const fixture = await setup({
      answer: { answers: [{ id: 'scope', selected: ['Proceed'] }] },
      onStart: (request) => { started.push(request) },
    })
    const run = value(await callWorkflow(fixture, {
      action: 'start',
      definition: definition({
        decisions,
        nodes: [
          { id: 'a', prompt: 'first' },
          { id: 'b', prompt: 'second', dependsOn: ['a'] },
        ],
      }),
    }))
    expect(fixture.questions.asks).toHaveLength(1)
    expect(started).toHaveLength(1)
    expect(run.nodes).toEqual([
      { id: 'a', status: 'running', childName: 'agent-1' },
      { id: 'b', status: 'pending' },
    ])
  })

  it('does not start a run when a required decision has no answer', async () => {
    const started: SubagentStartRequest[] = []
    const fixture = await setup({ failQuestions: true, onStart: (request) => { started.push(request) } })
    const result = await callWorkflow(fixture, {
      action: 'start',
      definition: definition({ decisions: [{ id: 'scope', question: 'Approve this scope?' }] }),
    })
    expect(result.isError).toBe(true)
    expect(result.error?.info).toEqual({ name: 'WorkflowError', code: 'DECISION_UNANSWERED' })
    expect(started).toHaveLength(0)
    expect(fixture.agent.session.snapshotEvents().some(event => event.type === 'workflow/run')).toBe(false)
  })

  it('treats a changed decision as a different definition instead of reusing the run', async () => {
    const fixture = await setup({ answer: { answers: [{ id: 'scope', selected: ['Proceed'] }] } })
    const first = await start(fixture)
    const changed = value(await callWorkflow(fixture, {
      action: 'start',
      definition: definition({ decisions: [{ id: 'scope', question: 'Approve this scope?' }] }),
    }))
    expect(changed.runId).not.toBe(first.runId)
    expect(changed.reused).toBe(false)
    expect(fixture.questions.asks).toHaveLength(1)
  })

  it('refuses to verify a node whose child never ran', async () => {
    const fixture = await setup()
    const run = value(await callWorkflow(fixture, {
      action: 'start',
      definition: definition({ nodes: [
        { id: 'a', prompt: 'first' },
        { id: 'b', prompt: 'second', dependsOn: ['a'] },
      ] }),
    }))
    const result = await callWorkflow(fixture, {
      action: 'verify', runId: run.runId, nodes: [{ id: 'b', evidence: 'checked' }],
    })
    expect(result.error?.info).toEqual({ name: 'WorkflowError', code: 'NODE_NOT_RUNNING' })
  })

  it('renders status through the command without model history', async () => {
    const fixture = await setup()
    await start(fixture)
    const command = fixture.commands.registered.find(entry => entry.name === 'workflow')
    const result = command?.handler({ agent: fixture.agent })
    expect(result?.kind).toBe('success')
    expect(result?.text).toContain('review-batch')
    expect(result?.text).toContain('0/1 verified')
  })
})
