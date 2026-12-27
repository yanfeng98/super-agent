import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Agent } from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import type { SessionId } from '@deepseek-ai/dsh-session'
import * as JsonlSessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import SessionQueryEngine from '@deepseek-ai/dsh-session-query'
import SubagentService, { type SubagentActivation } from '@deepseek-ai/dsh-subagent'
import * as SubagentFork from '@deepseek-ai/dsh-subagent-fork-in-process'
import * as SubagentSpawn from '@deepseek-ai/dsh-subagent-spawn-in-process'
import * as ToolSubagent from '@deepseek-ai/dsh-tool-subagent'
import * as ToolSubagentControl from '@deepseek-ai/dsh-tool-subagent-control'
import { mountWorkingDirectoryFixture } from '../../../subagent/subagent/tests/working-directory-fixture.ts'
import { MockAdapter } from '../../../core/agent-loop/tests/mock-adapter.ts'
import TeamService, { TeamBoundaryError, type TeamId } from '../src/index.ts'
import { teamProjectionDefinition, type TeamProjectionState } from '../src/projection.ts'

const SIGNAL = new AbortController().signal
const roots: string[] = []
const contexts: Context[] = []

class LifecycleSessionQuery extends SessionQueryEngine {
  override searchSessions(): Promise<never> {
    return Promise.reject(new Error('session search is not configured in this test'))
  }

  override searchEvents(): Promise<never> {
    return Promise.reject(new Error('event search is not configured in this test'))
  }
}

afterEach(async () => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
  vi.restoreAllMocks()
  for (const ctx of contexts.splice(0).reverse()) await ctx.fiber.dispose()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function temporary(): string {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-team-lifecycle-'))
  roots.push(directory)
  return directory
}

function writeDefinition(scopeRoot: string, name: string, text: string): void {
  const directory = join(scopeRoot, name)
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, 'config.json'), text)
}

async function setup(modelSelection = false) {
  const home = temporary()
  vi.stubEnv('DSH_HOME', home)
  const storageRoot = temporary()
  const ctx = new Context()
  contexts.push(ctx)
  await mountAgentLoopTestDependencies(ctx)
  await mountWorkingDirectoryFixture(ctx)
  await ctx.plugin(JsonlSessionPersistence, { root: storageRoot })
  await ctx.plugin(LifecycleSessionQuery)
  await ctx.plugin(AgentLoop, {})
  await ctx.plugin(SubagentService)
  await ctx.plugin(ToolSubagentControl)
  await ctx.plugin(SubagentSpawn, { providerName: 'spawn' })
  await ctx.plugin(SubagentFork, { providerName: 'fork' })
  await ctx.plugin(ToolSubagent, { provider: 'spawn', modelSelection })
  await ctx.plugin(TeamService)
  ctx.llm.registerAdapter(['mock'], new MockAdapter(Array.from({ length: 8 }, () => 'hang' as const)))
  const lead = (await ctx.agents.create({ sessionId: brandString<SessionId>('lifecycle-lead'), agentOptions: { provider: 'mock', model: 'mock' } })).agent
  await ctx.agentTeams.setEnabled(lead, true)
  return { ctx, lead, home, storageRoot }
}

async function startMember(ctx: Context, lead: Agent): Promise<SubagentActivation> {
  return await ctx.subagents.startActivation({
    provider: 'spawn',
    label: 'member work',
    prompt: [{ type: 'text', text: 'stay running' }],
    parent: lead,
    signal: SIGNAL,
    delivery: 'parent',
  })
}

async function resident(ctx: Context, id: SessionId): Promise<Agent> {
  return await vi.waitFor(() => {
    const agent = ctx.agents.get(id)
    expect(agent?.status).toBe('running')
    return agent!
  }, { timeout: 5_000 })
}

function replay(lead: Agent): TeamProjectionState {
  let state = teamProjectionDefinition.init(lead.session.header, lead.session.inheritedEventCount)
  for (const event of lead.session.snapshotEvents()) state = teamProjectionDefinition.apply(state, event)
  if (state.failure !== undefined) throw new Error(state.failure)
  return state
}

async function completeAllTasks(ctx: Context, lead: Agent): Promise<void> {
  for (const task of ctx.agentTeams.listTasks(lead)) {
    const claimed = await ctx.agentTeams.updateTask(lead, {
      taskId: task.id,
      expectedRevision: task.revision,
      action: 'claim',
    })
    await ctx.agentTeams.updateTask(lead, {
      taskId: task.id,
      expectedRevision: claimed.revision,
      action: 'complete',
    })
  }
}

describe('Team lifecycle and shutdown handshake', () => {
  it('binds a named definition and seeds its members through the existing subagent tool', async () => {
    const { ctx, lead, home } = await setup()
    writeDefinition(join(home, 'teams'), 'alpha', JSON.stringify({
      members: [
        { category: 'quick-task', prompt: 'Review the diff.' },
        { category: 'deep-analysis', prompt: 'Trace the failure.' },
      ],
      boundaries: { maxMembers: 4 },
    }))

    const created = await ctx.agentTeams.createTeam(lead, { name: 'alpha' })

    expect(created.definition.name).toBe('alpha')
    expect(created.definition.scope).toBe('user')
    expect(created.seeded).toEqual(['agent-1', 'agent-2'])
    expect(ctx.agentTeams.teamStatus(lead)).toMatchObject({
      enabled: true,
      definition: { name: 'alpha', boundaries: { maxMembers: 4 } },
      boundaries: { maxMembers: 4 },
      totalTasks: 0,
      nonTerminalTasks: 0,
    })
    const descendants = await ctx.subagents.listDescendants(lead.id)
    expect(descendants.filter(entry => entry.kind === 'child').map(entry => entry.path)).toEqual(['agent-1', 'agent-2'])
    expect(replay(lead).definition?.name).toBe('alpha')
  })

  it('seeds a member with the provider and model declared by the definition', async () => {
    const { ctx, lead, home } = await setup(true)
    writeDefinition(join(home, 'teams'), 'alpha', JSON.stringify({
      members: [{ category: 'quick-task', provider: 'mock', model: 'mock', prompt: 'Review the diff.' }],
    }))
    const created = await ctx.agentTeams.createTeam(lead, { name: 'alpha' })
    expect(created.seeded).toEqual(['agent-1'])
  })

  it('enforces the bound definition limits after createTeam seeds the members', async () => {
    const { ctx, lead, home } = await setup()
    writeDefinition(join(home, 'teams'), 'alpha', JSON.stringify({ members: [], boundaries: { maxParallel: 1 } }))

    await ctx.agentTeams.createTeam(lead, { name: 'alpha' })
    const first = await ctx.agentTeams.createTask(lead, { subject: 'first', description: 'takes the slot' })
    const second = await ctx.agentTeams.createTask(lead, { subject: 'second', description: 'waits for a slot' })
    await ctx.agentTeams.updateTask(lead, {
      taskId: first.id, expectedRevision: first.revision, action: 'claim',
    })

    await expect(ctx.agentTeams.updateTask(lead, {
      taskId: second.id, expectedRevision: second.revision, action: 'claim',
    })).rejects.toBeInstanceOf(TeamBoundaryError)
    expect(ctx.agentTeams.getTask(lead, second.id)).toMatchObject({ status: 'pending', revision: 1 })
  })

  it('enforces a bound definition limit after the binding is replayed from the Lead log', async () => {
    const { ctx, lead, home } = await setup()
    writeDefinition(join(home, 'teams'), 'alpha', JSON.stringify({ members: [], boundaries: { maxParallel: 1 } }))
    const definition = await ctx.agentTeams.getDefinition('alpha')
    expect(definition).toBeDefined()
    lead.session.append('team/definition', {
      version: 1,
      teamId: brandString<TeamId>(lead.id),
      definition: definition!,
    })
    await ctx.sessions.flush(lead.session)
    expect(() => { ctx.agentTeams.checkBoundary(lead, 'maxParallel', 1) }).not.toThrow()
    expect(() => { ctx.agentTeams.checkBoundary(lead, 'maxParallel', 2) }).toThrow(TeamBoundaryError)
  })

  it('refuses a named definition whose members exceed maxMembers before seeding', async () => {
    const { ctx, lead, home } = await setup()
    writeDefinition(join(home, 'teams'), 'alpha', JSON.stringify({
      members: [
        { category: 'quick-task', prompt: 'one' },
        { category: 'quick-task', prompt: 'two' },
      ],
      boundaries: { maxMembers: 1 },
    }))
    await expect(ctx.agentTeams.createTeam(lead, { name: 'alpha' })).rejects.toMatchObject({
      name: 'TeamBoundaryError',
      boundary: 'maxMembers',
      limit: 1,
      observed: 2,
    })
    expect(await ctx.subagents.listDescendants(lead.id)).toHaveLength(0)
  })

  it('refuses a broadcast larger than maxMessageBytes before recording the event', async () => {
    const { ctx, lead, home } = await setup()
    writeDefinition(join(home, 'teams'), 'alpha', JSON.stringify({ members: [], boundaries: { maxMessageBytes: 4 } }))
    await ctx.agentTeams.createTeam(lead, { name: 'alpha' })
    const before = lead.session.ownEvents().filter(event => event.type === 'team/broadcast').length
    await expect(ctx.agentTeams.broadcast(lead, 'too long')).rejects.toMatchObject({
      name: 'TeamBoundaryError',
      boundary: 'maxMessageBytes',
      limit: 4,
      observed: 8,
    })
    expect(lead.session.ownEvents().filter(event => event.type === 'team/broadcast')).toHaveLength(before)
  })

  it('allows shutdown only after all tasks are terminal, then turns Team mode off while retaining tasks and subagents', async () => {
    const { ctx, lead, home } = await setup()
    writeDefinition(join(home, 'teams'), 'alpha', JSON.stringify({ members: [] }))
    await ctx.agentTeams.createTeam(lead, { name: 'alpha' })
    const first = await startMember(ctx, lead)
    const second = await startMember(ctx, lead)
    const memberOne = await resident(ctx, first.childId)
    const memberTwo = await resident(ctx, second.childId)
    const task = await ctx.agentTeams.createTask(lead, { subject: 'work', description: 'finish first' })

    await expect(ctx.agentTeams.requestShutdown(lead)).rejects.toMatchObject({ code: 'TEAM_TASKS_NOT_TERMINAL' })

    await completeAllTasks(ctx, lead)
    const requested = await ctx.agentTeams.requestShutdown(lead)
    expect(requested.enabled).toBe(true)
    expect(requested.shutdown?.memberIds).toEqual([first.childId, second.childId])
    expect(requested.shutdown?.approvedIds).toEqual([])

    const lateTask = await ctx.agentTeams.createTask(lead, { subject: 'late', description: 'created during shutdown' })
    await expect(ctx.agentTeams.approveShutdown(memberOne)).rejects.toMatchObject({ code: 'TEAM_TASKS_NOT_TERMINAL' })
    const lateClaimed = await ctx.agentTeams.updateTask(lead, {
      taskId: lateTask.id, expectedRevision: lateTask.revision, action: 'claim',
    })
    await ctx.agentTeams.updateTask(lead, {
      taskId: lateTask.id, expectedRevision: lateClaimed.revision, action: 'complete',
    })

    await expect(ctx.agentTeams.approveShutdown(lead)).rejects.toMatchObject({ code: 'TEAM_MEMBER_REQUIRED' })
    const partial = await ctx.agentTeams.approveShutdown(memberOne, requested.shutdown?.requestId)
    expect(partial.enabled).toBe(true)
    expect(partial.shutdown?.approvedIds).toEqual([first.childId])

    const complete = await ctx.agentTeams.approveShutdown(memberTwo, requested.shutdown?.requestId)
    expect(complete.enabled).toBe(false)
    expect(complete.shutdown).toBeUndefined()
    expect(ctx.agentTeams.isEnabled(lead)).toBe(false)
    expect(replay(lead).tasks.find(candidate => candidate.id === task.id)?.status).toBe('completed')
    expect(ctx.agents.get(first.childId)).toBeDefined()
    expect(ctx.agents.get(second.childId)).toBeDefined()
    expect(replay(lead).enabled).toBe(false)
    expect(replay(lead).tasks).toHaveLength(2)
  })

  it('keeps Team mode on after a rejection and lets the Lead request shutdown again', async () => {
    const { ctx, lead } = await setup()
    const first = await startMember(ctx, lead)
    const second = await startMember(ctx, lead)
    const memberOne = await resident(ctx, first.childId)
    const memberTwo = await resident(ctx, second.childId)
    await completeAllTasks(ctx, lead)

    const firstRequest = await ctx.agentTeams.requestShutdown(lead)
    const rejected = await ctx.agentTeams.rejectShutdown(memberOne, 'still reviewing', firstRequest.shutdown?.requestId)
    expect(rejected.enabled).toBe(true)
    expect(rejected.shutdown?.rejected).toEqual({ memberId: first.childId, reason: 'still reviewing' })
    await expect(ctx.agentTeams.approveShutdown(memberTwo)).rejects.toMatchObject({ code: 'TEAM_SHUTDOWN_NOT_PENDING' })

    const secondRequest = await ctx.agentTeams.requestShutdown(lead)
    expect(secondRequest.shutdown?.requestId).not.toBe(firstRequest.shutdown?.requestId)
    expect(secondRequest.shutdown?.rejected).toBeUndefined()
    await ctx.agentTeams.approveShutdown(memberOne, secondRequest.shutdown?.requestId)
    const complete = await ctx.agentTeams.approveShutdown(memberTwo, secondRequest.shutdown?.requestId)
    expect(complete.enabled).toBe(false)
  })

  it('keeps Team mode on with a non-responsive member and ignores approvals from superseded requests', async () => {
    const { ctx, lead } = await setup()
    const first = await startMember(ctx, lead)
    const second = await startMember(ctx, lead)
    const memberOne = await resident(ctx, first.childId)
    await completeAllTasks(ctx, lead)

    const abandoned = await ctx.agentTeams.requestShutdown(lead)
    const partial = await ctx.agentTeams.approveShutdown(memberOne, abandoned.shutdown?.requestId)
    expect(partial.enabled).toBe(true)
    expect(partial.shutdown?.approvedIds).toEqual([first.childId])

    const renewed = await ctx.agentTeams.requestShutdown(lead)
    expect(renewed.shutdown?.requestId).not.toBe(abandoned.shutdown?.requestId)
    expect(renewed.shutdown?.approvedIds).toEqual([])
    await expect(ctx.agentTeams.approveShutdown(memberOne, abandoned.shutdown?.requestId))
      .rejects.toMatchObject({ code: 'TEAM_SHUTDOWN_STALE_REQUEST' })
    await ctx.agentTeams.approveShutdown(memberOne, renewed.shutdown?.requestId)
    await ctx.agentTeams.approveShutdown(await resident(ctx, second.childId), renewed.shutdown?.requestId)
    expect(ctx.agentTeams.isEnabled(lead)).toBe(false)
  })

  it('turns Team mode off immediately when a shutdown request has no live members', async () => {
    const { ctx, lead } = await setup()
    const status = await ctx.agentTeams.requestShutdown(lead)
    expect(status.enabled).toBe(false)
    expect(status.shutdown).toBeUndefined()
    expect(replay(lead).enabled).toBe(false)
    expect(ctx.agentTeams.teamStatus(lead).enabled).toBe(false)
  })

  it('replays lifecycle events onto an older checkpoint without changing the full-replay result', async () => {
    const { ctx, lead, home } = await setup()
    writeDefinition(join(home, 'teams'), 'alpha', JSON.stringify({ members: [] }))
    await ctx.agentTeams.createTeam(lead, { name: 'alpha' })
    const first = await startMember(ctx, lead)
    const member = await resident(ctx, first.childId)
    await completeAllTasks(ctx, lead)
    const requested = await ctx.agentTeams.requestShutdown(lead)
    await ctx.agentTeams.approveShutdown(member, requested.shutdown?.requestId)

    const events = lead.session.ownEvents()
    const checkpoint = teamProjectionDefinition.init(lead.session.header, lead.session.inheritedEventCount)
    let fromCheckpoint: TeamProjectionState = checkpoint
    let fromStart: TeamProjectionState = teamProjectionDefinition.init(lead.session.header, lead.session.inheritedEventCount)
    for (const event of events) {
      fromCheckpoint = teamProjectionDefinition.apply(fromCheckpoint, event)
      fromStart = teamProjectionDefinition.apply(fromStart, event)
    }
    expect(fromCheckpoint).toEqual(fromStart)
    expect(fromCheckpoint.enabled).toBe(false)
    expect(fromCheckpoint.definition?.name).toBe('alpha')
    expect(fromCheckpoint.tasks).toHaveLength(0)
  })
})
