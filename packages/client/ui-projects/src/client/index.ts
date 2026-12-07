/**
 * Projects plugin, browser half: the **Projects** entry of the sidebar and the page it opens
 * in the main column.
 *
 * The page lists the scene projects the packaged scene library has established, read through
 * the `sceneLibrary` Remote and shown from the packaged snapshot's preview images. The plugin
 * injects that generated Remote namespace, so a composition that provides none registers no
 * entry and no page, and it also respects the current Peer's access to the listing.
 *
 * @module @deepseek-ai/dsh-client-ui-projects/client
 */

import type {} from '@deepseek-ai/dsh-api-remote-access/client'
// Type-only: the ctx.remote Context merge and the generated `sceneLibrary` namespace it carries.
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
// Type-only: the root `main` keyed slot the page registers into and the
// `sidebar.panellist` list the entry registers into.
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-skill-threejs/types'
import { ProjectsPage } from './ProjectsPage.tsx'
import { ProjectsIcon } from './ProjectsIcon.tsx'
import { createProjectsSource, type ProjectsInjected } from './projects-source.ts'
import { de, en, es, fr, ja, NS, pt, ru, zh, type ProjectsKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Projects page and sidebar entry copy. */
    'projects': ProjectsKey
  }
}

/** The id shared by the sidebar entry and the main page it opens. */
const PANEL_ID = 'projects' as MainPanelId

/** Services required by the sidebar entry, the page, and the read it starts. */
export const inject = ['slots', 'locale', 'remote', 'remote.sceneLibrary', 'remoteAccess']

/**
 * Contribute the Projects entry and the page it opens while the composition provides the scene
 * library Remote and the current Peer may read its listing.
 * @param ctx - the browser plugin context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'ui-projects: dictionaries')
  const t = ctx.locale.bind(NS)
  // The listing is installation-wide packaged data, so opening the page is the only read, and
  // retry is the page's own recovery; nothing here follows Session or workspace state.
  const source = createProjectsSource(() => ctx.remote.sceneLibrary.list())
  ctx.remoteAccess.whenAccess('sceneLibrary/list', function* () {
    yield ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main',
      key: PANEL_ID,
      locale: NS,
      inject: (): ProjectsInjected => source.injected,
    }, ProjectsPage))
    // An ordinary global panel entry: visible by default beside the other shipped panels, and
    // unpinnable through the sidebar's standard panel list.
    yield ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
      name: 'sidebar.panellist',
      id: PANEL_ID,
      order: 20,
      locale: NS,
      label: () => t('panel'),
    }, ProjectsIcon))
  })
}
