import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import AgentRegistry, { type Agent } from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import CommandRuntime from '@deepseek-ai/dsh-commands'
import LlmRuntime, { createUserMessage, type ContentBlock, type GenerateOptions } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import SessionStore from '@deepseek-ai/dsh-session-store'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import PersistentModeController from '../src/index.ts'
import { PERSISTENT_DONE, PERSISTENT_WAIT } from '../src/names.ts'
import { MockAdapter, maxTokensResponse, textResponse, toolCallResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'

const CONFIG = {
  section: 'Test persistent-mode instructions.',
  budgetSeconds: 3_600,
  maxContinuations: 4,
  maxWaitSeconds: 30,
}

/**
 * Full-loop integration: a scripted mock model drives the real plugin through
 * the agent loop. Only the model is mocked; the loop, session log, projection
 * registry and plugin are real, so the run, prompt context and actions are
 * asserted through the durable session and the requests the model received.
 */
async function harness(adapter: MockAdapter): Promise<Context> {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(SessionStore)
  await ctx.plugin(PersistedSessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(NativeToolRegistry)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(AgentLoop, {})
  await ctx.plugin(CommandRuntime)
  await ctx.plugin(PersistentModeController, CONFIG)
  ctx.llm.registerAdapter(['mock'], adapter)
  return ctx
}

/** Join the text blocks of one message (request or derived history). */
function textOf(message: { readonly content: readonly ContentBlock[] }): string {
  const parts: string[] = []
  for (const block of message.content) {
    if (block.type === 'text') parts.push(block.text)
  }
  return parts.join('')
}

/** Text of every message the model received in one request. */
function requestText(request: GenerateOptions | undefined): string {
  return request?.messages.map(textOf).join('\n') ?? ''
}

/** Tool names declared in one request. */
function requestTools(request: GenerateOptions | undefined): string[] {
  return request?.tools?.map(tool => tool.name) ?? []
}

/** Wait until the agent reports idle. */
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

async function settle(): Promise<void> {
  await new Promise(resolve => setImmediate(resolve))
  await new Promise(resolve => setImmediate(resolve))
}

describe('persistent mode through the agent loop', () => {
  it('adds the policy, status and budget to the request and starts no automatic continuation', async () => {
    const adapter = new MockAdapter([textResponse('First answer.')])
    const ctx = await harness(adapter)
    const agent = (await ctx.agents.create({ sessionId: brandString<SessionId>('it-persistent'), agentOptions: { provider: 'mock', model: 'mock' } })).agent
    ctx.persistentMode.set(agent, true)
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'check the deployment' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, agent)

    expect(adapter.requests).toHaveLength(1)
    const text = requestText(adapter.requests[0])
    expect(text).toContain('Test persistent-mode instructions.')
    expect(text).toContain('Persistent mode is active')
    expect(text).toContain('Persistent run budget')
    expect(text).toContain('(UTC)')
    expect(text).not.toMatch(/remaining|countdown/i)
    expect(requestTools(adapter.requests[0])).toEqual(expect.arrayContaining([PERSISTENT_WAIT, PERSISTENT_DONE]))
    expect(ctx.persistentMode.runOf(agent)).toMatchObject({ armed: true, continuations: 0 })

    // This ticket ships no continuation driver: a completed turn adds no request.
    await settle()
    expect(adapter.requests).toHaveLength(1)
    expect(agent.session.snapshotEvents().filter(event => event.type === 'user/message'
      && event.data.source.kind === 'persistent')).toEqual([])
    expect(ctx.persistentMode.get(agent)).toEqual({ active: true })
  })

  it('runs persistent_done from the model and keeps the mode on for the next request', async () => {
    const adapter = new MockAdapter([
      toolCallResponse('call-done', PERSISTENT_DONE, {}, 'Nothing authorized remains.'),
      textResponse('Done.'),
      textResponse('Second answer under a fresh run.'),
    ])
    const ctx = await harness(adapter)
    const agent = (await ctx.agents.create({ sessionId: brandString<SessionId>('it-done'), agentOptions: { provider: 'mock', model: 'mock' } })).agent
    ctx.persistentMode.set(agent, true)
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'finish the task' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, agent)
    expect(ctx.persistentMode.get(agent)).toEqual({ active: true })
    expect(ctx.persistentMode.runOf(agent)?.ended?.reason).toBe('done')
    const result = agent.session.snapshotEvents().find(event => event.type === 'tool/result')
    expect(result?.data.message.isError).toBe(false)

    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'one more thing' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, agent)
    expect(ctx.persistentMode.runOf(agent)).toMatchObject({ continuations: 0, armed: true })
    expect(requestText(adapter.requests.at(-1))).toContain('Persistent mode is paused: the current run has ended.')
  })

  it('persistent_wait returns the clock and minutes through the real tool pipeline', async () => {
    const adapter = new MockAdapter([
      toolCallResponse('call-wait', PERSISTENT_WAIT, { seconds: 1 }),
      textResponse('Waited.'),
    ])
    const ctx = await harness(adapter)
    const agent = (await ctx.agents.create({ sessionId: brandString<SessionId>('it-wait'), agentOptions: { provider: 'mock', model: 'mock' } })).agent
    ctx.persistentMode.set(agent, true)
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'wait for CI' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, agent)
    const result = agent.session.snapshotEvents().find(event => event.type === 'tool/result')
    expect(result?.data.message.isError).toBe(false)
    const text = result?.data.message.content.map(block => block.type === 'text' ? block.text : '').join('') ?? ''
    expect(text).toContain('Current UTC time:')
    expect(text).toContain('minutes remaining')
  })

  it('persistent_wait ends early when new human input arrives', async () => {
    const adapter = new MockAdapter([
      toolCallResponse('call-wait-input', PERSISTENT_WAIT, { seconds: 30 }),
      textResponse('Handled the new input.'),
    ])
    const ctx = await harness(adapter)
    const agent = (await ctx.agents.create({ sessionId: brandString<SessionId>('it-wait-input'), agentOptions: { provider: 'mock', model: 'mock' } })).agent
    ctx.persistentMode.set(agent, true)
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'wait for CI' }], source: { kind: 'user' } }))
    await vi.waitFor(() => { expect(adapter.requests).toHaveLength(1) }, { timeout: 5_000, interval: 10 })
    agent.steer(createUserMessage({ content: [{ type: 'text', text: 'new human instruction' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, agent)
    expect(adapter.requests).toHaveLength(2)
    expect(requestText(adapter.requests[1])).toContain('new human instruction')
    const result = agent.session.snapshotEvents().find(event => event.type === 'tool/result')
    const text = result?.data.message.content.map(block => block.type === 'text' ? block.text : '').join('') ?? ''
    expect(text).toContain('Wait ended early because new input arrived.')
  })

  it('ends the run on a max-token turn while the mode stays active', async () => {
    const adapter = new MockAdapter([maxTokensResponse('cut off')])
    const ctx = await harness(adapter)
    const agent = (await ctx.agents.create({ sessionId: brandString<SessionId>('it-maxtokens'), agentOptions: { provider: 'mock', model: 'mock' } })).agent
    ctx.persistentMode.set(agent, true)
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'long answer' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, agent)
    expect(ctx.persistentMode.runOf(agent)?.ended?.reason).toBe('max-tokens')
    expect(ctx.persistentMode.get(agent)).toEqual({ active: true })
    await settle()
    expect(adapter.requests).toHaveLength(1)
  })

  it('submits /persistent <message> as the next request under the policy', async () => {
    const adapter = new MockAdapter([textResponse('Answering the submitted request.')])
    const ctx = await harness(adapter)
    const agent = (await ctx.agents.create({ sessionId: brandString<SessionId>('it-command'), agentOptions: { provider: 'mock', model: 'mock' } })).agent
    const signal = new AbortController().signal
    const execution = await ctx.commands.execute(agent, '/persistent watch the pull request', [], signal)
    expect(execution?.result.kind).toBe('success')
    await waitForIdle(ctx, agent)
    expect(adapter.requests).toHaveLength(1)
    expect(requestText(adapter.requests[0])).toContain('watch the pull request')
    expect(requestText(adapter.requests[0])).toContain('Test persistent-mode instructions.')
    expect(ctx.persistentMode.runOf(agent)?.armed).toBe(true)
  })
})
