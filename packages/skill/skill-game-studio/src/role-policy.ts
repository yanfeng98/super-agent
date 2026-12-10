/** Apply one Game Studio role's tool grant to the Agent that preset starts. */
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'

/** Cordis plugin name. */
export const name = 'game-studio-role-policy'

/** Services the policy needs before it can restrict the Agent's tools. */
export const inject = ['tools']

/** Tools one role withholds, as recorded by the generated role map. */
export interface Config {
  /** Registered tool names the role may not call. */
  deny?: string[]
}

/** Validated configuration. */
export const Config: z<Config> = z.object({
  deny: z.array(z.string().min(1).max(64)).max(32).default([]),
})

/**
 * Deny the tools the role's upstream grant withholds inside the Agent's own scope.
 *
 * The preset mounts this plugin inside the Agent it starts, so the restriction applies to that
 * Agent's inherited tools and disappears with it; a role that withholds nothing registers nothing.
 * @param ctx - Context of the Agent the preset starts.
 * @param config - Tool names to deny.
 * @throws When called outside an Agent scope, which would mask every Agent.
 */
export function apply(ctx: Context, config: Config): void {
  const deny = config.deny ?? []
  if (deny.length === 0) return
  ctx.effect(() => ctx.tools.restrict({ deny }), 'game-studio role policy')
}
