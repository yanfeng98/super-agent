/**
 * Default model selection for an Agent without a session-specific selection.
 *
 * @module @deepseek-ai/dsh-agent-default-model
 */
import type {} from '@deepseek-ai/dsh-settings'

import type { Volatile } from '@deepseek-ai/cordis'

import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { ModelChoice, ModelSelection } from '@deepseek-ai/dsh-agent'
import { isFallbackChainChoice } from '@deepseek-ai/dsh-llm'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { FallbackChainId, ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-config-editor'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Default model selection for Agents created without an explicit model. */
    agentDefaultModel: AgentDefaultModelConfig
  }
}

/** Default model selection supplied by plugin configuration. */
export interface Config {
  /** Registered provider route for an ordinary default selection. */
  provider: Volatile<string | undefined>
  /** Provider-owned model id for an ordinary default selection. */
  model: Volatile<string | undefined>
  /** Adapter-owned reasoning effort; omission follows the provider default. */
  reasoningEffort: Volatile<string | undefined>
  /** Selected fallback chain identifier; when set it takes precedence over provider and model. */
  fallbackChain: Volatile<string | undefined>
}

/** Compute a detached ordinary selection from stored settings. */
function selection(settings: { provider?: string; model?: string; reasoningEffort?: string }): ModelSelection {
  return {
    provider: settings.provider ?? '',
    model: settings.model ?? '',
    ...settings.reasoningEffort === undefined
      ? {}
      : { reasoningEffort: brandString<ReasoningEffortId>(settings.reasoningEffort) },
  }
}

/**
 * Resolve stored settings into one complete default choice, refusing ambiguous blanks.
 * @param config - live or candidate configuration.
 * @returns a detached ordinary selection or fallback-chain choice.
 * @throws when a chain identifier is blank or neither a chain nor a provider/model pair is configured.
 */
function defaultChoice(config: Pick<Config, 'provider' | 'model' | 'reasoningEffort' | 'fallbackChain'>): ModelChoice {
  const chain = config.fallbackChain.get()
  if (chain !== undefined) {
    const id = chain.trim()
    if (id.length === 0) {
      throw new Error('agent-default-model: fallbackChain must not be blank')
    }
    return { kind: 'fallback-chain', chainId: brandString<FallbackChainId>(id) }
  }
  const provider = config.provider.get()
  const model = config.model.get()
  if (provider === undefined || provider.trim().length === 0 || model === undefined || model.trim().length === 0) {
    throw new Error('agent-default-model requires provider and model, or fallbackChain')
  }
  const reasoningEffort = config.reasoningEffort.get()
  return selection({
    provider,
    model,
    ...reasoningEffort === undefined ? {} : { reasoningEffort },
  })
}

/**
 * Owns the default model selection independently of any Host or transport.
 * Each operation reads the owning Config references.
 */
export class AgentDefaultModelConfig extends Service {
  private saves: Promise<void> = Promise.resolve()

  static Config = z.object({
    provider: z.string().volatile(),
    model: z.string().volatile(),
    reasoningEffort: z.string().volatile(),
    fallbackChain: z.string().volatile(),
  })

  constructor(private readonly ownerContext: Context, private config: Config) {
    super(ownerContext, 'agentDefaultModel')
    defaultChoice(config)

    ownerContext.inject(['settings'], (child) => { child.effect(() => child.settings.configure({ auto: false }, ownerContext.fiber)) })
    ownerContext.on('internal/config', (fiber, next) => {
      const raw: unknown = next()
      if (fiber !== ownerContext.fiber) return raw
      const candidate = AgentDefaultModelConfig.Config(raw as Parameters<typeof AgentDefaultModelConfig.Config>[0])
      defaultChoice(candidate)
      return raw
    })
  }

  /**
   * Read the current default model choice.
   * @returns a detached ordinary provider/model selection or fallback-chain choice.
   */
  currentSelection(): ModelChoice {
    return defaultChoice(this.config)
  }

  /**
   * Save the complete default model choice. A deployment without a configuration
   * editor keeps its composition entry. Saves commit in submission order; a failed
   * save rejects its caller without blocking later saves.
   * @param next - resolved ordinary selection or fallback-chain choice accepted by an entry point.
   * @returns fulfillment after the optional profile write settles.
   */
  async saveSelection(next: ModelChoice): Promise<void> {
    const entry = this.ownerContext.fiber.entry
    if (entry === undefined) return
    const editor = this.ctx.get('configEditor')
    if (editor === undefined) return
    const config = isFallbackChainChoice(next)
      ? { fallbackChain: String(next.chainId) }
      : {
        provider: next.provider, model: next.model,
        ...next.reasoningEffort === undefined ? {} : { reasoningEffort: String(next.reasoningEffort) },
      }
    const saved = this.saves.then(() => editor.edit(entry, () => config))
    this.saves = saved.catch(() => {})
    await saved
  }
}

export default AgentDefaultModelConfig
