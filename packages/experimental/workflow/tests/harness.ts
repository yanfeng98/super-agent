/** Deterministic Host stack for workflow tool and command tests. */
import { afterEach } from 'vitest'
import { Context, Service } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Agent } from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import type { ToolCallId } from '@deepseek-ai/dsh-llm/types'
import type { SessionId } from '@deepseek-ai/dsh-session'
import SubagentRuntime from '@deepseek-ai/dsh-subagent'
import type { SubagentStartRequest } from '@deepseek-ai/dsh-subagent'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import * as workflow from '../src/index.ts'
import * as mock from '../../../subagent/tool-subagent/tests/scripted-provider.ts'
import { mountWorkingDirectoryFixture } from '../../../subagent/subagent/tests/working-directory-fixture.ts'

/** Stub worktree service: the gate dependency this slice does not yet use. */
class WorktreeGate extends Service {
  constructor(ctx: Context) {
    super(ctx, 'worktrees')
  }
}

/** One recorded person question and its scripted answer. */
interface ScriptedAnswer {
  /** Answer keyed by question id. */
  readonly answers: { readonly id: string; readonly selected: string[]; readonly custom?: string }[]
}

/** Stub user-question service that records asks and returns a scripted answer. */
class QuestionGate extends Service {
  readonly asks: unknown[] = []
  answer: ScriptedAnswer = { answers: [] }
  fail = false

  constructor(ctx: Context) {
    super(ctx, 'userQuestions')
  }

  async ask(request: unknown): Promise<ScriptedAnswer> {
    this.asks.push(request)
    if (this.fail) throw new Error('no question provider')
    return this.answer
  }
}

/** One captured command registration. */
export interface CapturedCommand {
  /** Registered command name. */
  readonly name: string
  /** Handler that renders status outside model history. */
  readonly handler: (invocation: { agent: Agent }) => { kind: string; text?: string }
  /** Whether command arguments are kept out of the session log. */
  readonly recordInput?: boolean
}

/** Stub command registry capturing registrations without a dispatching UI. */
class CommandGate extends Service {
  readonly registered: CapturedCommand[] = []

  constructor(ctx: Context) {
    super(ctx, 'commands')
  }

  register(definition: CapturedCommand): () => void {
    this.registered.push(definition)
    return () => {
      const index = this.registered.indexOf(definition)
      if (index !== -1) this.registered.splice(index, 1)
    }
  }

  find(_agent: Agent, name: string): CapturedCommand | undefined {
    return this.registered.find(command => command.name === name)
  }
}

/** Options for one deterministic workflow stack. */
export interface SetupOptions {
  /** Final text returned by the scripted child. */
  readonly reply?: string
  /** Observe each child start request. */
  readonly onStart?: (request: SubagentStartRequest) => Promise<void> | void
  /** Scripted answer for person-only decisions. */
  readonly answer?: ScriptedAnswer
  /** Make every person question fail, as when no answerer is connected. */
  readonly failQuestions?: boolean
  /** Workflow concurrency cap; the bundle default is four. */
  readonly maxActiveNodes?: number
  /** Shared subagent capacity limit; the runtime default is eight. */
  readonly maxActiveSubagents?: number
}

/** One mounted workflow stack. */
export interface WorkflowFixture {
  /** Root context; disposed after each test. */
  readonly ctx: Context
  /** Calling root agent whose Session owns runs. */
  readonly agent: Agent
  /** Scripted provider that captured child starts. */
  readonly provider: Awaited<ReturnType<typeof mock.mountScriptedProvider>>
  /** Mounted workflow plugin fiber, disposable to simulate bundle disable. */
  readonly workflowFiber: { dispose(): Promise<void> }
  /** Question service fixture. */
  readonly questions: QuestionGate
  /** Command registry fixture. */
  readonly commands: CommandGate
}

const contexts = new Set<Context>()
afterEach(async () => {
  for (const ctx of contexts) await ctx.fiber.dispose()
  contexts.clear()
})

let counter = 0

/** Mount the real tool/session/subagent stack with stubbed gates and a scripted spawn provider. */
export async function setup(options: SetupOptions = {}): Promise<WorkflowFixture> {
  const ctx = new Context()
  contexts.add(ctx)
  await mountAgentLoopTestDependencies(ctx)
  await ctx.plugin(AgentLoop, {})
  await mountWorkingDirectoryFixture(ctx)
  await ctx.plugin(SubagentRuntime, options.maxActiveSubagents === undefined
    ? {}
    : { maxActiveSubagents: options.maxActiveSubagents })
  await ctx.plugin(WorktreeGate)
  const questions = new QuestionGate(ctx)
  const commands = new CommandGate(ctx)
  if (options.answer !== undefined) questions.answer = options.answer
  questions.fail = options.failQuestions === true
  const provider = await mock.mountScriptedProvider(ctx, {
    name: 'spawn',
    capabilities: { delegationCategories: true },
    ...options.reply === undefined ? {} : { reply: options.reply },
    ...options.onStart === undefined ? {} : { onStart: options.onStart },
  })
  const workflowFiber = await ctx.plugin(workflow, {
    provider: 'spawn',
    ...options.maxActiveNodes === undefined ? {} : { maxActiveNodes: options.maxActiveNodes },
  })
  const agent = (await ctx.agents.create({
    sessionId: brandString<SessionId>(`workflow-fixture-${++counter}`),
  })).agent
  return {
    ctx,
    agent,
    provider,
    workflowFiber,
    questions,
    commands,
  }
}

/** Execute a workflow tool action through the real tool pipeline. */
export async function callWorkflow(fixture: WorkflowFixture, args: unknown, agent = fixture.agent) {
  return executeToolFixture(fixture.ctx, {
    signal: new AbortController().signal,
    callId: brandString<ToolCallId>(`workflow-call-${++counter}`),
    name: 'workflow',
    arguments: args,
    agent,
  })
}

/** Join text blocks from one rendered tool result. */
export function text(result: { content: readonly { type: string; text?: string }[] }): string {
  return result.content.filter(block => block.type === 'text').map(block => block.text).join('')
}
