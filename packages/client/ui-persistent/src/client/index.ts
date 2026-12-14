/** Persistent-mode composer chip over the `persistent` projection. */
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
// Type-only: pulls the ui-conversation SlotMap merge (the input.persistent seat).
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
// Type-only: pulls the `persistent` SessionProjectionMap merge for useProjection.
import type {} from '@deepseek-ai/dsh-persistent-mode/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-api-session-controller/remote'
import { PersistentChip } from './PersistentChip.tsx'
import { en, ja, es, fr, de, ru, pt, zh, type PersistentKey } from './locales.ts'

export type { PersistentKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** The composer persistent chip's copy. */
    persistent: PersistentKey
  }
}

/** Dictionary namespace owned by this plugin. */
const NS = 'persistent'

/** Injected business face of the composer persistent seat. */
export interface PersistentChipInjected {
  /**
   * Leave persistent mode by executing /persistent off.
   * @returns null on admitted execution; a user-visible failure line otherwise.
   */
  exitPersistentMode: () => Promise<string | null>
}

/** Services for the persistent chip: the slot seat, the command channel, and copy. */
export const inject = ['slots', 'remote', 'remote.commands', 'locale']

/**
 * Register the persistent-mode composer control.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'ui-persistent: dictionaries')

  ctx.slots.inject('conversation.input.persistent', () => ctx.slots.register({
    name: 'conversation.input.persistent',
    locale: NS,
    inject: (sessionId: SessionId): PersistentChipInjected => ({
      // Failure strings stay English (error-surface policy: not localized).
      exitPersistentMode: async () => {
        const result = await ctx.remote.commands.execute(sessionId, '/persistent off', [])
        if (!result.ok) return `${result.error.message} (${result.error.code})`
        if (result.value === undefined) return 'unknown command: /persistent off'
        return null
      },
    }),
  }, PersistentChip))
}
