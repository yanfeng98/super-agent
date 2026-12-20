/** Agent activation, composition, and initial model route owned by API Session. */

import type {} from '@deepseek-ai/dsh-fs'
import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent, AgentHandle, AgentOptions, AgentSetup } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-agent-default-model'
import { installModelSelection } from '@deepseek-ai/dsh-agent'
import { isFallbackChainChoice } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Session, SessionId } from '@deepseek-ai/dsh-session'
import { SessionQueryError, type SessionObservation } from '@deepseek-ai/dsh-session-query'
import { RemoteError, remoteErrorOf } from '@deepseek-ai/dsh-typert-protocol'
import type {} from '@deepseek-ai/dsh-typert-registry'

/** Cold Session identity absent from persistence. */
export class ApiSessionNotFound extends Error {}

/** Session identity whose lifecycle belongs to subagent routing. */
export class ApiSessionSubagentOwnership extends Error {
  /** @param sessionId - identity reserved to subagent routing. */
  constructor(readonly sessionId: SessionId) {
    super(`session "${sessionId}" is a subagent session; use subagent delivery`)
  }
}

/** Explicit-id creation attempted to adopt a Session under another cwd. */
export class ApiSessionCwdConflict extends Error {
  constructor(
    readonly sessionId: SessionId,
    readonly requestedCwd: string,
    readonly existingCwd: string | undefined,
  ) {
    super(
      existingCwd === undefined
        ? `session "${sessionId}" records no cwd and cannot be adopted for "${requestedCwd}"`
        : `session "${sessionId}" belongs to "${existingCwd}", not "${requestedCwd}"`,
    )
  }
}

/** Reuse of a Session named an Agent preset while the deployment composes no preset roster. */
export class ApiSessionPresetConflict extends Error {
  constructor(
    readonly sessionId: SessionId,
    readonly requestedPreset: string,
  ) {
    super(`the deployment composes no agent preset roster, so session "${sessionId}" cannot run preset "${requestedPreset}"`)
  }
}

/** A blank Session chosen for reuse started a turn before this Host acquired its writer. */
class ApiSessionStartedSinceObserved extends Error {}

/** Placement and Agent preset for one Session created for a new conversation. */
export interface ApiSessionCreateRequest {
  /** Blank Session to reuse, or the identity of a new Session when none is stored under it. */
  readonly sessionId?: SessionId
  /** Directory the Session owns. */
  readonly cwd: string
  /** Preset the Session runs; the configured default when omitted. */
  readonly agentPreset?: string
  /**
   * Placement rule the caller owns, such as Workspace membership and archive state.
   * @param sessionId - existing Session named by the request.
   * @returns whether that Session may be reused.
   */
  readonly reusable: (sessionId: SessionId) => boolean
}

/** The Session one creation request created or reused. */
export interface ApiSessionCreated {
  /** Live Agent of the Session. */
  readonly agent: Agent
  /** Preset the Session ran when the request finished, before a later request for the same identity; absent without a roster. */
  readonly agentPreset: string | undefined
}

/** Resolved preset and pre-publication Agent setup for one create or resume. */
interface ApiSessionComposition {
  readonly agentPreset?: string
  readonly setup: AgentSetup
}

/** Failures produced while resolving one ordinary Session identity to its live Agent. */
export type ApiSessionAgentError = RemoteError<'session/not-found' | 'session/agent-busy' | 'session/writer-held' | 'gateway/internal'>

/** Result of resolving one ordinary Session identity to its live Agent. */
export type ApiSessionAgentResult =
  | { readonly agent: Agent }
  | { readonly error: ApiSessionAgentError }

/**
 * Test whether generic Session routing must leave an identity to subagent routing.
 * @param session - Attached or live Session whose origin is tested.
 * @returns whether subagent routing owns the Session identity.
 */
export function hasApiSessionSubagentOwner(session: Pick<Session, 'header'>): boolean {
  return session.header.origin === 'subagent'
}

/**
 * Build the stable caller-facing subagent ownership rejection.
 * @param sessionId - Session identity owned by subagent routing.
 * @returns a stable Session-domain failure.
 */
export function apiSessionSubagentOwnershipError(sessionId: SessionId): ApiSessionAgentError {
  return new RemoteError(
    'session/agent-busy',
    `session "${sessionId}" is owned by subagent routing`,
    { reason: 'use subagent delivery for this child session' },
  )
}

/** Owns every operation that may create, resume, or configure a Web Agent. */
export class ApiSessionAgentController {
  private readonly resumes = new Map<SessionId, Promise<Agent>>()
  private readonly claims = new Map<SessionId, Promise<void>>()
  private readonly imageAdmissionChains = new WeakMap<Agent, Promise<void>>()
  /**
   * Handles for every Agent this controller created, resumed, or adopted from a
   * fork. The handle is the only capability that can tear one agent down, and
   * Session edit and deletion need it: without it a live agent keeps its
   * persistence write handle open for the Host lifetime, so its log can never
   * be rewritten or removed.
   */
  private readonly handles = new Map<SessionId, AgentHandle>()
  /** Sessions currently being deleted, fenced against a concurrent resume. */
  private readonly deleting = new Set<SessionId>()
  /** Per-Session exclusive operations: edits and deletion run one at a time. */
  private readonly exclusive = new Map<SessionId, Promise<void>>()
  /**
   * Sessions whose exclusive owner is rewriting the stored log, mapped to that
   * owner's token. Other resolutions and compositions refuse until it ends.
   */
  private readonly editing = new Map<SessionId, symbol>()

  /** @param ctx - Host context carrying Agent, model, persistence, and Typert services. */
  constructor(private readonly ctx: Context) {}

  /**
   * Configure Session and Agent lookups for Typert.
   */
  initialize(): void {
    const ctx = this.ctx
    ctx.typert.lookups.configure('agent', async (sessionId: SessionId) => {
      const found = await this.resolveAgent(sessionId)
      if ('error' in found) throw found.error
      return found.agent
    })
    ctx.typert.lookups.configure('session', async (sessionId: SessionId) => {
      const found = await this.resolveAgent(sessionId)
      if ('error' in found) throw found.error
      return found.agent.session
    })
    ctx.typert.contexts.configureHost('agent', async (sessionId: SessionId) => {
      const found = await this.resolveAgent(sessionId)
      if ('error' in found) throw found.error
      return found.agent.ctx
    })
  }

  /**
   * Resolve or resume one ordinary Session, deduplicating concurrent resumes.
   * @param sessionId - ordinary Session identity.
   * @returns the live Agent or a stable Session-domain failure.
   */
  async resolveAgent(sessionId: SessionId): Promise<ApiSessionAgentResult> {
    return this.resolve(sessionId)
  }

  /**
   * Resolve one ordinary Session from an already-retained exact observation.
   * @param observation - Host-owned observation whose preparation stays pinned through setup.
   * @returns the live Agent or a stable Session-domain failure.
   */
  async resolveObservedAgent(observation: SessionObservation): Promise<ApiSessionAgentResult> {
    return this.resolve(observation.header.id, observation)
  }

  /**
   * Resolve or resume one Session for the exclusive owner rewriting its log.
   * The owner token admits its own re-open while every other caller is refused.
   * @param sessionId - Session being edited in place.
   * @param token - token returned by {@link beginEdit} for this operation.
   * @returns the live Agent or a stable Session-domain failure.
   */
  async resolveAgentForEdit(sessionId: SessionId, token: symbol): Promise<ApiSessionAgentResult> {
    return this.resolve(sessionId, undefined, token)
  }

  /**
   * Retain the handle of an Agent created outside this controller, such as a
   * forked Session, so exclusive edit and deletion can release it.
   * @param handle - live Agent handle published under its Agent's Session id.
   */
  retainHandle(handle: AgentHandle): void {
    this.handles.set(handle.agent.id, handle)
  }

  /**
   * Serialize one destructive Session operation against every other edit and
   * deletion of the same identity.
   * @param sessionId - Session whose exclusive use is requested.
   * @param operation - work that runs after the previous holder resolves.
   * @returns the operation result or rejection.
   */
  async runExclusive<Value>(sessionId: SessionId, operation: () => Promise<Value>): Promise<Value> {
    const prior = this.exclusive.get(sessionId) ?? Promise.resolve()
    const gate = Promise.withResolvers<void>()
    const tail = prior.then(() => gate.promise)
    this.exclusive.set(sessionId, tail)
    await prior
    try {
      return await operation()
    } finally {
      gate.resolve()
      if (this.exclusive.get(sessionId) === tail) this.exclusive.delete(sessionId)
    }
  }

  /**
   * Fence the Session against every other resolution while its exclusive owner
   * rewrites the stored log.
   * @param sessionId - Session entering the rewrite.
   * @returns the owner token {@link resolveAgentForEdit} requires.
   */
  beginEdit(sessionId: SessionId): symbol {
    const token = Symbol(`session-edit:${sessionId}`)
    this.editing.set(sessionId, token)
    return token
  }

  /**
   * Release the rewrite fence if this owner still holds it.
   * @param sessionId - Session whose rewrite ends.
   * @param token - token returned by {@link beginEdit}.
   */
  endEdit(sessionId: SessionId, token: symbol): void {
    if (this.editing.get(sessionId) === token) this.editing.delete(sessionId)
  }

  /**
   * Whether one Session is inside an in-place rewrite. The Session keeps its
   * catalog identity across that release, so its disposal is not a removal.
   * @param sessionId - Session identity to test.
   * @returns whether an exclusive owner is rewriting its log.
   */
  isEditing(sessionId: SessionId): boolean {
    return this.editing.has(sessionId)
  }

  private async resolve(
    sessionId: SessionId,
    observation?: SessionObservation,
    editToken?: symbol,
  ): Promise<ApiSessionAgentResult> {
    if (this.deleting.has(sessionId)) {
      return { error: new RemoteError('session/not-found', `session "${sessionId}" is being deleted`, { sessionId }) }
    }
    const editing = this.editing.get(sessionId)
    if (editing !== undefined && editing !== editToken) {
      return {
        error: new RemoteError(
          'session/agent-busy',
          `session "${sessionId}" is being rewritten in place`,
          { reason: 'SESSION_EDIT_IN_PROGRESS' },
        ),
      }
    }
    const live = this.liveAgent(sessionId)
    if (live !== undefined) return live
    const attached = this.ctx.sessions.get(sessionId)
    if (attached !== undefined && hasApiSessionSubagentOwner(attached)) {
      return { error: apiSessionSubagentOwnershipError(sessionId) }
    }

    let resume = this.resumes.get(sessionId)
    if (resume === undefined) {
      resume = this.resume(sessionId, observation).finally(() => { this.resumes.delete(sessionId) })
      this.resumes.set(sessionId, resume)
    }
    try {
      const agent = await resume
      // A shared resume can publish an identity that subagent routing adopts
      // before every waiter observes it; apply the live ownership policy again.
      const published = this.liveAgent(sessionId)
      return published ?? { agent }
    } catch (error: unknown) {
      if (error instanceof ApiSessionNotFound) {
        return { error: new RemoteError('session/not-found', error.message, { sessionId }) }
      }
      if (error instanceof ApiSessionSubagentOwnership) {
        return { error: apiSessionSubagentOwnershipError(error.sessionId) }
      }
      const raced = this.liveAgent(sessionId)
      if (raced !== undefined) return raced
      const racedSession = this.ctx.sessions.get(sessionId)
      if (racedSession !== undefined && hasApiSessionSubagentOwner(racedSession)) {
        return { error: apiSessionSubagentOwnershipError(sessionId) }
      }
      if (error instanceof Error && error.name === 'SessionAlreadyOwnedError') {
        return { error: new RemoteError('session/writer-held', error.message, { sessionId }) }
      }
      return {
        error: new RemoteError(
          'gateway/internal',
          `resume failed for session "${sessionId}": ${String(error)}`,
          {},
        ),
      }
    }
  }

  /**
   * Create a Session for a new conversation, reusing the named blank Session
   * while it is still reusable. A reused Session runs the requested preset, or
   * the configured default when the request names none; the preset it recorded
   * is not resolved, and a change is logged as `agent-preset/selected` before
   * the Agent is published. A named Session that has started a turn, fails the
   * caller's placement rule, or is written by another owner stays unchanged,
   * and a new Session is created instead. Requests naming one identity run in
   * arrival order, including their preset resolution, and check the named
   * Session's directory and ownership before resolving the preset.
   * @param request - optional Session to reuse, directory, preset, and placement rule.
   * @returns the reused or created Session and the preset it ran when this request finished.
   * @throws ApiSessionCwdConflict when the named Session belongs to another directory.
   * @throws ApiSessionSubagentOwnership when subagent routing owns the named Session.
   * @throws RemoteError `agent-preset/no-default` when a preset is required but none was selected or configured,
   * or `agent-preset/not-found` or `agent-preset/invalid` for an unavailable preset.
   * @throws ApiSessionPresetConflict when no roster is composed and the request names a preset for a reused Session.
   */
  async createSession(request: ApiSessionCreateRequest): Promise<ApiSessionCreated> {
    const named = request.sessionId
    if (named === undefined) return this.created(await this.createMinted(request.cwd, await this.composeAgent(request.agentPreset)))
    return this.inOrder(named, async () => this.created(await this.claim(named, request)))
  }

  /**
   * Read the current Agent preset from the Session projection.
   * @param session - live Session whose projection state is available.
   * @returns the current preset, or undefined without a preset service or recorded selection.
   */
  presetForSession(session: Session): string | undefined {
    return this.ctx.get('agentPresets')?.presetForSession(session) ?? undefined
  }

  /**
   * Serialize image admission and model selection for one Agent.
   * @param agent - live Agent that owns the serialization chain.
   * @param operation - asynchronous operation admitted after prior work settles.
   * @returns the operation result or rejection.
   */
  serializeImageAdmission<Value>(agent: Agent, operation: () => Promise<Value>): Promise<Value> {
    const result = (this.imageAdmissionChains.get(agent) ?? Promise.resolve()).then(operation)
    this.imageAdmissionChains.set(agent, result.then(() => undefined, () => undefined))
    return result
  }

  /**
   * Resolve the preset id and pre-publication Agent setup for a create or resume.
   * @param presetId - requested preset or the configured default when omitted.
   * @returns the resolved preset identity and Agent setup callback.
   */
  async composeAgent(presetId: string | undefined): Promise<ApiSessionComposition> {
    const presets = this.ctx.get('agentPresets')
    if (presets === undefined) {
      return { setup: (agentCtx) => { installModelSelection(agentCtx) } }
    }
    const resolvedId = (await presets.resolve(presetId)).id
    return {
      agentPreset: resolvedId,
      setup: async (agentCtx) => {
        installModelSelection(agentCtx)
        await presets.mount(agentCtx, resolvedId)
      },
    }
  }

  private liveAgent(sessionId: SessionId): ApiSessionAgentResult | undefined {
    const agent = this.ctx.agents.get(sessionId)
    if (agent === undefined) return undefined
    return hasApiSessionSubagentOwner(agent.session)
      ? { error: apiSessionSubagentOwnershipError(sessionId) }
      : { agent }
  }

  private async resume(sessionId: SessionId, supplied?: SessionObservation): Promise<Agent> {
    if (supplied !== undefined) return this.resumeObserved(sessionId, supplied)
    try {
      using observation = await this.ctx.sessionQuery.observeSession(sessionId)
      return await this.resumeObserved(sessionId, observation)
    } catch (error: unknown) {
      if (error instanceof SessionQueryError
        && error.code === 'SESSION_QUERY_SESSION_NOT_FOUND') {
        throw new ApiSessionNotFound(`session "${sessionId}" not found`)
      }
      throw error
    }
  }

  private async resumeObserved(
    sessionId: SessionId,
    observation: SessionObservation,
  ): Promise<Agent> {
    if (observation.header.id !== sessionId || observation.header.cwd === undefined) {
      throw new ApiSessionNotFound(`session "${sessionId}" not found`)
    }
    if (hasApiSessionSubagentOwner({ header: observation.header })) {
      throw new ApiSessionSubagentOwnership(sessionId)
    }
    const composition = await this.composeAgent(this.presetForObservation(observation))
    const published = this.ctx.sessions.get(sessionId)
    if (published !== undefined && hasApiSessionSubagentOwner(published)) {
      throw new ApiSessionSubagentOwnership(sessionId)
    }
    const handle = await this.ctx.agents.resume({
      resumeSessionId: sessionId,
      agentOptions: this.agentOptions(),
      setup: composition.setup,
    })
    this.handles.set(handle.agent.id, handle)
    return handle.agent
  }

  /**
   * Fence a session against new resumes while its deletion runs. An
   * already-started resume is awaited by {@link disposeAgent}.
   * @param sessionId - session whose removal is beginning.
   */
  beginDeletion(sessionId: SessionId): void {
    this.deleting.add(sessionId)
  }

  /**
   * Release the deletion fence so the identity can be resumed again after a
   * refused or failed removal.
   * @param sessionId - session whose removal attempt ended.
   */
  endDeletion(sessionId: SessionId): void {
    this.deleting.delete(sessionId)
  }

  /**
   * Tear down the live Agent this controller created for one session, if any.
   * Waits for an in-flight resume first, so a deletion cannot race a
   * publication that would otherwise recreate the log it just removed.
   * @param sessionId - session whose Agent must stop and release its write handle.
   * @returns whether a retained handle was disposed.
   */
  async disposeAgent(sessionId: SessionId): Promise<boolean> {
    // A named creation that began before the fence may still resume or create
    // the Session; let it finish so its handle is retained and released here.
    const claim = this.claims.get(sessionId)
    if (claim !== undefined) await claim
    const inflight = this.resumes.get(sessionId)
    if (inflight !== undefined) await inflight.then(() => undefined, () => undefined)
    const handle = this.handles.get(sessionId)
    if (handle === undefined) return false
    this.handles.delete(sessionId)
    await handle.dispose()
    return true
  }

  private async inOrder<Value>(sessionId: SessionId, operation: () => Promise<Value>): Promise<Value> {
    const result = (this.claims.get(sessionId) ?? Promise.resolve()).then(operation)
    const settled = result.then(() => undefined, () => undefined)
    this.claims.set(sessionId, settled)
    try {
      return await result
    } finally {
      if (this.claims.get(sessionId) === settled) this.claims.delete(sessionId)
    }
  }

  /** @returns the reused Session, a new Session under `sessionId` when none is stored, or a new Session under a minted identity. */
  private async claim(sessionId: SessionId, request: ApiSessionCreateRequest): Promise<Agent> {
    // A removal owns this identity until it settles: mint a fresh Session
    // instead of resuming or recreating the one its log is being deleted from.
    if (this.deleting.has(sessionId)) {
      return this.createMinted(request.cwd, await this.composeAgent(request.agentPreset))
    }
    // An in-place edit owns the identity while its log is being replaced; a
    // create naming it must not resume the log mid-rewrite.
    if (this.editing.has(sessionId)) {
      throw new RemoteError(
        'session/agent-busy',
        `session "${sessionId}" is being rewritten in place`,
        { reason: 'SESSION_EDIT_IN_PROGRESS' },
      )
    }
    const attached = this.ctx.sessions.get(sessionId)
    const live = this.ctx.agents.get(sessionId)
    if (attached !== undefined && hasApiSessionSubagentOwner(attached)) {
      throw new ApiSessionSubagentOwnership(sessionId)
    }
    if (live !== undefined) {
      if (!await this.namesDirectory(live.session.header.cwd, request.cwd)) {
        throw new ApiSessionCwdConflict(live.id, request.cwd, live.session.header.cwd)
      }
      const composition = await this.composeAgent(request.agentPreset)
      return await this.reuseLive(live, request, composition) ?? this.createMinted(request.cwd, composition)
    }
    let observation: SessionObservation
    try {
      observation = await this.ctx.sessionQuery.observeSession(sessionId)
    } catch (error: unknown) {
      if (!(error instanceof SessionQueryError) || error.code !== 'SESSION_QUERY_SESSION_NOT_FOUND') throw error
      return this.createAgent(sessionId, request.cwd, await this.composeAgent(request.agentPreset))
    }
    let reusable: boolean
    {
      using observed = observation
      if (hasApiSessionSubagentOwner({ header: observed.header })) {
        throw new ApiSessionSubagentOwnership(sessionId)
      }
      if (!await this.namesDirectory(observed.header.cwd, request.cwd)) {
        throw new ApiSessionCwdConflict(sessionId, request.cwd, observed.header.cwd)
      }
      // oxlint-disable-next-line typescript/no-deprecated -- Existing Session history read; migration deferred.
      reusable = request.reusable(sessionId) && !observed.events.some(event => event.type === 'turn/start')
    }
    const composition = await this.composeAgent(request.agentPreset)
    if (!reusable) return this.createMinted(request.cwd, composition)
    this.assertPresetApplicable(sessionId, request.agentPreset)
    try {
      const handle = await this.ctx.agents.resume({
        resumeSessionId: sessionId,
        agentOptions: this.agentOptions(),
        setup: this.reuseSetup(composition),
      })
      this.handles.set(handle.agent.id, handle)
      return handle.agent
    } catch (error: unknown) {
      if (error instanceof ApiSessionStartedSinceObserved) return this.createMinted(request.cwd, composition)
      if (!(error instanceof Error) || error.name !== 'SessionAlreadyOwnedError') throw error
      // Another resume in this process may hold the writer for the Agent it published.
      return this.ctx.agents.get(sessionId) === undefined
        ? this.createMinted(request.cwd, composition)
        : this.claim(sessionId, request)
    }
  }

  /** @returns the live blank Session under the requested preset, or undefined when it cannot be reused. */
  private async reuseLive(
    live: Agent,
    request: ApiSessionCreateRequest,
    composition: ApiSessionComposition,
  ): Promise<Agent | undefined> {
    if (!request.reusable(live.id) || !this.isBlank(live.session)) return undefined
    this.assertPresetApplicable(live.id, request.agentPreset)
    const current = this.presetForSession(live.session)
    const presets = this.ctx.get('agentPresets')
    const target = composition.agentPreset
    if (presets === undefined || target === undefined || target === current) return live
    try {
      await presets.select(live, target)
    } catch (error: unknown) {
      if (remoteErrorOf(error)?.code !== 'agent-preset/locked') throw error
      return undefined
    }
    return live
  }

  /** Setup that re-checks blankness under the acquired writer, then records a preset change before publication. */
  private reuseSetup(composition: ApiSessionComposition): AgentSetup {
    return async (agentCtx, agent) => {
      if (!this.isBlank(agent.session)) throw new ApiSessionStartedSinceObserved()
      const commit = await composition.setup(agentCtx, agent)
      const target = composition.agentPreset
      if (target !== undefined && this.presetForSession(agent.session) !== target) {
        agent.session.append('agent-preset/selected', { agentPreset: target })
      }
      return commit
    }
  }

  /** Whether no turn has started or is running. */
  private isBlank(session: Session): boolean {
    const boundary = this.ctx.agents.turnBoundaryOf(session)
    return boundary.openTurnStartSeq === null && boundary.lastTurn === 0
  }

  /** Without a roster, reuse cannot apply a named preset. */
  private assertPresetApplicable(sessionId: SessionId, requested: string | undefined): void {
    if (requested === undefined || this.ctx.get('agentPresets') !== undefined) return
    throw new ApiSessionPresetConflict(sessionId, requested)
  }

  private created(agent: Agent): ApiSessionCreated {
    return { agent, agentPreset: this.presetForSession(agent.session) }
  }

  private createMinted(cwd: string, composition: ApiSessionComposition): Promise<Agent> {
    return this.createAgent(brandString<SessionId>(`session-${randomUUID()}`), cwd, composition)
  }

  private async createAgent(sessionId: SessionId, cwd: string, composition: ApiSessionComposition): Promise<Agent> {
    try {
      await mkdir(cwd, { recursive: true })
    } catch (error: unknown) {
      throw new Error(`failed to ensure project directory "${cwd}": ${String(error)}`, { cause: error })
    }
    const handle = await this.ctx.agents.create({
      sessionId,
      agentOptions: this.agentOptions(),
      meta: {
        cwd: await this.canonical(cwd),
        ...(composition.agentPreset === undefined ? {} : { agentPreset: composition.agentPreset }),
      },
      setup: composition.setup,
    })
    this.handles.set(handle.agent.id, handle)
    return handle.agent
  }

  /** The canonical spelling of a project directory, which new headers record; see SessionHeader.cwd. */
  private async canonical(cwd: string): Promise<string> {
    const fs = this.ctx.get('fs')
    return fs === undefined ? cwd : fs.processPath(await fs.resolve(cwd))
  }

  /**
   * Whether a request names the directory a Session header records: by the recorded spelling, or by a
   * spelling such as a symlink whose canonical form the header records.
   */
  private async namesDirectory(recorded: string | undefined, requested: string): Promise<boolean> {
    return recorded === requested || (recorded !== undefined && recorded === await this.canonical(requested))
  }

  /**
   * Agent options every Agent this controller creates or resumes receives.
   * @returns options whose provider, model, and reasoning effort are read from the default selection on each access.
   */
  agentOptions(): AgentOptions {
    const defaults = this.ctx.agentDefaultModel
    // A Session that records no selection or request follows default changes.
    return {
      get provider() {
        const choice = defaults.currentSelection()
        return isFallbackChainChoice(choice) ? undefined : choice.provider
      },
      get model() {
        const choice = defaults.currentSelection()
        return isFallbackChainChoice(choice) ? undefined : choice.model
      },
      get reasoningEffort() {
        const choice = defaults.currentSelection()
        return isFallbackChainChoice(choice) ? undefined : choice.reasoningEffort
      },
      get fallbackChain() {
        const choice = defaults.currentSelection()
        return isFallbackChainChoice(choice) ? choice.chainId : undefined
      },
    }
  }

  /**
   * Read the current Agent preset from an all-projections observation.
   * @param observation - exact Session observation carrying its projection snapshot.
   * @returns the current preset, or undefined when the capability is absent.
   */
  presetForObservation(observation: SessionObservation): string | undefined {
    if (observation.projections === undefined) {
      throw new Error('api-session: Agent activation requires a projected Session observation')
    }
    return observation.projections.values.agentPreset ?? undefined
  }
}
