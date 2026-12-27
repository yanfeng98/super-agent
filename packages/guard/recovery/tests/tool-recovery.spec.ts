import { describe, expect, it, onTestFinished } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createUserMessage, HarnessError } from '@deepseek-ai/dsh-llm'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import { provideWorkingDirectoryFixture } from '@deepseek-ai/dsh-agent-loop-testkit'
import { defineContentToolFixture, executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import { brandString } from '@deepseek-ai/dsh-brand'
import ToolRuntime, { ToolArgsError } from '@deepseek-ai/dsh-tools'
import type { ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import type { Agent } from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import type { SessionEvent, SessionId } from '@deepseek-ai/dsh-session'
import { MockAdapter, textResponse, toolCallResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'
import * as ToolRecovery from '@deepseek-ai/dsh-tool-recovery'

const signal = new AbortController().signal

async function setup(): Promise<Context> {
  const ctx = new Context()
  provideWorkingDirectoryFixture(ctx)
  await ctx.plugin(PersistedSessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(NativeToolRegistry)
  await ctx.plugin(ToolRecovery)
  return ctx
}

function registerFailure(ctx: Context, name: string, failure: () => unknown): void {
  ctx.tools.register(defineContentToolFixture({
    name,
    description: 'test',
    parameters: {},
    async execute() { throw failure() },
  }))
}

async function invoke(
  ctx: Context,
  name: string,
  args: unknown,
  agent: object | null = { session: {} },
): Promise<ToolExecutionResult> {
  return executeToolFixture(ctx, {
    signal,
    callId: brandString<ToolCallId>(`call-${Math.random().toString(36).slice(2)}`),
    name,
    arguments: args,
    ...agent === null ? {} : { agent: agent as never },
  })
}

function contexts(result: ToolExecutionResult): { text: string; source: unknown }[] {
  return (result.additionalContexts ?? []).map(message => ({
    text: message.content.map(block => block.type === 'text' ? block.text : '').join(''),
    source: message.source,
  }))
}

describe('malformed and invalid arguments', () => {
  it('advises correcting JSON when raw string arguments failed validation', async () => {
    const ctx = await setup()
    onTestFinished(async () => { await ctx.fiber.dispose() })
    registerFailure(ctx, 'reader', () => new ToolArgsError(['"value" must be an object']))
    const result = await invoke(ctx, 'reader', '{invalid')
    expect(result.isError).toBe(true)
    expect(contexts(result)).toEqual([{
      text: expect.stringContaining('single valid JSON object') as string,
      source: { kind: 'tool-recovery', form: 'notice', summary: 'tool arguments JSON repair' },
    }])
  })

  it('advises fixing schema violations for typed argument errors', async () => {
    const ctx = await setup()
    onTestFinished(async () => { await ctx.fiber.dispose() })
    registerFailure(ctx, 'reader', () => new ToolArgsError(['missing required property "path"']))
    const result = await invoke(ctx, 'reader', { wrong: 1 })
    expect(contexts(result)[0]?.text).toContain('declared schema')
    expect(contexts(result)[0]?.source).toEqual({ kind: 'tool-recovery', form: 'notice', summary: 'tool argument schema mismatch' })
  })

  it('adds nothing to successful results', async () => {
    const ctx = await setup()
    onTestFinished(async () => { await ctx.fiber.dispose() })
    ctx.tools.register(defineContentToolFixture({
      name: 'ok', description: 'test', parameters: {},
      async execute() { return [{ type: 'text', text: 'done' }] },
    }))
    const result = await invoke(ctx, 'ok', {})
    expect(result.isError).toBe(false)
    expect(result.additionalContexts).toBeUndefined()
  })
})

describe('editing failures', () => {
  it('advises re-reading after an edit mismatch', async () => {
    const ctx = await setup()
    onTestFinished(async () => { await ctx.fiber.dispose() })
    registerFailure(ctx, 'edit', () => new HarnessError('old_string was not found', 'FS_EDIT_NOT_FOUND'))
    const result = await invoke(ctx, 'edit', { file_path: 'a.txt' })
    expect(contexts(result)[0]).toMatchObject({
      source: { kind: 'tool-recovery', form: 'notice', summary: 'edit text did not match' },
    })
    expect(contexts(result)[0]?.text).toContain('Re-read the file')
  })

  it('advises using updated anchors after a hashline mismatch', async () => {
    const ctx = await setup()
    onTestFinished(async () => { await ctx.fiber.dispose() })
    registerFailure(ctx, 'hashline_edit', () => new HarnessError('1 line has changed', 'HASHLINE_MISMATCH'))
    const result = await invoke(ctx, 'hashline_edit', { file_path: 'a.txt' })
    expect(contexts(result)[0]?.text).toContain('updated LINE#HASH anchors')
    expect(contexts(result)[0]?.source).toEqual({ kind: 'tool-recovery', form: 'notice', summary: 'hashline anchor mismatch' })
  })

  it('advises regenerating a rejected patch', async () => {
    const ctx = await setup()
    onTestFinished(async () => { await ctx.fiber.dispose() })
    registerFailure(ctx, 'apply_patch', () => new HarnessError('hunk does not match', 'FS_PATCH_MISMATCH'))
    const result = await invoke(ctx, 'apply_patch', { input: '*** Begin Patch' })
    expect(contexts(result)[0]?.source).toEqual({ kind: 'tool-recovery', form: 'notice', summary: 'patch rejected before changes' })
    expect(contexts(result)[0]?.text).toContain('fresh patch')
  })
})


function waitForIdle(ctx: Context, agent: Agent): Promise<void> {
  return new Promise((resolve) => {
    const dispose = ctx.on('agent/status', ({ agent: subject, status }) => {
      if (subject === agent && status === 'idle') {
        dispose()
        resolve()
      }
    })
  })
}

describe('agent-loop delivery', () => {
  it('logs recovery advice as a user message after the failed tool result', async () => {
    const ctx = new Context()
    onTestFinished(async () => { await ctx.fiber.dispose() })
    await mountAgentLoopTestDependencies(ctx)
    await ctx.plugin(AgentLoop, {})
    await ctx.plugin(ToolRecovery)
    ctx.tools.register(defineContentToolFixture({
      name: 'edit',
      description: 'test',
      parameters: {},
      async execute() { throw new HarnessError('old_string was not found', 'FS_EDIT_NOT_FOUND') },
    }))
    const adapter = new MockAdapter([
      toolCallResponse('c1', 'edit', { file_path: 'a.txt' }),
      textResponse('done'),
    ])
    ctx.llm.registerAdapter(['mock'], adapter)
    const agent = (await ctx.agents.create({ sessionId: brandString<SessionId>('a-tool-recovery'), agentOptions: { provider: 'mock', model: 'mock' } })).agent
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'fix it' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, agent)
    const events = agent.session.snapshotEvents()
    const resultIndex = events.findIndex(event => event.type === 'tool/result')
    const adviceIndex = events.findIndex(event => event.type === 'user/message' && event.data.source.kind === 'tool-recovery')
    expect(resultIndex).toBeGreaterThanOrEqual(0)
    expect(adviceIndex).toBeGreaterThan(resultIndex)
    const advice = events[adviceIndex] as SessionEvent<'user/message'>
    expect(advice.data.content[0]).toMatchObject({ type: 'text', text: expect.stringContaining('Re-read the file') as string })
    expect(advice.data.source).toEqual({ kind: 'tool-recovery', form: 'notice', summary: 'edit text did not match' })
  })
})

describe('scope and delegation', () => {
  it('ignores calls without an agent and unrelated failures', async () => {
    const ctx = await setup()
    onTestFinished(async () => { await ctx.fiber.dispose() })
    registerFailure(ctx, 'edit', () => new HarnessError('old_string was not found', 'FS_EDIT_NOT_FOUND'))
    registerFailure(ctx, 'unrelated', () => new HarnessError('boom', 'SOMETHING_ELSE'))
    expect((await invoke(ctx, 'edit', { file_path: 'a.txt' }, null)).additionalContexts).toBeUndefined()
    expect((await invoke(ctx, 'unrelated', {})).additionalContexts).toBeUndefined()
  })

  it('keeps downstream post-execute contexts after its own advice', async () => {
    const ctx = await setup()
    onTestFinished(async () => { await ctx.fiber.dispose() })
    registerFailure(ctx, 'edit', () => new HarnessError('old_string was not found', 'FS_EDIT_NOT_FOUND'))
    ctx.on('tools/post-execute', async (_exec, _result, next) => {
      const decision = await next()
      return { ...decision, additionalContexts: [{ content: [{ type: 'text', text: 'downstream' }], source: { kind: 'user' } } as never] }
    })
    const result = await invoke(ctx, 'edit', { file_path: 'a.txt' })
    const found = contexts(result)
    expect(found.map(entry => entry.source)).toEqual([
      { kind: 'tool-recovery', form: 'notice', summary: 'edit text did not match' },
      { kind: 'user' },
    ])
  })
})
