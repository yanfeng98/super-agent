/** Agent-owned model selection, its durable projection, and scoped switch notices.
 * @module @deepseek-ai/dsh-agent/model-selection
 */
import type { Context } from '@deepseek-ai/cordis'
import type { AgentOptions, Model, PreStepDecision } from './runtime-types.ts'
import type {
  FallbackChainActiveEntry, FallbackChainEntryPosition, FallbackSwitchEventData, ModelChoice, ModelSelection,
} from './types.ts'
import {
  boundContextSummary, createUserMessage, isFallbackChainChoice, type ContextFormed, type UserMessage,
} from '@deepseek-ai/dsh-llm'
import { brandString } from '@deepseek-ai/dsh-brand'
import type {
  FallbackChain, FallbackChainChoice, FallbackChainId, LlmFailure, ProviderRequestId, ReasoningEffortId,
} from '@deepseek-ai/dsh-llm/types'
import type { Session, EpochHeader } from '@deepseek-ai/dsh-session'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import { z } from 'zod'

/**
 * Durable model-selection state for one Session. An effort the adapter
 * defaulted on a recorded request is omitted, so later requests resolve the
 * default again instead of pinning it as a choice.
 */
export interface ModelSelectionProjectionState {
  /** Selection used by the latest recorded model request. */
  readonly lastUsed: ModelSelection | null
  /** Later recorded selection not yet retired by a matching ordinary request header. */
  readonly pending: ModelChoice | null
  /** Entry that took over by fallback in the current turn. */
  readonly activeEntry: FallbackChainActiveEntry | null
  /** Latest durable fallback switch recorded in the session. */
  readonly latestSwitch: FallbackSwitchEventData | null
}

/**
 * Build a detached selection, omitting an absent effort.
 * @param provider - provider route.
 * @param model - provider-owned model id.
 * @param reasoningEffort - explicit effort; omission follows adapter defaults.
 * @returns a detached selection.
 */
function toSelection(provider: string, model: string, reasoningEffort: ReasoningEffortId | undefined): ModelSelection {
  return { provider, model, ...reasoningEffort === undefined ? {} : { reasoningEffort } }
}

/** Build a detached copy of any model choice. */
function toChoice(choice: Readonly<ModelChoice>): ModelChoice {
  if (isFallbackChainChoice(choice)) return { kind: 'fallback-chain', chainId: choice.chainId }
  return toSelection(choice.provider, choice.model, choice.reasoningEffort)
}

/**
 * Compare provider and model without comparing reasoning effort.
 * @param left - first selection.
 * @param right - second selection.
 * @returns whether both selections name the same route.
 */
function sameRoute(left: ModelSelection, right: ModelSelection): boolean {
  return left.provider === right.provider && left.model === right.model
}

/**
 * Compare complete ordinary selections, treating absent effort as its own value.
 * @param left - first selection, or no recorded selection.
 * @param right - second selection, or no recorded selection.
 * @returns whether both selections agree.
 */
function sameModelSelection(left: ModelSelection | null, right: ModelSelection | null): boolean {
  return left === right || (left !== null && right !== null
    && sameRoute(left, right) && left.reasoningEffort === right.reasoningEffort)
}

/**
 * Compare complete model choices, including chain identity and ordinary effort.
 * @param left - first choice, or no recorded choice.
 * @param right - second choice, or no recorded choice.
 * @returns whether both choices agree.
 */
function sameModelChoice(left: ModelChoice | null, right: ModelChoice | null): boolean {
  if (left === right) return true
  if (left === null || right === null) return false
  const leftChain = isFallbackChainChoice(left)
  const rightChain = isFallbackChainChoice(right)
  if (leftChain || rightChain) return leftChain && rightChain && left.chainId === right.chainId
  return sameRoute(left, right) && left.reasoningEffort === right.reasoningEffort
}

/**
 * Resolve the live options' model choice. A fallback chain takes precedence
 * over provider and model fields.
 * @param options - Agent options carrying live or fixed route fields.
 * @returns a detached ordinary selection or chain choice, or undefined without a complete choice.
 */
export function modelChoiceOfOptions(options: AgentOptions): ModelChoice | undefined {
  if (options.fallbackChain !== undefined) {
    return { kind: 'fallback-chain', chainId: options.fallbackChain }
  }
  const { provider, model, reasoningEffort } = options
  return provider && model ? toSelection(provider, model, reasoningEffort) : undefined
}

/**
 * Project a model choice onto Agent option fields for inheritance or creation.
 * @param choice - ordinary selection or fallback-chain choice.
 * @returns detached Agent options carrying that choice.
 */
export function agentOptionsOfChoice(choice: Readonly<ModelChoice>): AgentOptions {
  if (isFallbackChainChoice(choice)) return { fallbackChain: choice.chainId }
  return toSelection(choice.provider, choice.model, choice.reasoningEffort)
}

/**
 * Resolve a model choice to a concrete ordinary selection. A chain resolves its
 * first configured entry from the supplied latest catalog.
 * @param choice - ordinary selection or fallback-chain choice.
 * @param getFallbackChain - live chain lookup.
 * @returns a detached ordinary selection, or undefined when a selected chain is missing.
 */
export function resolveModelChoiceSelection(
  choice: Readonly<ModelChoice>,
  getFallbackChain: (id: string) => FallbackChain | undefined,
): ModelSelection | undefined {
  if (!isFallbackChainChoice(choice)) return toChoice(choice) as ModelSelection
  const chain = getFallbackChain(String(choice.chainId))
  const first = chain?.entries[0]
  return first === undefined ? undefined : toSelection(first.provider, first.model, first.reasoningEffort)
}

/** Selection a recorded request used, omitting an effort the adapter defaulted. */
function selectionOfHeader({ config, adapterDefaults }: EpochHeader): ModelSelection {
  return toSelection(config.provider, config.model, adapterDefaults?.reasoningEffort === true ? undefined : config.reasoningEffort)
}

/** Detach one entry position from a recorded switch event. */
function toEntryPosition(entry: Readonly<FallbackChainEntryPosition>): FallbackChainEntryPosition {
  return {
    index: entry.index,
    selection: toSelection(entry.selection.provider, entry.selection.model, entry.selection.reasoningEffort),
  }
}

/** Detach one recorded fallback switch and its failure facts. */
function toSwitchData(data: Readonly<FallbackSwitchEventData>): FallbackSwitchEventData {
  return {
    chainId: data.chainId,
    turn: data.turn,
    step: data.step,
    from: toEntryPosition(data.from),
    to: toEntryPosition(data.to),
    failure: data.failure,
  }
}

const selectionObjectSchema = z.object({
  provider: z.string().min(1),
  model: z.string().min(1),
  reasoningEffort: z.string().min(1).transform(brandString<ReasoningEffortId>).exactOptional(),
})

const chainIdSchema = z.string().min(1).transform(brandString<FallbackChainId>)

const chainChoiceSchema = z.object({
  kind: z.literal('fallback-chain'),
  chainId: chainIdSchema,
})

const choiceSchema = z.union([selectionObjectSchema, chainChoiceSchema])

const entryPositionSchema = z.object({
  index: z.number().int().nonnegative(),
  selection: selectionObjectSchema,
})

const activeEntrySchema = z.object({
  chainId: chainIdSchema,
  index: z.number().int().nonnegative(),
  selection: selectionObjectSchema,
})

const failureSchema: z.ZodType<LlmFailure> = z.object({
  message: z.string(),
  code: z.string().min(1),
  status: z.number().int().exactOptional(),
  providerRetryAfterMs: z.number().positive().exactOptional(),
  requestId: z.string().min(1).transform(brandString<ProviderRequestId>).exactOptional(),
  offloadImages: z.number().int().nonnegative().exactOptional(),
})

const switchDataSchema = z.object({
  chainId: chainIdSchema,
  turn: z.number().int().nonnegative(),
  step: z.number().int().nonnegative(),
  from: entryPositionSchema,
  to: entryPositionSchema,
  failure: failureSchema,
})

/**
 * Session selection fold: recorded selections become the selected choice, each
 * request header records the concrete model the latest request used, and
 * fallback switches expose the active entry and latest switch facts.
 */
export const modelSelectionProjectionDefinition: Required<ProjectionDefinition<'modelSelection', ModelSelectionProjectionState>> = {
  key: 'modelSelection',
  stateVersion: 5,
  stateSchema: z.object({
    lastUsed: selectionObjectSchema.nullable(),
    pending: choiceSchema.nullable(),
    activeEntry: activeEntrySchema.nullable(),
    latestSwitch: switchDataSchema.nullable(),
  }),
  init: () => ({ lastUsed: null, pending: null, activeEntry: null, latestSwitch: null }),
  apply: (state, event) => {
    if (event.type === 'model/selection') {
      const next: ModelChoice = event.data
      if (sameModelChoice(state.pending, next) && state.activeEntry === null) return state
      return { ...state, pending: next, activeEntry: null }
    }
    if (event.type === 'model/chain-selection') {
      const next: FallbackChainChoice = { kind: 'fallback-chain', chainId: event.data.chainId }
      if (sameModelChoice(state.pending, next) && state.activeEntry === null) return state
      return { ...state, pending: next, activeEntry: null }
    }
    if (event.type === 'model/fallback-switch') {
      const latestSwitch = toSwitchData(event.data)
      const activeEntry: FallbackChainActiveEntry = {
        chainId: latestSwitch.chainId,
        index: latestSwitch.to.index,
        selection: latestSwitch.to.selection,
      }
      return { ...state, activeEntry, latestSwitch }
    }
    if (event.type === 'turn/start') {
      return state.activeEntry === null ? state : { ...state, activeEntry: null }
    }
    if (event.type !== 'request/header') return state
    const lastUsed = selectionOfHeader(event.data.header)
    // A chain choice stays selected across ordinary request headers; an ordinary
    // pending selection retires once a matching header records it.
    const pending = state.pending !== null && !isFallbackChainChoice(state.pending)
      && sameModelSelection(state.pending, lastUsed)
      ? null
      : state.pending
    const activeEntry = state.activeEntry !== null && sameRoute(state.activeEntry.selection, lastUsed)
      ? state.activeEntry
      : null
    if (sameModelSelection(state.lastUsed, lastUsed) && pending === state.pending && activeEntry === state.activeEntry) {
      return state
    }
    return { ...state, lastUsed, pending, activeEntry }
  },
  wire: {
    viewSchema: z.object({
      lastUsed: selectionObjectSchema.nullable(),
      next: choiceSchema.nullable(),
      activeEntry: activeEntrySchema.nullable(),
      latestSwitch: switchDataSchema.nullable(),
    }),
    view: state => ({
      lastUsed: state.lastUsed,
      next: state.pending ?? state.lastUsed,
      activeEntry: state.activeEntry,
      latestSwitch: state.latestSwitch,
    }),
  },
}

/**
 * Read and record one Agent's model choices without resolving adapter defaults.
 * @param readState - driver-owned reader for this Session's selection projection.
 * @param session - Session receiving durable model selections.
 * @param options - live route fallback until a selection or request is recorded.
 */
export class AgentModel implements Model {
  constructor(
    private readonly readState: () => ModelSelectionProjectionState,
    private readonly session: Session,
    private readonly options: AgentOptions,
  ) {}

  current(): Readonly<ModelChoice> | undefined {
    const recorded = this.recordedChoice()
    if (recorded !== null) return toChoice(recorded)
    return modelChoiceOfOptions(this.options)
  }

  select(selection: Readonly<ModelChoice>): void {
    const next = toChoice(selection)
    if (sameModelChoice(this.recordedChoice(), next)) return
    if (isFallbackChainChoice(next)) {
      this.session.append('model/chain-selection', { chainId: next.chainId })
    } else {
      this.session.append('model/selection', toSelection(next.provider, next.model, next.reasoningEffort))
    }
  }

  private recordedChoice(): ModelChoice | null {
    const state = this.readState()
    return state.pending ?? state.lastUsed
  }
}

declare module '@deepseek-ai/dsh-llm/types' {
  interface MessageSourceMap {
    'model-selection': { kind: 'model-selection' } & ContextFormed
    /**
     * One logged model-visible notice that a fallback chain switched models.
     * @persistenceAttribution
     */
    'model-fallback': { kind: 'model-fallback' } & ContextFormed
  }
}

function routeLabel(route: ModelSelection, other: ModelSelection): string {
  return route.provider === other.provider ? route.model : `${route.provider}/${route.model}`
}

/**
 * Build the model-visible context notice for one successful fallback switch.
 * Its source identifies the fallback and its text names the previous and new models.
 * @param previous - failed entry selection.
 * @param selected - destination entry selection.
 * @returns one user-role notice message.
 */
export function fallbackSwitchNotice(previous: ModelSelection, selected: ModelSelection): UserMessage {
  const from = routeLabel(previous, selected)
  const to = routeLabel(selected, previous)
  return createUserMessage({
    content: [{
      type: 'text',
      text: `[model fallback: ${from} is unavailable; the session continues with ${to}]`,
    }],
    source: {
      kind: 'model-fallback',
      form: 'notice',
      summary: boundContextSummary(`${from} → ${to}`),
    },
  })
}

function modelSwitchNotice(previous: ModelSelection, selected: ModelSelection) {
  const from = routeLabel(previous, selected)
  const to = routeLabel(selected, previous)
  return createUserMessage({
    content: [{
      type: 'text',
      text: `[model changed: assistant turns above this point were generated by ${from}; the session continues with ${to}]`,
    }],
    source: {
      kind: 'model-selection',
      form: 'notice',
      summary: boundContextSummary(`${from} → ${to}`),
    },
  })
}

/**
 * Add a model-switch notice when the step's fixed route differs from the
 * last request header. The notice follows the step's input and precedes any
 * context snapshot, so it stays adjacent to the history it describes. Effort-only
 * changes and empty no-request decisions add no notice; a failure before header
 * persistence repeats it on the next step.
 * Install in the selected Agent's unpublished setup scope.
 * @param agentCtx - The selected Agent's scoped context.
 * @returns Disposer for the scoped pre-step listener.
 */
export function installModelSelection(agentCtx: Context): () => void {
  return agentCtx.on(
    'agent/pre-step',
    async ({ agent, messages, signal, step, modelSelection }, next): Promise<PreStepDecision> => {
      const decision = await next()
      if (decision.kind === 'reject' || signal.aborted) return decision
      // The loop skips an empty first step and an emptied offered continuation.
      if (decision.messages.length === 0 && (step === 1 || messages.length > 0)) return decision
      const previous = agent.session.requestHeader()?.config
      if (
        previous === undefined
        || (modelSelection.provider === previous.provider && modelSelection.model === previous.model)
      ) return decision
      const admitted = decision.messages
      // Context snapshots (runtime, time, tmux) trail the input; the notice goes before the first one.
      const snapshot = admitted.findIndex(message => 'form' in message.source && message.source.form === 'snapshot')
      const at = snapshot === -1 ? admitted.length : snapshot
      return { ...decision, messages: [...admitted.slice(0, at), modelSwitchNotice(previous, modelSelection), ...admitted.slice(at)] }
    },
    { prepend: true },
  )
}
