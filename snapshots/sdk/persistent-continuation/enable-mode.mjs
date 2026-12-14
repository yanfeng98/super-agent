/** Start the scenario Agent inside persistent mode without a user command. */

/**
 * @param ctx - Scenario context providing the Agent lifecycle and the mode service.
 */
export function apply(ctx) {
  ctx.on('agent/created', ({ agent }) => {
    const mode = ctx.get('persistentMode')
    if (mode !== undefined) mode.set(agent, true)
  })
}
