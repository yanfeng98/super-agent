/** Test-only Loader plugin that logs ultrawork mode at the first step edge. */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-ultrawork-mode'

export const name = 'seed-ultrawork'
export const inject = ['ultraworkMode']

export function apply(ctx: Context): void {
  ctx.on('agent/pre-step', ({ agent }, next) => {
    if (!ctx.ultraworkMode.get(agent).active) {
      agent.session.append('ultrawork/mode', { active: true })
    }
    return next()
  })
}
