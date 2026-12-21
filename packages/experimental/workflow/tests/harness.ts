/** Deterministic Host stack for workflow tool and command tests. */
import { afterEach } from 'vitest'
import { join } from 'node:path'
import { Context, Service } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Agent } from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import type { ToolCallId } from '@deepseek-ai/dsh-llm/types'
import type { CreatedWorktree } from '@deepseek-ai/dsh-experimental-worktree'
import type { Session, SessionId } from '@deepseek-ai/dsh-session'
import SubagentRuntime from '@deepseek-ai/dsh-subagent'
import type { SubagentStartRequest } from '@deepseek-ai/dsh-subagent'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import * as workflow from '../src/index.ts'
import * as mock from '../../../subagent/tool-subagent/tests/scripted-provider.ts'
import { mountWorkingDirectoryFixture } from '../../../subagent/subagent/tests/working-directory-fixture.ts'

/** One recorded worktree creation with the checkout the child runs in. */
export interface RecordedWorktreeCreation extends CreatedWorktree {
  /** Requested branch name. */
  readonly name?: string
  /** Requested base revision; absent for the first write node of a run. */
  readonly from?: string
}

/** Fixture worktree service that records creations and restores the main agent's directory on exit. */
class FixtureWorktreeService extends Service {
  readonly creations: RecordedWorktreeCreation[] = []
  readonly exits: Agent[] = []
  private readonly sources = new Map<Session, string>()
  private counter = 0

  constructor(ctx: Context) {
    super(ctx, 'worktrees')
  }

  async create(agent: Agent, request: { name?: string; from?: string }, signal?: AbortSignal): Promise<CreatedWorktree> {
    signal?.throwIfAborted()
    const source = this.ctx.workingDirectory.get(agent.session)
    const name = request.name ?? `generated-${++this.counter}`
    const created: CreatedWorktree = {
      path: join(source, '.agents', 'worktrees', name),
      branch: name,
      baseCommit: request.from ?? 'pinned-commit',
      repositoryRoot: source,
    }
    this.creations.push({ ...created, ...request })
    this.sources.set(agent.session, source)
    await this.ctx.workingDirectory.set(agent, created.path, signal)
    return created
  }

  async exit(agent: Agent, signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted()
    const source = this.sources.get(agent.session)
    if (source === undefined) throw new Error('the fixture agent is not in a worktree')
    this.exits.push(agent)
    await this.ctx.workingDirectory.set(agent, source, signal)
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
  /** Make every worktree creation fail, as when the service is unavailable. */
  readonly failWorktrees?: boolean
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
  /** Worktree fixture recording creations and exits. */
  readonly worktrees: FixtureWorktreeService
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
  const worktrees = new FixtureWorktreeService(ctx)
  const questions = new QuestionGate(ctx)
  const commands = new CommandGate(ctx)
  if (options.answer !== undefined) questions.answer = options.answer
  questions.fail = options.failQuestions === true
  if (options.failWorktrees === true) {
    worktrees.create = async () => { throw new Error('worktree service unavailable') }
  }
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
    worktrees,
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
