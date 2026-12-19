/** Test-only SDK driver: select a fallback chain for each freshly created root agent. */

export const name = 'fallback-chain-driver'

/**
 * Select the configured chain after the root Agent is created.
 * @param {import('@deepseek-ai/cordis').Context} ctx - composition context.
 */
export function apply(ctx) {
  ctx.on('agent/created', ({ agent }) => {
    agent.model.select({ kind: 'fallback-chain', chainId: 'fast' })
  })
}
