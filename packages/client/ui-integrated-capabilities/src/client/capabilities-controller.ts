/**
 * State and Host operations for the integrated capabilities settings page.
 * The controller owns every Host request; components render its snapshots.
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { HostObservable } from '@deepseek-ai/dsh-client-ui-slots/client'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { CapabilitiesLocaleKey } from './locales.ts'

/** Localized failure reasons the page can name without inventing copy. */
export type CapabilityErrorKey = Extract<CapabilitiesLocaleKey, `status.${string}`>

/** Profile patch ids that together provide cross-session memory. */
export const MEMORY_PLUGIN_IDS = [
  'memory', 'memory-session', 'memory-automation', 'ui-memory',
] as const

/** Optional bundle carrying the `workflow` tool and `/workflow` command. */
export const WORKFLOW_BUNDLE = '@deepseek-ai/dsh-workflow'

/** Settings namespace owned by the Agent Teams service. */
export const TEAM_NAMESPACE = 'agent-team'

/** One member seed in a named team definition. */
export interface TeamMemberDraft {
  readonly category: string
  readonly provider?: string
  readonly model?: string
  readonly prompt: string
}

/** One named team definition edited from Web settings. */
export interface TeamDefinitionDraft {
  readonly name: string
  readonly members: readonly TeamMemberDraft[]
  readonly boundaries: Readonly<Record<string, number>>
}

/** Immutable snapshot published to the settings page. */
export interface CapabilitiesState {
  readonly loading: boolean
  readonly busy: boolean
  readonly memoryAvailable: boolean
  readonly memoryEnabled: boolean
  readonly workflowAvailable: boolean
  readonly workflowEnabled: boolean
  readonly teamWritable: boolean
  readonly teamDefaultEnabled: boolean
  readonly teamDefinitions: readonly TeamDefinitionDraft[]
  readonly errorKey: CapabilityErrorKey | undefined
  readonly errorDetail: string | undefined
}

/** Inject face consumed by the settings page. */
export interface CapabilitiesFace {
  /** Reactive sources bound to `use<Name>` hooks by the slot renderer. */
  readonly hooks: { readonly capabilities: HostObservable<CapabilitiesState> }
  /** Enable or disable all four memory rows. */
  readonly setMemoryEnabled: (enabled: boolean) => void
  /** Enable or disable the workflow bundle. */
  readonly setWorkflowEnabled: (enabled: boolean) => void
  /** Set whether new sessions start with Team mode enabled. */
  readonly setTeamDefaultEnabled: (enabled: boolean) => void
  /** Replace the settings-provided named team definitions. */
  readonly saveTeamDefinitions: (definitions: readonly TeamDefinitionDraft[]) => void
}

/**
 * Parse the Team settings document, returning no definitions when it is absent or malformed.
 * @param text - serialized team definitions document from settings.
 * @returns parsed definitions, or an empty list when absent or malformed.
 */
export function parseTeamDefinitions(text: unknown): readonly TeamDefinitionDraft[] {
  if (typeof text !== 'string') return []
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return []
  }
  if (!Array.isArray(raw)) return []
  return raw.flatMap((entry: unknown): TeamDefinitionDraft[] => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return []
    const record = entry as Record<string, unknown>
    if (typeof record.name !== 'string' || record.name.length === 0) return []
    const members: TeamMemberDraft[] = Array.isArray(record.members)
      ? record.members.flatMap((item: unknown): TeamMemberDraft[] => {
        if (typeof item !== 'object' || item === null || Array.isArray(item)) return []
        const member = item as Record<string, unknown>
        if (typeof member.category !== 'string' || typeof member.prompt !== 'string') return []
        return [{
          category: member.category,
          prompt: member.prompt,
          ...typeof member.provider === 'string' ? { provider: member.provider } : {},
          ...typeof member.model === 'string' ? { model: member.model } : {},
        }]
      })
      : []
    const boundaries: Record<string, number> = {}
    if (typeof record.boundaries === 'object' && record.boundaries !== null && !Array.isArray(record.boundaries)) {
      for (const [key, value] of Object.entries(record.boundaries as Record<string, unknown>)) {
        if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) boundaries[key] = value
      }
    }
    return [{ name: record.name, members, boundaries }]
  })
}

/** Own the capability snapshots and serialize all writes to the Host. */
export class CapabilitiesController implements CapabilitiesFace {
  private readonly store: SnapshotStore<CapabilitiesState> = createSnapshotStore<CapabilitiesState>({
    loading: true,
    busy: false,
    memoryAvailable: false,
    memoryEnabled: false,
    workflowAvailable: false,
    workflowEnabled: false,
    teamWritable: false,
    teamDefaultEnabled: false,
    teamDefinitions: [],
    errorKey: undefined,
    errorDetail: undefined,
  })
  private readonly teamForm: ConfigForm<{ defaultEnabled?: boolean; definitions?: string }>
  private unsubscribe?: () => void
  private disposed = false
  private activated = false
  private tail: Promise<void> = Promise.resolve()

  /** @param ctx - browser plugin context supplying Remote and configForms. */
  constructor(private readonly ctx: ClientContext) {
    this.teamForm = ctx.configForms.get<{ defaultEnabled?: boolean; definitions?: string }>(TEAM_NAMESPACE)
  }

  /** Publish one immutable partial snapshot. */
  private publish(patch: Partial<CapabilitiesState>): void {
    this.store.update((draft) => { Object.assign(draft, patch) })
  }

  /**
   * Read the current capability snapshot.
   * @returns the current snapshot.
   */
  getSnapshot(): CapabilitiesState {
    return this.store.getSnapshot()
  }

  /**
   * Subscribe to capability snapshot changes.
   * @param listener - notified whenever the snapshot changes.
   * @returns a disposer that unsubscribes the listener.
   */
  subscribe(listener: () => void): () => void {
    return this.store.subscribe(listener)
  }

  /** Reactive source bound by the renderer as `useCapabilities`. */
  get hooks(): { readonly capabilities: HostObservable<CapabilitiesState> } {
    return { capabilities: this.store }
  }

  /** Release subscriptions and stop reading Host state. */
  dispose(): void {
    this.disposed = true
    this.activated = false
    this.unsubscribe?.()
  }

  /** Start reading Host state when the settings section is rendered. */
  activate(): void {
    if (this.activated || this.disposed) return
    this.activated = true
    this.unsubscribe = this.teamForm.subscribe(() => { void this.refresh() })
    void this.refresh()
  }

  /** Re-read Host state after a connection reset while the section is active. */
  reconnect(): void {
    if (this.activated) void this.refresh()
  }

  /** Re-read the Host's plugin, bundle, and Team settings state. */
  async refresh(): Promise<void> {
    try {
      const [plugins, bundles] = await Promise.all([
        this.ctx.remote.pluginManager.listPlugins(),
        this.ctx.remote.pluginManager.listBundles({}),
      ])
      if (this.disposed) return
      const pluginRows = plugins.ok ? plugins.value : []
      const bundleRows = bundles.ok ? bundles.value : []
      const memoryRows = MEMORY_PLUGIN_IDS
        .map(id => pluginRows.find(row => row.patchId === id))
        .filter((row): row is NonNullable<typeof row> => row !== undefined)
      const memoryAvailable = memoryRows.length === MEMORY_PLUGIN_IDS.length
        && memoryRows.every(row => row.readOnlyReason === undefined)
      const team = this.teamForm.getSnapshot()
      this.publish({
        loading: false,
        memoryAvailable,
        memoryEnabled: memoryAvailable && memoryRows.every(row => row.enabled),
        workflowAvailable: bundleRows.some(bundle => bundle.name === WORKFLOW_BUNDLE),
        workflowEnabled: bundleRows.some(bundle => bundle.name === WORKFLOW_BUNDLE && bundle.enabled),
        teamWritable: team.status === 'ready' && team.writable,
        teamDefaultEnabled: team.value?.defaultEnabled ?? false,
        teamDefinitions: parseTeamDefinitions(team.value?.definitions),
        errorKey: plugins.ok && bundles.ok ? undefined : 'status.failed',
        errorDetail: undefined,
      })
    } catch (error) {
      if (this.disposed) return
      this.publish({ loading: false, errorKey: 'status.failed', errorDetail: error instanceof Error ? error.message : String(error) })
    }
  }

  /** Queue one capability write and re-read the Host after it settles. */
  private run(action: () => Promise<CapabilityErrorKey | undefined>): void {
    this.publish({ busy: true, errorKey: undefined, errorDetail: undefined })
    this.tail = this.tail.then(async () => {
      let errorKey: CapabilityErrorKey | undefined
      let errorDetail: string | undefined
      try {
        errorKey = await action()
      } catch (error) {
        errorKey = 'status.writeFailed'
        errorDetail = error instanceof Error ? error.message : String(error)
      }
      if (!this.disposed) this.publish({ busy: false, errorKey, errorDetail })
      if (!this.disposed) await this.refresh()
      if (!this.disposed && errorKey !== undefined) this.publish({ errorKey, errorDetail })
    })
  }

  /** @param enabled - desired cross-session memory enablement. */
  setMemoryEnabled(enabled: boolean): void {
    this.run(async () => {
      const result = await this.ctx.remote.pluginManager.listPlugins()
      if (!result.ok) return 'status.failed'
      const ids = enabled ? MEMORY_PLUGIN_IDS : [...MEMORY_PLUGIN_IDS].reverse()
      for (const id of ids) {
        const row = result.value.find(item => item.patchId === id)
        if (row === undefined || row.readOnlyReason !== undefined) {
          return 'status.memoryUnavailable'
        }
        if (row.enabled === enabled) continue
        const changed = await this.ctx.remote.pluginManager.setPluginEnabled(row.entryId, enabled)
        if (!changed.ok) return 'status.writeFailed'
      }
      return undefined
    })
  }

  /** @param enabled - desired workflow bundle enablement. */
  setWorkflowEnabled(enabled: boolean): void {
    this.run(async () => {
      const changed = await this.ctx.remote.pluginManager.setBundleEnabled(WORKFLOW_BUNDLE, enabled)
      return changed.ok ? undefined : 'status.writeFailed'
    })
  }

  /** @param enabled - whether new sessions start with Team mode enabled. */
  setTeamDefaultEnabled(enabled: boolean): void {
    this.run(async () => {
      const accepted = await this.teamForm.set('defaultEnabled', enabled)
      return accepted ? undefined : 'status.teamUnavailable'
    })
  }

  /** @param definitions - replacement settings-provided named team definitions. */
  saveTeamDefinitions(definitions: readonly TeamDefinitionDraft[]): void {
    this.run(async () => {
      const accepted = await this.teamForm.set('definitions', JSON.stringify(definitions, null, 2))
      return accepted ? undefined : 'status.writeFailed'
    })
  }
}
