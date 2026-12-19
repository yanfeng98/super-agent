/** Host-owned opt-in setting for model-selectable subagent delegation. */
import type { Volatile } from '@deepseek-ai/cordis'

import { Context, Service } from '@deepseek-ai/cordis'
import { SubagentError } from '@deepseek-ai/dsh-subagent'
import z from '@deepseek-ai/schemastery'
// Retains the released Session event declaration in emitted declarations.
import './model-selection-state.ts'
import {
  AllowedModelRouteSchema,
  assertAllowedModelRoutes,
  type AllowedModelRoute,
} from './model-selection.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** User preference read for explicit child route selection and route discovery. */
    subagentModelSelection: SubagentModelSelectionConfig
  }
}

/** Selected fallback chain stored as the subagent default model. */
export interface FallbackChainDefaultModel {
  /** Discriminant separating a chain default from an ordinary route. */
  readonly kind: 'fallback-chain'
  /** Stable identifier of the selected fallback chain. */
  readonly chainId: string
}

/** Subagent default model choice: an ordinary route or a configured fallback chain. */
export type SubagentDefaultModel = AllowedModelRoute | FallbackChainDefaultModel

const FallbackChainDefaultModelSchema: z<FallbackChainDefaultModel> = z.object({
  kind: z.const('fallback-chain').required(),
  chainId: z.string().min(1).required(),
})

/** Optional deployment base for the preference; the shipped composition defaults it off. */
export interface Config {
  /** Whether Agents may select a child route from `allowedModels`; inherited when the user document does not override it. */
  enabled: Volatile<boolean>
  /** Initial route list inherited when the user document does not override it. */
  allowedModels: Volatile<AllowedModelRoute[]>
  /** Choice that replaces parent inheritance for children started without route fields; omission inherits the parent route. */
  defaultModel: Volatile<SubagentDefaultModel | undefined>
}

/** Host settings owner whose current value authorizes explicit child routes and names the default child route in every Session. */
export class SubagentModelSelectionConfig extends Service {
  static Config = z.object({
    enabled: z.boolean().default(false).volatile(),
    allowedModels: z.array(AllowedModelRouteSchema).default([]).volatile(),
    // Prevent Schemastery from materializing an omitted choice as `{}`.
    defaultModel: (z.union([AllowedModelRouteSchema, FallbackChainDefaultModelSchema]) as z<SubagentDefaultModel | undefined>)
      .default(undefined).volatile(),
  })

  constructor(ctx: Context, private config: Config) {
    super(ctx, 'subagentModelSelection')
  }

  /**
   * Read the routes the setting currently authorizes. Each call samples the
   * live setting, so an edit applies to the next delegation in every Session.
   * @returns a detached route list, or undefined when the setting is disabled.
   * @throws {SubagentError} `INVALID_MODEL_SELECTION_SETTINGS` when the enabled setting has no route,
   *   or its routes are malformed or repeated. Disabled settings do not read or validate routes.
   */
  allowedRoutes(): AllowedModelRoute[] | undefined {
    if (!this.config.enabled.get()) return undefined
    const allowedModels = this.config.allowedModels.get()
    assertAllowedModelRoutes(allowedModels)
    if (allowedModels.length === 0) {
      throw new SubagentError('enabled subagent model selection requires at least one allowed model', 'INVALID_MODEL_SELECTION_SETTINGS')
    }
    return allowedModels.map(route => ({ ...route }))
  }

  /**
   * Read the model choice a child uses when its delegation names none. Each call
   * samples the live setting, independently of `enabled` and `allowedModels`.
   * @returns a detached ordinary route or fallback-chain choice, or undefined when the setting names none.
   */
  defaultChoice(): SubagentDefaultModel | undefined {
    const choice = this.config.defaultModel.get()
    if (choice === undefined) return undefined
    return 'kind' in choice
      ? { kind: 'fallback-chain', chainId: choice.chainId }
      : { provider: choice.provider, model: choice.model }
  }
}

export const name = 'subagent-model-selection-settings'
export default SubagentModelSelectionConfig
