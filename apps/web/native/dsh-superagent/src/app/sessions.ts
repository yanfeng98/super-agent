/** Lifecycle, prompt/tool/skill decoration, message delivery, and budget retry tracking for orchestrator and worker DSH sessions. */
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ContentBlock, MessageId } from '@deepseek-ai/dsh-llm'
import { scopeParentOf } from '@deepseek-ai/dsh-scope'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { dirname } from 'node:path'
import { z } from 'zod'
import { key, liveTicket, type Ticket } from '../core/index.ts'
import { dshIm, dshImOf } from '../sources/dsh-im.ts'
import { mandateInstructions, ticketOfSession } from '../executor/dsh.ts'
import type { HealthEntry } from '../infra/health.ts'
import { AgentDelivery, messageId, type RelayDisplay } from './delivery.ts'
import { Later, type Effects } from './effects.ts'
import type { Variable } from './execution-environment.ts'
import { RetryHealth } from './retry-health.ts'
import { initializeRoleModel } from './role-models.ts'
import { bundledSkills } from './skill-files.ts'
import { SKILL_PREFIX, type PromptVersion, type Prompts } from './prompts.ts'
import type { Store } from './store.ts'
import { KV } from '../kv.ts'
import type { RegisterTool, Tool } from './tools/tool.ts'

/** Host dependencies used by `Sessions`. */
export interface SessionsHost {
  /** DSH Cordis context: sessions, agents, persistence, and their events. */
  readonly context: Context
  readonly store: Pick<Store, 'tickets' | 'settings' | 'get' | 'set' | 'keys'>
  readonly prompts: Pick<Prompts, 'current' | 'version' | 'compose' | 'skills'>
  readonly effects: Pick<Effects, 'enqueue' | 'handle' | 'idle' | 'pending'>
  /** The `models` health entry, which reports managed sessions waiting on a model-budget retry. */
  readonly health: HealthEntry
  readonly masterId: string
  /** Workspace and title used to recreate the main Session after a person removes it. */
  readonly master: { cwd: string; title: string }
  /** Refreshes Host state attached to the main Session, such as its durable sidebar group. */
  readonly onMasterReady?: () => void
  readonly lifetime: AbortSignal
  closing(): boolean
  /** Execution environment variables for `ticket`, rendered into its worker's system prompt. */
  environment(ticket: Ticket): Variable[]
  /** Tools to register on the main Session (`ticket === undefined`) or on `ticket`'s worker Session. */
  tools(agent: Agent, ticket?: Ticket): Tool[]
}

/**
 * What Sessions registered for an agent it decorated: the releases of its prompt section, tools and skill scope, the scope
 * its skills are registered in, and the skills of one prompt revision; for a worker's subagent, only its tool limits.
 */
interface SessionBinding { disposers: (() => void)[]; scope?: Context; skills?: { revision: number; dispose: () => void }; subagent?: true }

/** The agent presets Executor Sessions and the main Session are created with, which the bundle's patch defines. */
export const WORKER_PRESET = 'dsh-superagent-worker', ROUTER_PRESET = 'dsh-superagent-router'
/** A requested Session id could not be reclaimed, so delivery waits for the controller to settle. */
const RECREATE_DEFERRED = 'session/recreate-deferred'
declare module '@deepseek-ai/cordis' {
  interface Events {
    /** DSH's agent preset registry selected `agentPreset` for a Session. */
    'agent-preset/selected'(sessionId: string, agentPreset: string): void
  }
}
const GAME_STUDIO_DELEGATE = 'game_studio_delegate'
const GAME_STUDIO_ARTIFACTS = 'game_studio_artifacts'
const GAME_STUDIO_CHECKPOINT = 'game_studio_checkpoint'
const STUDIO_TOOLS: readonly string[] = [GAME_STUDIO_DELEGATE, GAME_STUDIO_ARTIFACTS, GAME_STUDIO_CHECKPOINT]
/**
 * The DSH tools an Executor Session works with: files, search, the shell and its jobs, the web, skills, its todo list and
 * subagents. It gets no other tool the profile has, whenever it was registered: none that asks or shows a person something,
 * changes the profile, schedules work or starts goals outside the worker slots, the pause and a person's hold, starts or
 * messages other Sessions, or edits documents.
 */
const WORK_TOOLS = ['read', 'write', 'edit', 'hashline_edit', 'read_image', 'glob', 'grep', 'bash', 'pwsh', 'job_output', 'job_list', 'job_kill', 'web_search',
  'web_fetch', 'skill', 'todo_write', 'subagent', ...STUDIO_TOOLS, 'list_subagent_models', 'send_message', 'list_agents', 'interrupt_agent']
/**
 * The DSH tools a design session reads with. It writes no file and runs no shell or git: its documents come from
 * `orchestrator_design_submit`, which the host validates, writes at a fixed path and commits. A tool outside this list is
 * not offered, and a call naming one is refused.
 */
const DESIGN_TOOLS = ['read', 'read_image', 'glob', 'grep', 'web_search', 'web_fetch', 'skill', 'todo_write', GAME_STUDIO_ARTIFACTS]
/**
 * The read-only tools a design session keeps from those a profile offers. Shell, shell-job, file-editing and subagent tools
 * are never in the result, so a design session cannot write a file or run git itself.
 * @param available - The profile tool names the Session could inherit.
 * @returns The read-only names present in `available`, in the design session's order.
 */
export const designToolNames = (available: readonly string[]): string[] => DESIGN_TOOLS.filter(name => available.includes(name))
/** What the main Session is told when it would wait: what it waits for comes to it, and a waiting step holds back the next. */
const NO_WAIT = 'Reports, follow_up notices, new candidates and a background job\'s end with its output arrive by themselves as messages; '
  + 'end the turn instead of waiting for them.'
/** What a main Session under `standard` is told when its command would wait the shell's default. */
const DEFAULT_WAIT = 'This shell waits up to 60 seconds by default: pass timeoutMs of at most 30000, or run_in_background, '
  + 'as a waiting step holds back new candidates.'
/** `sleep` at a command position: the start, after ; & | ( { ! ` or a newline, or after a keyword or a command that runs it. */
const SLEEP = /(?:^|[;&|({!`\n]|\b(?:do|then|else|elif|if|while|until|time|exec|nohup|command|env)\s)\s*(?:\S*\/)?sleep\b/
/**
 * The main Session's guard: it refuses a bash command that runs sleep or asks to hold the step longer than 30 seconds, and a
 * job wait longer than 5 seconds. Under `standard`, as a main Session created before the router preset runs, the shell holds
 * a command 60 seconds and a job wait lasts 30 seconds by default, so a command needs a timeout or the background, and a
 * job wait its timeout; the router preset ends both after 5 seconds.
 */
function noWait({ name, arguments: input }: { name: string; arguments: unknown }, routed: () => boolean): string | undefined {
  const args = (input ?? {}) as { command?: unknown; timeoutMs?: unknown; run_in_background?: unknown; wait?: unknown; timeout_ms?: unknown }
  if (name === 'bash') {
    const sleeps = typeof args.command === 'string' && SLEEP.test(args.command)
    if (sleeps || typeof args.timeoutMs === 'number' && args.timeoutMs > 30_000) return NO_WAIT
    if (args.timeoutMs === undefined && args.run_in_background !== true && !routed()) return DEFAULT_WAIT
  }
  if (name === 'job_output' && args.wait === true && (typeof args.timeout_ms === 'number' ? args.timeout_ms > 5_000 : !routed())) return NO_WAIT
  return undefined
}

/**
 * Creates and decorates the main Session, worker Sessions and design Sessions with role models, system prompt sections from `Prompts`, runtime skills, and restricted tool sets.
 * `Runtime`, `DshExecutor`, `MasterAssessor`, `Settings`, and management routes/tools use it to ensure sessions, deliver deduplicated messages via `AgentDelivery`, and process ordered `relay` and `notice` effects.
 * Feeds session events into `RetryHealth` to report model budget waits on the `models` `HealthEntry`, and durably records which prompt revisions each session has worked under in `Store` (`KV.sessions.prompts`) to authorize prompt version reads.
 */
export class Sessions {
  private readonly agentDelivery: AgentDelivery
  /** Decorated agents mapped to their registered disposers and skill scope until the agent is disposed or `Sessions.dispose()` runs. */
  private readonly bindings = new Map<Agent, SessionBinding>()
  private readonly retryHealth = new RetryHealth()
  private readonly ctx: Context
  /** One recreation in flight, so concurrent deliveries do not create the main Session twice. */
  private recoveringMaster?: Promise<Agent>
  /** Consecutive notice deliveries held for a missing main Session; a bounded run becomes a reported failure. */
  private masterFailures = 0
  /** Registers ordered `relay` and `notice` effect handlers that deliver to the main Session. */
  constructor(private readonly host: SessionsHost) {
    this.ctx = host.context
    this.agentDelivery = new AgentDelivery(host.context)
    // Deliver relays and notices to the main Session in the order they were queued.
    host.effects.handle('relay', ({ text, display }, requestId) => this.prompt(host.masterId, requestId, text, 'steer', undefined, undefined, display), { ordered: true })
    host.effects.handle('notice', ({ value, summary }, name) => this.inject(name, value, summary), { ordered: true })
  }
  /** Subscribes to host agent and session events so newly created sessions are decorated and model-budget retries are reflected in health. Call once at startup. */
  install(): void {
    const ctx = this.ctx
    ctx.on('agent/disposed', ({ agent }) => {
      this.release(agent)
      this.retryHealth.clear(agent.id); this.updateModelHealth()
    })
    ctx.on('session/event', (session, event) => {
      const agent = ctx.agents.get(session.id)
      const binding = agent && agent.session === session ? this.bindings.get(agent) : undefined
      if (!agent || !binding || binding.subagent) return
      this.retryHealth.observe(agent.id, event)
      this.updateModelHealth()
    })
    ctx.on('agent/created', async ({ agent }) => { await this.decorate(agent); return undefined })
    // Opening a Session in DSH's Web UI before its first turn may select the default preset for it: select ours again. After
    // its first turn DSH refuses any selection, which leaves it as it is.
    ctx.inject(['agentPresets'], child => {
      child.on('agent-preset/selected', (sessionId, preset) => {
        const ticketId = ticketOfSession(sessionId), agent = ctx.agents.get(sessionId as SessionId)
        const ours = sessionId === this.host.masterId ? ROUTER_PRESET : ticketId && this.host.store.tickets.get(ticketId) ? WORKER_PRESET : undefined
        if (!ours || preset === ours || !agent) return
        const presets = child.get('agentPresets') as { select(agent: Agent, preset: string): Promise<string> }
        presets.select(agent, ours).catch(() => {})
      })
    })
    ctx.on('agent/status', ({ agent, status }) => {
      if (status === 'idle' && !this.host.closing()) { this.retryHealth.clear(agent.id); this.updateModelHealth() }
    })
  }
  /**
   * Resolves or creates session `id` in workspace `cwd`, initializes its role model, decorates it with prompts/skills/tools, sets `danger-full-access` permissions, and renames it to `title`.
   * `reclaim` names a Session that must keep its id: when the controller mints a different one because the id is still being deleted, the freshly created blank Session is removed and the caller is told to try later.
   */
  async ensure(id: string, cwd: string, title: string, role: 'orchestrator' | 'worker', reclaim = false): Promise<Agent> {
    const ctx = this.ctx
    let result = await ctx.sessionController.resolveAgent(id as SessionId)
    if ('error' in result && result.error.code === 'session/not-found') {
      const workspace = await ctx.workspaceRegistry.create(cwd)
      // A Session keeps the preset it was created with, one of the bundle's own (cordis.patch.yml).
      const created = await ctx.sessionController.create({ sessionId: id as SessionId, workspaceId: workspace.id,
        agentPreset: role === 'worker' ? WORKER_PRESET : ROUTER_PRESET })
      if (reclaim && created?.sessionId !== undefined && created.sessionId !== id) {
        // The controller mints a fresh id while the named Session is being
        // deleted. That blank Session has no orchestrator role; remove it
        // rather than leaving one orphan per recovery attempt. A refusal is
        // reported because the orphan then needs an operator's attention.
        try { await ctx.sessionController.delete?.({ sessionId: created.sessionId }) }
        catch (error) { this.ctx.logger.warn('dsh-superagent could not remove the Session minted while reclaiming %s: %s', id, String(error)) }
        throw Object.assign(new Error(`Session ${id} could not be reclaimed yet`), { code: RECREATE_DEFERRED })
      }
      result = await ctx.sessionController.resolveAgent(id as SessionId)
    }
    if ('error' in result) throw result.error
    const settings = this.host.store.settings()
    await initializeRoleModel(ctx, result.agent, role === 'orchestrator' ? settings.eval.model : settings.executor.model)
    await this.decorate(result.agent)
    ctx.permissionPresets.set(result.agent.session, 'danger-full-access')
    await ctx.sessionController.rename({ sessionId: id as SessionId, title })
    return result.agent
  }
  /**
   * Creates or recreates the main Session under its recorded id with the router
   * preset. Concurrent callers share one attempt, so recovery cannot create a
   * second Session when several messages arrive at once.
   */
  ensureMaster(): Promise<Agent> {
    this.recoveringMaster ??= this.ensure(this.host.masterId, this.host.master.cwd, this.host.master.title, 'orchestrator', true)
      .then(agent => { this.host.onMasterReady?.(); return agent })
      .finally(() => { this.recoveringMaster = undefined })
    return this.recoveringMaster
  }
  /**
   * Resolves the main Session, recreating it under its recorded id when a
   * person removed it while the orchestrator kept running. Durable deliveries
   * to the main Session then reach the replacement instead of retrying forever.
   * A failed recreation is reported to the caller, which decides whether to
   * retry or skip: only the agent this attempt decorated is returned.
   */
  private async masterAgent(): Promise<Agent> {
    const id = this.host.masterId as SessionId
    const found = await this.ctx.sessionController.resolveAgent(id)
    if (!('error' in found)) {
      // A previous recreation may have created the Session but failed while
      // decorating it. `decorate` is idempotent, so restore prompt, skills and
      // tools before any delivery reaches the model.
      await this.decorate(found.agent)
      return found.agent
    }
    if (found.error.code !== 'session/not-found') throw found.error
    return await this.ensureMaster()
  }
  /**
   * Resolves the main Session for a notice. The first few misses reschedule the
   * notice without counting a failure; sustained misses become a normal failure
   * so the queue reports the problem. The queued row stays until delivery or a
   * caller withdraws it.
   */
  private async retriedMasterAgent(): Promise<Agent> {
    try {
      const agent = await this.masterAgent()
      this.masterFailures = 0
      return agent
    } catch (error) {
      // A few short retries cover a Session being deleted or resumed. Beyond
      // that, count a normal failure so the effect health reports the problem.
      this.masterFailures++
      if (this.masterFailures > 3) throw error
      throw new Later(String(error))
    }
  }
  /** Returns whether `sessionId` already holds the message delivered under `requestId`, or `false` if the session does not exist. */
  async holds(sessionId: string, requestId: string): Promise<boolean> {
    const result = await this.ctx.sessionController.resolveAgent(sessionId as SessionId)
    return !('error' in result) && await this.agentDelivery.holds(result.agent, key(requestId))
  }
  /**
   * Deliver a message once per request id: to the next turn, the current one, or `inject`ed with its label without waking the agent.
   * @param display - Optional provenance recorded in the message source for the Web UI, never sent to the model.
   */
  async prompt(sessionId: string, requestId: string, text: string, mode: 'queue' | 'steer' | { inject: string }, authorize?: () => void,
    accepted?: () => void, display?: RelayDisplay): Promise<void> {
    const agent = sessionId === this.host.masterId
      ? await this.masterAgent()
      : await this.resolve(sessionId)
    await this.agentDelivery.send(agent, key(requestId), text, mode, this.host.lifetime, authorize, accepted, display)
  }
  /** Resolves a non-main Session, which is never recreated by a delivery. */
  private async resolve(sessionId: string): Promise<Agent> {
    const result = await this.ctx.sessionController.resolveAgent(sessionId as SessionId)
    if ('error' in result) throw result.error
    return result.agent
  }
  /**
   * Tell dsh-im not to mirror the main Session's current turn. The orchestrator
   * already sent its answer to the person with `orchestrator_reply`, so a second
   * copy from the Session sync would be a duplicate. A missing or old dsh-im
   * leaves the turn alone instead of blocking the reply.
   */
  suppressMainTurnMirror(sessionId: string): void {
    const im = dshImOf(this.host.context) ?? dshIm()
    try { im?.suppressNextSessionSyncAnswer?.(sessionId) } catch { /* Mirroring is optional. */ }
  }
  /** The id of the message `prompt` delivers under `requestId`, which DSH's inbox events name it by. */
  promptedId(requestId: string): MessageId { return messageId(key(requestId)) }
  /**
   * Enqueues a steering relay to the main Session; relays are durable and retried by `Effects` until delivered, at most once per `requestId`.
   * @param display - Optional provenance recorded in the message source for the Web UI, never sent to the model.
   */
  relay(requestId: string, text: string, display?: RelayDisplay): void { this.host.effects.enqueue('relay', requestId, { text, ...display ? { display } : {} }) }
  /** Enqueues a durable background notice for injection into the main Session; a new notice with the same `name` replaces a still-waiting notice of that `name`. */
  notify(name: string, value: Record<string, unknown>, summary: string): void { this.host.effects.enqueue('notice', name, { value, summary }) }
  /** Waits for currently runnable `notice` effects to settle and returns `'injected'` if notice `name` has reached the main Session or `'pending'` if it is still queued. */
  async delivery(name: string): Promise<'injected' | 'pending'> {
    await this.host.effects.idle('notice')
    return this.host.effects.pending('notice', name) ? 'pending' : 'injected'
  }
  /**
   * Injects a notice into one Session — the main Session, or the orchestration conversation a person is writing in, such as
   * a fork of the main Session — without waking it. A Session that is no longer loaded receives nothing.
   */
  async injectInto(sessionId: string, name: string, value: Record<string, unknown>, summary: string): Promise<void> {
    const agent = this.ctx.agents.get(sessionId as SessionId)
    if (agent === undefined) return
    const text = JSON.stringify(value)
    await this.agentDelivery.send(agent, `notice:${name}:${key(text)}`, text, { inject: summary }, this.host.lifetime)
  }
  /** Injects a notice into the main Session without waking it. A removed main Session is recreated before delivery. */
  private async inject(name: string, value: Record<string, unknown>, summary: string): Promise<void> {
    const agent = await this.retriedMasterAgent()
    // Deduplicate by notice name and payload hash so retries are idempotent while updated payloads still deliver.
    const text = JSON.stringify(value)
    await this.agentDelivery.send(agent, `notice:${name}:${key(text)}`, text, { inject: summary }, this.host.lifetime)
  }
  /** Returns the current prompt revision, the active prompt revision of each loaded Session, and whether the main Session still has a pending `'prompts'` notice. */
  status() {
    const { store, prompts, effects } = this.host
    const sessions = store.keys(KV.sessions.prompts).flatMap(name => {
      const sessionId = name.slice(KV.sessions.prompts.prefix.length), revision = store.get(name)?.at(-1)
      return this.ctx.agents.get(sessionId as SessionId) && revision !== undefined ? [{ sessionId, revision }] : []
    })
    return { revision: prompts.current().revision, sessions, notificationPending: effects.pending('notice', 'prompts') }
  }
  /** Returns the prompt version a Session runs under (the one bound on its latest model request, or the current version). */
  promptVersion(sessionId: string): PromptVersion {
    const revision = this.host.store.get(KV.sessions.prompts(sessionId))?.at(-1)
    return revision === undefined ? this.host.prompts.current() : this.host.prompts.version(revision)
  }
  /** Whether a Session is authorized to read `revision` (its active revision or any revision it previously ran under). */
  mayRead(sessionId: string, revision: number): boolean {
    return revision === this.promptVersion(sessionId).revision || (this.host.store.get(KV.sessions.prompts(sessionId)) ?? []).includes(revision)
  }
  /**
   * Returns a tool registrar for `agent` that renders tool output as JSON text and attaches `output.image` as an image
   * and `output.file` as a saved file whose read path the model receives as handle text.
   */
  private registerTool(agent: Agent, binding: SessionBinding): RegisterTool {
    return (name, description, schema, execute) => {
      binding.disposers.push(agent.ctx.tools.register({ name, description, parameters: z.toJSONSchema(schema),
        output: { schema: { type: 'object', additionalProperties: true }, render: (_args, value) => {
          const content: ContentBlock[] = [{ type: 'text', text: JSON.stringify(value) }]
          const object = value && typeof value === 'object'
          // Only an attachment reference is attached; a tool that names a file by path returns a string and stays text.
          const image: never | undefined = object && 'image' in value && typeof value.image === 'object' && value.image !== null
            ? (value as { image: never }).image : undefined
          const file: never | undefined = object && 'file' in value && typeof value.file === 'object' && value.file !== null
            ? (value as { file: never }).file : undefined
          if (image) content.push({ type: 'image', attachment: image })
          if (file) content.push({ type: 'file', attachment: file })
          return content
        } },
        execute: (args, execution) => execute(schema.parse(args), execution.signal) }))
    }
  }
  /** Returns `sessionId`'s active model-budget retry state (`{ model_retry }`) for status listings, or `{}` when not waiting on one. */
  modelRetry(sessionId: string | undefined) {
    const retry = sessionId ? this.retryHealth.get(sessionId) : undefined
    return retry ? { model_retry: retry } : {}
  }
  private updateModelHealth(): void {
    const retries = this.retryHealth.list()
    this.host.health.set(retries.length
      ? { state: 'error', detail: retries.slice(0, 5).map(item => `${item.sessionId}: ${item.provider} is over its model budget; retried ${item.attempts} times, waiting since ${item.since}; the model and retry policy are unchanged`).join('; ') + (retries.length > 5 ? `; ${retries.length - 5} more Sessions` : ''), at: retries.at(-1)!.lastAt }
      : { state: 'ready', detail: 'No managed Session is waiting on a model budget retry' })
  }
  private ticketOf(agent: Agent): Ticket | undefined {
    const ticketId = ticketOfSession(agent.id)
    return ticketId === undefined ? undefined : this.host.store.tickets.get(ticketId)
  }
  private async decorate(agent: Agent): Promise<void> {
    if (this.bindings.has(agent)) return
    const host = this.host
    const master = agent.id === host.masterId
    const ticket = master ? undefined : this.ticketOf(agent)
    if (!master && !ticket) { this.limitSubagent(agent); return }
    const binding: SessionBinding = { disposers: [] }
    this.bindings.set(agent, binding)
    this.retryHealth.restore(agent.id, agent.session.snapshotEvents())
    if (agent.status === 'idle') this.retryHealth.clear(agent.id)
    this.updateModelHealth()
    // Disable variable interpolation so literal ${{ ... }} expressions in team prompts are preserved.
    binding.disposers.push(agent.ctx.systemPrompt.section({ name: 'dsh-superagent-policy', order: 9999, interpolate: false, text: context => {
      const version = this.promptFor(agent, context.signal !== undefined)
      const current = ticket && host.store.tickets.get(ticket.id)
      // A design Ticket's Executor Session is its design session: it reads the design role and design work, not the
      // implementation ones. The main Session never takes that path.
      const composed = host.prompts.compose(version.config, master ? 'orchestrator' : 'worker',
        current ? host.environment(current) : undefined, !master && !!current?.design)
      return `[dsh-superagent prompt revision ${version.revision}]\n${composed}\n${current ? mandateInstructions(current.mandate) : ''}`
    }, ...(master ? { complete: true } : {}) }))
    // A recreated skill scope (e.g. after the skills service restarts) starts empty, so reset `binding.skills` before rebinding.
    const skillScope = agent.ctx.inject(['skills'], scope => {
      binding.scope = scope
      binding.skills = undefined
      this.bindSkills(binding, host.prompts.current())
    })
    binding.disposers.push(() => { skillScope.dispose().catch((error: unknown) => { this.ctx.logger.warn('dsh-superagent could not release a skill scope: %s', String(error)) }) })
    await skillScope
    // Bail out if the agent was disposed while awaiting the skill scope.
    if (this.bindings.get(agent) !== binding) return
    const register = this.registerTool(agent, binding)
    for (const tool of host.tools(agent, ticket)) register(tool.name, tool.description, tool.schema, tool.execute)
    if (master) {
      binding.disposers.push(agent.ctx.tools.restrict({ allow: ['skill', 'bash', 'read', 'read_image', 'job_output', 'job_list', 'job_kill'] }),
        agent.ctx.tools.guard(execution => noWait(execution, () => this.routed(agent))))
    } else {
      // An Executor Session keeps the profile's work tools it has, which DSH requires to be known; its own tools are not masked.
      // A design Ticket's session gets read-only tools instead, so its documents can only come through the host's writer.
      binding.disposers.push(...ticket!.design ? this.designOnly(agent, ticket!.id) : this.workOnly(agent, ticket!.id))
    }
  }
  /**
   * Whether a Session runs the router preset: as DSH's preset registry last selected it, read through the session projection
   * on a DSH whose registry has no `presetForSession`, else as it was created; `standard`, the safer caps, when unreadable.
   */
  private routed(agent: Agent): boolean {
    try {
      const presets = this.ctx.get('agentPresets') as { presetForSession?: (session: Agent['session']) => string | null } | undefined
      const projections = this.ctx.get('sessionProjections') as { stateOf?: (session: Agent['session'], key: string) => unknown } | undefined
      const selected = typeof presets?.presetForSession === 'function' ? presets.presetForSession(agent.session)
        : projections?.stateOf?.(agent.session, 'agentPreset')
      return (selected ?? agent.session.header.agentPreset) === ROUTER_PRESET
    } catch { return false }
  }
  /**
   * An Executor Session's tools: only the profile's work tools, which DSH requires to be known, and none once its ticket
   * ended. A failed or blocked worker keeps its tools, so a person may continue it in its Session; only automated input waits
   * (see the executor). Read inherited tools through the parent scope, which includes the preset's tools. The global view
   * misses preset tools; the agent's own view also includes local tools such as subagent, which restrict refuses to name.
   */
  private workOnly(agent: Agent, ticketId: string): (() => void)[] {
    return this.limitTicketTools(agent, ticketId, WORK_TOOLS)
  }
  /**
   * A design session's tools: only the profile's read-only tools, and none once its ticket ended. No shell, shell job,
   * subagent or file-editing tool is kept, and the design submission tool is the only path to a written document.
   */
  private designOnly(agent: Agent, ticketId: string): (() => void)[] {
    return this.limitTicketTools(agent, ticketId, DESIGN_TOOLS)
  }

  /** Update optional Studio tools if the active profile publishes or removes them. */
  private limitTicketTools(agent: Agent, ticketId: string, names: readonly string[]): (() => void)[] {
    const store = this.host.store
    const parent = scopeParentOf(agent)
    const has = (name: string) => Boolean(agent.ctx.tools.get(name, parent))
    const fixed = names.filter(name => !STUDIO_TOOLS.includes(name) && has(name))
    const optional = names.filter(name => STUDIO_TOOLS.includes(name))
    let studio = optional.filter(has)
    let release = agent.ctx.tools.restrict({ allow: [...fixed, ...studio] })
    const watch = this.ctx.on('tools/change', () => {
      const next = optional.filter(has)
      if (next.length === studio.length && next.every((name, index) => name === studio[index])) return
      // Restrict also publishes tools/change. Record the next mask before installing it.
      const previousStudio = studio
      const previousRelease = release
      studio = next
      try {
        release = agent.ctx.tools.restrict({ allow: [...fixed, ...studio] })
      } catch (error) {
        studio = previousStudio
        throw error
      }
      previousRelease()
    })
    return [watch, () => release(), agent.ctx.tools.guard(() => {
      const current = store.tickets.get(ticketId)
      return !current || !liveTicket(current) ? 'Ticket ended; new work needs a new authorized ticket' : undefined
    })]
  }
  /**
   * A worker's descendants retain the Ticket's tool restrictions and its end guard, whether they use the standard
   * preset or a Game Studio role. Other Agents keep their own policy.
   */
  private limitSubagent(agent: Agent): void {
    let parent = agent.session.header.parentSession
    // Up the subagents' parents to the worker, which are loaded while their subagents run.
    for (let depth = 0; parent !== undefined && ticketOfSession(parent) === undefined && depth < 8; depth++) {
      parent = this.ctx.agents.get(parent)?.session.header.parentSession
    }
    const ticketId = parent === undefined ? undefined : ticketOfSession(parent)
    if (ticketId === undefined || !this.host.store.tickets.get(ticketId)) return
    this.bindings.set(agent, { disposers: this.workOnly(agent, ticketId), subagent: true })
  }
  /** Register the skills of a prompt version in the agent's skill scope, in place of an earlier version's. */
  private bindSkills(binding: SessionBinding, version: PromptVersion): void {
    const { scope, skills: previous } = binding
    if (!scope || previous?.revision === version.revision) return
    previous?.dispose()
    const disposers: (() => void)[] = []
    for (const [name, content] of this.host.prompts.skills(version.config)) {
      const bundled = name === 'feishu' ? bundledSkills.feishu : undefined
      const body = version.config.skills[name] ?? ''
      const description = bundled?.description ?? (body.replace(/\s+/g, ' ').slice(0, 120) || 'Custom dsh-superagent operational skill.')
      // Named explicitly: this scope is an anonymous `ctx.inject` child, so the
      // registry cannot derive the contributing plugin from the fiber.
      disposers.push(scope.skills.register({ name: `${SKILL_PREFIX}${name}`, description, content, source: 'runtime', owner: 'dsh-superagent',
        ...(bundled ? { resourceBase: { kind: 'directory' as const, path: dirname(bundled.path) } } : {}) }))
    }
    binding.skills = { revision: version.revision, dispose: () => { disposers.forEach(dispose => dispose()) } }
  }
  /** Return the current prompt version, updating the agent's skills and recording the revision in Store when bound to a model request. */
  private promptFor(agent: Agent, bind: boolean): PromptVersion {
    const version = this.host.prompts.current()
    if (!bind) return version
    const binding = this.bindings.get(agent)
    if (binding) this.bindSkills(binding, version)
    const { store } = this.host
    const revisions = store.get(KV.sessions.prompts(agent.id)) ?? []
    const bound = [...revisions.filter(revision => revision !== version.revision), version.revision]
    if (revisions.at(-1) !== version.revision) store.set(KV.sessions.prompts(agent.id), bound)
    return version
  }
  /** Releases registrations for `agent` in reverse order (LIFO); disposing its skill scope releases its skills as well. */
  private release(agent: Agent): void {
    const binding = this.bindings.get(agent)
    if (!binding) return
    this.bindings.delete(agent)
    binding.skills?.dispose()
    for (const dispose of binding.disposers.splice(0).reverse()) {
      try { dispose() } catch (error) { this.ctx.logger.warn('dsh-superagent could not release what it registered for a Session: %s', String(error)) }
    }
  }
  /** Releases prompt sections, skills, and tools registered by `Sessions` across all decorated agents. */
  dispose(): void { for (const agent of [...this.bindings.keys()]) this.release(agent) }
}
