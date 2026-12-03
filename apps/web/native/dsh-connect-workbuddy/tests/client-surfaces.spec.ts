// @vitest-environment jsdom
/**
 * The browser half through THIS fork's client runtime.
 *
 * The vendored suite proves each component against local doubles. This file
 * proves the handoff's client-surfaces acceptance against the packages the
 * shipped Web shell runs: `apply()` executes on the real `SlotRegistry` of
 * `@deepseek-ai/dsh-client-ui-renderer` and the real `LocaleRuntime` of
 * `@deepseek-ai/dsh-client-locale`, so the assertions are about the
 * registrations the shell would actually dispatch rather than about this
 * plugin's own mocks.
 *
 * What it pins, one surface per case:
 *
 *   settings.section / settings.section.icon   the Settings page entry, its
 *                                              locale copy and its glyph
 *   conversation.input.right                   the composer credit reading
 *   conversation.composer.dock                 the credit readout's docked
 *                                              position and the CodeBuddy pill
 *   conversation.input.model.label             one seat on the current `single`
 *                                              declaration, at the shadowing
 *                                              priority
 *   shell.quota-notice                         the declaration that keeps the
 *                                              host's own quota Toast
 *   sidebar.panellist + main                   the optional nav row and the
 *                                              always-on page behind it
 *
 * No case reaches WorkBuddy: every request is intercepted before the network,
 * and no account fixture is needed because the settings page renders its
 * signed-out account view.
 *
 * The slot declarations below mirror the owners' current declarations
 * (`settings.section` in `ui-settings`, the composer slots in
 * `ui-conversation`, the label in `ui-model-selection`, the sidebar row in
 * `ui-sidebar`). They are reproduced rather than booted because those owners
 * pull in the whole shell (sessions, remote, layout); the registration path
 * under test is identical either way.
 */
import { Context } from '@deepseek-ai/cordis'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/src/client/index.ts'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/src/client/index.ts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply } from '../src/client/index.tsx'
import { WORKBUDDY_PLUGIN_ICON } from '../src/client/icon.ts'
import { en, zh } from '../src/client/locales.ts'
import { setSidebarPanelWanted } from '../src/client/panel-switch.ts'
import {
  WORKBUDDY_SETTINGS_SECTION_ID,
  WORKBUDDY_SETTINGS_SECTION_ORDER,
} from '../src/status-paths.ts'
import { mount, stubFetch, type Mounted } from './pool-render-helpers.tsx'

/** The entry view the renderer exposes; only the fields these cases read. */
interface RegisteredEntry {
  component: unknown
  options: {
    id?: string
    key?: string
    order?: number
    priority?: number
    label?: string | (() => string)
  }
  locale?: string
  inject?: (...args: never[]) => Record<string, unknown>
  select?: (owner: unknown) => unknown
}

/** The real registry, narrowed to the read surface these cases inspect. */
interface SlotsLike {
  register(options: Record<string, unknown>, component: unknown): () => void
  entries(key: string): readonly RegisteredEntry[]
  entriesOfSlot(key: string): readonly RegisteredEntry[]
  spec(key: string): { kind: string } | undefined
}

/** The main-panel key the composer readout's button opens. */
const PANEL_ID = 'dsh-connect-workbuddy'

/** The signed-in usage document the settings page reads on first paint. */
function usageDocument(): Record<string, unknown> {
  return {
    status: 'signed-in',
    accountId: 'acc-1',
    accountName: '账号A',
    region: 'cn',
    domain: 'www.workbuddy.cn',
    tokenExpiresAtMs: Date.now() + 86_400_000,
    selectionExplicit: true,
    accounts: [{ accountId: 'acc-1', accountName: '账号A' }],
    models: [{ id: 'kimi-k3', name: 'Kimi-K3', creditMultiplier: 0.69 }],
    enabledModelIds: ['kimi-k3'],
    imageModelIds: [],
    contextBudgets: {},
    credits: { total: 1620.37, expiringSoon: 0, packages: [] },
  }
}

/** The live contexts this file created, disposed after each case. */
const contexts: Context[] = []
/** Rendered trees to unmount after each case. */
const mounted: Mounted[] = []

afterEach(async () => {
  for (const tree of mounted.splice(0)) {
    try { await tree.unmount() } catch { /* React may already have torn the tree down */ }
  }
  for (const ctx of contexts.splice(0)) {
    try { await ctx.fiber.dispose() } catch { /* the case may have disposed it */ }
  }
  setSidebarPanelWanted(false)
  vi.unstubAllGlobals()
})

/**
 * Declare the slots the shipped owners declare, then run the plugin's apply.
 *
 * Declarations are committed BEFORE `apply()` so every `slots.inject` resolves
 * synchronously — the same order the shell's own boot produces, where those
 * owners load before a pluggable row applies.
 *
 * @returns the live registry, the locale service and the bound copy getter.
 */
async function bench(): Promise<{
  ctx: Context
  slots: SlotsLike
  locale: LocaleRuntime
  entries: (key: string) => readonly RegisteredEntry[]
}> {
  stubFetch(() => ({ body: usageDocument() }))
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  const slots = ctx.slots as unknown as SlotsLike
  slots.register({
    name: 'root',
    children: {
      'settings.section': { kind: 'list', scope: 'root' },
      'settings.section.icon': { kind: 'list', scope: 'root', inline: true },
      'conversation.input.right': { kind: 'list', scope: 'session' },
      'conversation.composer.dock': { kind: 'list', scope: 'session' },
      'conversation.input.model.label': { kind: 'single', scope: 'session', inline: true },
      'sidebar.panellist': { kind: 'list', scope: 'root' },
      'shell.quota-notice': { kind: 'chain', scope: 'root' },
      'main': { kind: 'keyed', scope: 'root' },
    },
    inject: () => ({}),
  }, () => null)
  const locale = new LocaleRuntime(ctx)
  ctx.provide('locale', locale as never)
  locale.setLocale('zh')
  contexts.push(ctx)
  apply(ctx as unknown as Parameters<typeof apply>[0])
  return { ctx, slots, locale, entries: key => slots.entries(key) }
}

/** Resolve a registration's label the way the shell does (thunks follow locale). */
function labelOf(entry: RegisteredEntry): string | undefined {
  const label = entry.options.label
  return typeof label === 'function' ? label() : label
}

/** Render one registered component with the injection the shell would pass. */
async function renderEntry(entry: RegisteredEntry, extra: Record<string, unknown> = {}): Promise<Mounted> {
  const injected = entry.inject === undefined ? {} : entry.inject()
  const tree = await mount(entry.component, { ...injected, ...extra })
  mounted.push(tree)
  await tree.settle()
  return tree
}

describe('client surfaces register on the runtime slots the shell declares', () => {
  it('registers the Settings page under the plugin id, order and namespace', async () => {
    const { entries } = await bench()
    const sections = entries('settings.section')
    expect(sections).toHaveLength(1)
    const section = sections[0]!
    expect(section.options.id).toBe(WORKBUDDY_SETTINGS_SECTION_ID)
    expect(section.options.order).toBe(WORKBUDDY_SETTINGS_SECTION_ORDER)
    expect(section.locale).toBe('settings.workbuddy')
    // The nav label is a thunk reading the namespace, so it follows a locale
    // switch without re-registering: the shell's nav rows depend on that.
    expect(labelOf(section)).toBe(zh['nav.panel'])
  })

  it('renders the account, model, capability and diagnostic views with the registered copy', async () => {
    const { entries, locale } = await bench()
    const section = entries('settings.section')[0]!

    /** The four data views' tab labels in the language the runtime is on now. */
    const tabLabels = async (): Promise<string[]> => {
      const tree = await renderEntry(section, { surface: 'settings' })
      const labels = Array.from(tree.container.querySelectorAll('.dsm-workbuddy-panel-tab'))
        .map(node => node.textContent)
      // The section surface adds no chrome of its own: the Settings shell owns it.
      expect(tree.container.querySelector('.dsm-workbuddy-page-back')).toBeNull()
      expect(tree.container.querySelector('li')).toBeNull()
      await tree.unmount()
      return labels
    }

    expect((await tabLabels()).slice(0, 4)).toEqual([
      zh['row.panelAccounts'],
      zh['row.panelModels'],
      zh['row.panelCapabilities'],
      zh['row.panelDiag'],
    ])

    // The same labels are the real runtime's active language, so a hardcoded
    // string could not satisfy both this and the zh assertion above.
    locale.setLocale('en')
    expect((await tabLabels()).slice(0, 4)).toEqual([
      en['row.panelAccounts'],
      en['row.panelModels'],
      en['row.panelCapabilities'],
      en['row.panelDiag'],
    ])
  })

  it('renders the plugin glyph as the Settings nav icon addressed by the section id', async () => {
    const { entries } = await bench()
    const icons = entries('settings.section.icon')
    expect(icons).toHaveLength(1)
    expect(icons[0]!.options.id).toBe(WORKBUDDY_SETTINGS_SECTION_ID)
    const tree = await renderEntry(icons[0]!, { size: 20, active: true })
    const glyph = tree.container.querySelector('img')
    expect(glyph?.getAttribute('src')).toBe(WORKBUDDY_PLUGIN_ICON)
    expect(glyph?.getAttribute('width')).toBe('20')
  })

  it('registers the composer credit reading before the model picker', async () => {
    const { entries } = await bench()
    const readings = entries('conversation.input.right')
    expect(readings).toHaveLength(1)
    expect(readings[0]!.options.id).toBe('dsh-connect-workbuddy-composer-credits')
    expect(readings[0]!.options.order).toBe(4)
    const injected = readings[0]!.inject?.() ?? {}
    expect(injected['position']).toBe('composer')
    expect(injected['onOpenSettings']).toBeTypeOf('function')
  })

  it('registers the docked readout and the CodeBuddy pill in their order', async () => {
    const { entries } = await bench()
    const dock = entries('conversation.composer.dock')
    expect(dock.map(entry => entry.options.id)).toEqual([
      'dsh-connect-workbuddy-stats-credits',
      'dsh-connect-workbuddy-cli-live',
    ])
    expect(dock.map(entry => entry.options.order)).toEqual([10, 11])
    // The pill reads the Session id the framework injects, so a later dispatch
    // cannot show one tab's turn in another tab.
    const injected = dock[1]!.inject?.('session-1' as never) ?? {}
    expect(injected['sessionId']).toBe('session-1')
  })

  it('claims one model-label seat at the shadowing priority on the current single slot', async () => {
    const { slots, entries } = await bench()
    expect(slots.spec('conversation.input.model.label')?.kind).toBe('single')
    const labels = entries('conversation.input.model.label')
    expect(labels).toHaveLength(1)
    expect(labels[0]!.options.priority).toBe(-105)
    // One cell, one winning entry: the picker draws one badge per row.
    expect(slots.entriesOfSlot('conversation.input.model.label')).toHaveLength(1)
  })

  it('registers the quota-notice chain entry that declines every code the host owns', async () => {
    const { entries } = await bench()
    const notices = entries('shell.quota-notice')
    expect(notices).toHaveLength(1)
    // Declining leaves the host's own Toast in charge, which is the shipped
    // choice; claiming would replace it with this plugin's inline notice.
    expect(notices[0]!.select?.({ code: 'QUOTA_EXCEEDED' })).toBeNull()
  })

  it('keeps the sidebar row opt-in while the page behind it always exists', async () => {
    const { entries } = await bench()
    const pages = entries('main')
    expect(pages).toHaveLength(1)
    expect(pages[0]!.options.key).toBe(PANEL_ID)
    expect(entries('sidebar.panellist')).toHaveLength(0)

    setSidebarPanelWanted(true)
    const rows = entries('sidebar.panellist')
    expect(rows).toHaveLength(1)
    expect(rows[0]!.options.id).toBe(PANEL_ID)
    expect(labelOf(rows[0]!)).toBe(zh['nav.panel'])

    setSidebarPanelWanted(false)
    expect(entries('sidebar.panellist')).toHaveLength(0)
    // Switching the optional row off must not take the page with it.
    expect(entries('main')).toHaveLength(1)
  })
})
