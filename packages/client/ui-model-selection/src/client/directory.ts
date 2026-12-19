/**
 * Per-session model directory: the ONE state both selection entries share.
 * The /model popup and composer seat combine one shared Host catalog with the
 * Session's durable selection projection, then submit through the same
 * selectModel call. A switch made in either entry updates this shared state.
 */
import type { ModelSelectionProjection } from '@deepseek-ai/dsh-agent/types'
import type { TrackProductEvent } from '@deepseek-ai/dsh-client-product-analytics/client'
import type {
  ModelChoice,
} from '@deepseek-ai/dsh-api-remotes/client'
import type { ModelCatalog, ModelCatalogFailure, ModelProviderGroup } from '@deepseek-ai/dsh-api-settings-controller/types'
import type { SubagentAddress } from '@deepseek-ai/dsh-subagent/client'
import type { SessionId } from '@deepseek-ai/dsh-api-remotes/client'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type { ObservableSnapshot, SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ModelCatalogDirectory } from './catalog.ts'

/** One configured fallback chain listed beside provider models. */
export type ModelChain = ModelCatalog['chains'][number]

/** A fallback-chain model choice. */
export type FallbackChainChoice = Extract<ModelChoice, { kind: 'fallback-chain' }>

/** Entry currently active by fallback in the Session's turn. */
export type FallbackChainActiveEntry = NonNullable<ModelSelectionProjection['activeEntry']>

/**
 * Whether a model choice selects a fallback chain.
 * @param choice - ordinary selection or fallback-chain choice.
 * @returns whether the choice names a chain.
 */
export function isFallbackChainChoice(choice: ModelChoice): choice is FallbackChainChoice {
  return 'kind' in choice
}

/** Directory snapshot both entries render from. */
export interface ModelDirectoryState {
  /** Saved choice, retained even when its provider, model, or chain leaves the catalog. */
  current: ModelChoice | null
  /** Saved effort caption retained when the selected ordinary model is unavailable. */
  retainedEffort?: string
  /** Whether the current choice is present in the available catalog; null while unresolved. */
  routable: boolean | null
  /** Successfully loaded provider groups (last good load). */
  groups: readonly ModelProviderGroup[]
  /** Configured fallback chains from the last good load. */
  chains: readonly ModelChain[]
  /** Entry that took over the selected chain by fallback this turn, when present. */
  activeEntry: FallbackChainActiveEntry | null
  /** Provider-local failures from the last load; usable groups stay usable. */
  failures: readonly ModelCatalogFailure[]
  /** Lifecycle of the in-flight operation. */
  status: 'idle' | 'loading' | 'ready' | 'selecting' | 'error'
  /** Choice submitted by the latest `select` until it settles; null otherwise. */
  pending: ModelChoice | null
  /** Whole-request or selection failure text; null when none. */
  error: string | null
}

/**
 * Whether a Session offers model selection: ordinary Sessions and continuable subagents do.
 * @param address - direct-parent address for a child, absent for an ordinary Session.
 * @returns whether the /model popup and composer seat may load and submit choices.
 */
export function modelSelectable(address: SubagentAddress | undefined): boolean {
  return address === undefined || address.mode === 'continuable'
}

/** Stable tracking label for an ordinary route or fallback chain. */
function choiceLabel(choice: ModelChoice): string {
  return isFallbackChainChoice(choice)
    ? String(choice.chainId)
    : `${choice.provider}/${choice.model}`
}

/** One session's shared directory controller; disposed with the session scope. */
export class ModelDirectory {
  /** The shared snapshot both entries render from (uSES-safe store). */
  readonly store: SnapshotStore<ModelDirectoryState> = createSnapshotStore<ModelDirectoryState>({
    current: null, routable: null, groups: [], chains: [], activeEntry: null, failures: [], status: 'idle', pending: null,
    error: null,
  })

  /** Latest selection operation wins; an older response never overwrites a newer one. */
  private generation = 0
  private disposed = false
  private readonly unsubscribeCatalog: () => void
  private readonly unsubscribeSelection: () => void

  /**
   * @param selectModel - submit a choice through this Session's owning Remote service.
   * @param sessionId - the owning session.
   * @param address - direct-parent address for a child, absent for an ordinary Session.
   * @param catalog - Host-generation catalog shared by every Session.
   * @param projected - durable model selection projected from Session history.
   * @param isBlank - whether this Session has no first message yet.
   * @param track - desktop-only callback after a successful user selection.
   */
  constructor(
    private readonly selectModel: (
      selection: ModelChoice,
    ) => Promise<RemoteResult<{ readonly selected: ModelChoice }>>,
    private readonly sessionId: SessionId,
    private readonly address: () => SubagentAddress | undefined,
    private readonly catalog: ModelCatalogDirectory,
    private readonly projected: ObservableSnapshot<unknown>,
    private readonly isBlank: () => boolean,
    private readonly track?: TrackProductEvent,
  ) {
    this.unsubscribeCatalog = catalog.store.subscribe(() => { this.syncInputs() })
    this.unsubscribeSelection = projected.subscribe(() => { this.syncInputs() })
    this.syncInputs()
  }

  /**
   * Ensure the Host generation's shared available catalog is loaded.
   * @returns the fresh directory value.
   */
  async load(): Promise<ModelDirectoryState> {
    this.assertAvailable()
    await this.catalog.load()
    this.syncInputs()
    return this.store.getSnapshot()
  }

  /**
   * Select a complete ordinary provider/model/reasoning choice or fallback
   * chain. Projection updates carry the saved choice; failures surface on the
   * store and return with the operation so each entry can present its own failure.
   * @param selection - ordinary selection or fallback-chain choice.
   * @returns the selection outcome, including the original Remote failure.
   */
  async select(selection: ModelChoice): Promise<RemoteResult<void>> {
    this.assertAvailable()
    const previous = this.store.getSnapshot().current
    const previousOrdinary = previous !== null && !isFallbackChainChoice(previous) ? previous : null
    const nextOrdinary = isFallbackChainChoice(selection) ? null : selection
    const previousEffort = previousOrdinary === null
      ? undefined
      : previousOrdinary.reasoningEffort ?? this.catalog.reasoningFor(previousOrdinary)?.defaultEffort
    const nextEffort = nextOrdinary === null
      ? undefined
      : nextOrdinary.reasoningEffort ?? this.catalog.reasoningFor(nextOrdinary)?.defaultEffort
    const generation = ++this.generation
    this.store.update((s) => { s.status = 'selecting'; s.pending = selection; s.error = null })
    const result = await this.selectModel(selection)
    if (this.disposed || generation !== this.generation) {
      return result.ok ? { ok: true, value: undefined } : result
    }
    if (!result.ok) {
      this.store.update((s) => {
        s.status = 'error'
        s.pending = null
        s.error = `${result.error.code}: ${result.error.message}`
      })
      return result
    }
    if (previous !== null) {
      const from = choiceLabel(previous)
      const to = choiceLabel(selection)
      if (from !== to) this.track?.('model_switch', { ...this.isBlank() ? {} : { session_id: this.sessionId }, switch_from: from, switch_to: to })
      if (previousOrdinary !== null && nextOrdinary !== null
        && previousOrdinary.provider === nextOrdinary.provider && previousOrdinary.model === nextOrdinary.model
        && previousEffort !== nextEffort) this.track?.('thinking_level_switch', {
        ...this.isBlank() ? {} : { session_id: this.sessionId }, model_name: to, switch_from: previousEffort ?? 'default', switch_to: nextEffort ?? 'default',
      })
    }
    this.store.update((s) => { s.status = 'ready'; s.pending = null; s.error = null })
    this.syncInputs()
    return { ok: true, value: undefined }
  }

  /**
   * Invalidate an in-flight selection response from the previous Host generation.
   */
  resetConnected(): void {
    if (this.disposed) return
    ++this.generation
    this.store.update((state) => {
      if (state.status === 'selecting') state.status = 'idle'
      state.pending = null
      state.error = null
    })
    this.syncInputs()
  }

  /** Scope teardown: late settlements lose write access to the store. */
  dispose(): void {
    this.disposed = true
    this.unsubscribeSelection()
    this.unsubscribeCatalog()
  }

  private assertAvailable(): void {
    if (!modelSelectable(this.address())) {
      throw new Error('model selection is unavailable for addressed subagent sessions')
    }
  }

  private syncInputs(): void {
    if (this.disposed) return
    const catalog = this.catalog.store.getSnapshot()
    const projected = modelSelectionProjection(this.projected.getSnapshot())
    const defaultSelection = this.address() === undefined
      ? catalog.value?.default
      : undefined
    const intended = projected?.next ?? defaultSelection
    const intendedOrdinary = intended !== undefined && !isFallbackChainChoice(intended) ? intended : undefined
    const reasoning = intendedOrdinary === undefined ? undefined : this.catalog.reasoningFor(intendedOrdinary)
    const effort = intendedOrdinary === undefined ? undefined : intendedOrdinary.reasoningEffort ?? reasoning?.defaultEffort
    const retainedEffort = effort === undefined ? undefined
      : reasoning?.efforts.find(level => level.id === effort)?.name ?? effort
    if (catalog.status !== 'ready' || catalog.value === null || projected === undefined) {
      this.store.set({
        current: catalog.value === null ? null : this.store.getSnapshot().current,
        ...retainedEffort === undefined ? {} : { retainedEffort },
        routable: null,
        groups: catalog.value?.groups ?? [],
        chains: catalog.value?.chains ?? [],
        activeEntry: projected?.activeEntry ?? null,
        failures: catalog.value?.failures ?? [],
        status: catalog.status === 'error' ? 'error' : 'loading',
        pending: this.store.getSnapshot().pending,
        error: catalog.error,
      })
      return
    }
    const selection = projected.next ?? defaultSelection
    const routable = selection !== undefined && (isFallbackChainChoice(selection)
      ? catalog.value.chains.some(chain => String(chain.id) === String(selection.chainId))
      : catalog.value.groups.some(group => group.id === selection.provider
        && group.models.some(model => model.id === selection.model)))
    this.store.set({
      current: selection ?? null,
      ...retainedEffort === undefined ? {} : { retainedEffort },
      routable,
      groups: catalog.value.groups,
      chains: catalog.value.chains,
      activeEntry: projected.activeEntry,
      failures: catalog.value.failures,
      status: this.store.getSnapshot().status === 'selecting'
        ? 'selecting'
        : 'ready',
      pending: this.store.getSnapshot().pending,
      error: null,
    })
  }
}

function modelSelectionProjection(value: unknown): ModelSelectionProjection | undefined {
  return value === undefined ? undefined : value as ModelSelectionProjection
}
