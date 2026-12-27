import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import LlmRuntime, { createUserMessage, type GenerateOptions, type Message } from '@deepseek-ai/dsh-llm'
import { type SessionId } from '@deepseek-ai/dsh-session'
import SessionStore from '@deepseek-ai/dsh-session-store'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import AgentRegistry, { type Agent } from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import CommandRuntime from '@deepseek-ai/dsh-commands'
import UltraworkModeController from '../src/index.ts'
import { ULTRAWORK_DIRECTIVE } from '../src/directive.ts'
import { ULTRAWORK_DONE } from '../src/names.ts'
import { MockAdapter, textResponse, toolCallResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'
import { brandString } from '@deepseek-ai/dsh-brand'

/** Full-loop integration: a scripted mock model drives the real plugin and loop. */
async function harness(adapter: MockAdapter): Promise<Context> {
  const ctx = new Context()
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
  await ctx.plugin(UltraworkModeController)
  ctx.llm.registerAdapter(['mock'], adapter)
  return ctx
}

function textOf(message: Message): string {
  return message.content.filter(block => block.type === 'text').map(block => block.text).join('')
}

/** System instructions in one loop-built request. */
function requestSystem(options: GenerateOptions | undefined): string {
  return options?.messages.filter(message => message.role === 'system').map(textOf).join('\n\n') ?? ''
}

/** Tool names declared in one request. */
function requestTools(options: GenerateOptions | undefined): string[] {
  return options?.tools?.map(tool => tool.name) ?? []
}

describe('ultrawork mode through the agent loop', () => {
  it('the assembled request carries the directive only while the mode is active', async () => {
    const adapter = new MockAdapter(Array.from({ length: 3 }, () => textResponse('ok')))
    const ctx = await harness(adapter)
    const agent = (await ctx.agents.create({ sessionId: brandString<SessionId>('it-ultrawork-request'), agentOptions: { provider: 'mock', model: 'mock' } })).agent
    const signal = new AbortController().signal

    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'default turn' }], source: { kind: 'user' } }))
    await agent.whenIdle()
    expect(requestSystem(adapter.requests[0])).not.toContain(ULTRAWORK_DIRECTIVE)

    await ctx.commands.execute(agent, '/ultrawork', [], signal)
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'ultrawork turn' }], source: { kind: 'user' } }))
    await agent.whenIdle()
    expect(requestSystem(adapter.requests[1])).toContain(ULTRAWORK_DIRECTIVE)

    await ctx.commands.execute(agent, '/ultrawork off', [], signal)
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'default again' }], source: { kind: 'user' } }))
    await agent.whenIdle()
    // The directive is withdrawn: the current assembly carries no directive
    // text and the request records that the earlier instructions no longer apply.
    const offAssembly = await ctx.systemPrompt.assemble({ agent, scope: agent })
    expect(offAssembly.sections.find(section => section.name === 'ultrawork:directive')?.text).toBe('')
    expect(requestSystem(adapter.requests[2])).toContain('The earlier instructions from ultrawork:directive no longer apply.')
    expect(ctx.ultraworkMode.get(agent)).toEqual({ active: false })
  })

  it('a message after /ultrawork becomes the next logged user input and command output stays out of history', async () => {
    const adapter = new MockAdapter([textResponse('work accepted')])
    const ctx = await harness(adapter)
    const agent: Agent = (await ctx.agents.create({ sessionId: brandString<SessionId>('it-ultrawork-steer'), agentOptions: { provider: 'mock', model: 'mock' } })).agent
    const signal = new AbortController().signal
    const result = await ctx.commands.execute(agent, '/ultrawork   implement the migration  ', [], signal)
    expect(result?.result.kind).toBe('success')
    await agent.whenIdle()

    const log = agent.session.snapshotEvents()
    const userTexts = log
      .filter(event => event.type === 'user/message' && event.data.source.kind === 'user')
      .flatMap(event => event.type === 'user/message'
        ? event.data.content.filter(block => block.type === 'text').map(block => block.text)
        : [])
    expect(userTexts).toEqual(['implement the migration'])
    expect(userTexts).not.toContain('Ultrawork mode on; your message starts the next request under its directive.')
    expect(requestSystem(adapter.requests[0])).toContain(ULTRAWORK_DIRECTIVE)
    expect(ctx.ultraworkMode.get(agent)).toEqual({ active: true })
  })

  it('runs ultrawork_done from the model and exits the mode at the step boundary', async () => {
    const adapter = new MockAdapter([
      toolCallResponse('call-done', ULTRAWORK_DONE, {}, 'Work complete.'),
      textResponse('Done.'),
    ])
    const ctx = await harness(adapter)
    const agent = (await ctx.agents.create({ sessionId: brandString<SessionId>('it-ultrawork-done'), agentOptions: { provider: 'mock', model: 'mock' } })).agent
    ctx.ultraworkMode.set(agent, true)
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'finish the task' }], source: { kind: 'user' } }))
    await agent.whenIdle()

    expect(requestTools(adapter.requests[0])).toContain(ULTRAWORK_DONE)
    expect(ctx.ultraworkMode.get(agent)).toEqual({ active: false })
    const log = agent.session.snapshotEvents()
    expect(log.some(event => event.type === 'ultrawork/mode' && !event.data.active)).toBe(true)
    expect(log.find(event => event.type === 'tool/result')?.data.message.isError).toBe(false)
    const assembled = await ctx.systemPrompt.assemble({ agent, scope: agent })
    expect(assembled.sections.find(section => section.name === 'ultrawork:status')?.text)
      .toBe('Ultrawork mode is inactive. The ultrawork directive no longer applies.')
  })
})
