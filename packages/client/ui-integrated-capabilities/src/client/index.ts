/**
 * Integrated capabilities settings page, browser half: cross-session memory,
 * parallel workflow, and Team mode with named team definitions.
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import { CapabilitiesSection } from './CapabilitiesSection.tsx'
import type { CapabilitiesSectionProps } from './CapabilitiesSection.tsx'
import { CapabilitiesController } from './capabilities-controller.ts'
import type { CapabilityErrorKey, CapabilitiesFace, CapabilitiesState } from './capabilities-controller.ts'
import type { CapabilitiesLocaleKey } from './locales.ts'
import { de, en, es, fr, ja, pt, ru, zh } from './locales.ts'

/** Dictionary namespace owned by this plugin. */
export const NS = 'settings.integratedCapabilities'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Integrated capabilities settings page copy. */
    'settings.integratedCapabilities': CapabilitiesLocaleKey
  }
}

export type { CapabilitiesSectionProps }
export type { CapabilityErrorKey, CapabilitiesFace, CapabilitiesState }
export type { CapabilitiesLocaleKey }

/** Required services for the settings section and its Host operations. */
export const inject = ['slots', 'locale', 'remote', 'remote.pluginManager', 'configForms']

/**
 * Mount the integrated capabilities page in Settings.
 * @param ctx - browser plugin context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'ui-integrated-capabilities: dictionaries')
  const t = ctx.locale.bind(NS)
  const controller = new CapabilitiesController(ctx)
  ctx.effect(() => () => { controller.dispose() }, 'ui-integrated-capabilities: controller')
  ctx.effect(() => ctx.on('connection/reset', () => { controller.reconnect() }), 'ui-integrated-capabilities: connection')
  ctx.effect(() => ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'integrated-capabilities',
    order: 45,
    label: () => t('section.label'),
    locale: NS,
    inject: () => {
      controller.activate()
      return {
        hooks: controller.hooks,
        setMemoryEnabled: (enabled: boolean) => { controller.setMemoryEnabled(enabled) },
        setWorkflowEnabled: (enabled: boolean) => { controller.setWorkflowEnabled(enabled) },
        setTeamDefaultEnabled: (enabled: boolean) => { controller.setTeamDefaultEnabled(enabled) },
        saveTeamDefinitions: (definitions: Parameters<CapabilitiesFace['saveTeamDefinitions']>[0]) => {
          controller.saveTeamDefinitions(definitions)
        },
      }
    },
  }, CapabilitiesSection)), 'ui-integrated-capabilities: page')
}
