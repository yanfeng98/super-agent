// @vitest-environment jsdom
/** The Projects plugin in an assembled client: registration, gating, and the page's reads. */

import { act, cleanup, fireEvent, within } from '@testing-library/react'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { resolveSlotLabel } from '@deepseek-ai/dsh-client-ui-slots/client'
import { RemoteError, SlotTestRuntime, usePinnedBrowserLanguages } from '@deepseek-ai/dsh-client-test-runtime'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type { SceneLibraryListing, SceneProject } from '@deepseek-ai/dsh-skill-threejs/types'
import { apply, inject } from '../src/client/index.ts'
import { ProjectsPage } from '../src/client/ProjectsPage.tsx'
import { ProjectsIcon } from '../src/client/ProjectsIcon.tsx'

usePinnedBrowserLanguages('zh-CN')
afterEach(cleanup)

const scene: SceneProject = {
  id: 'dsh-scene-laas',
  description: 'A procedural open world.',
  upstream: 'mli/laas',
  commit: 'fd75fdb718996908aad3d22b59dfa297dc94298d',
  preview: 'reference/scene1.png',
  referenceFrames: ['reference/scene1.png'],
  gateShots: {},
  displaySteps: {
    copy: 'cp -R "/opt/dsh/node_modules/@deepseek-ai/dsh-skill-threejs/assets/scenes/dsh-scene-laas" ./laas',
    install: 'npm install',
    showcase: 'npm run showcase',
    open: 'http://127.0.0.1:5173/',
  },
}

type Read = () => Promise<RemoteResult<SceneLibraryListing>>

/** Assemble the runtime with a locale face and the given scene library read, without the plugin. */
async function bench(): Promise<SlotTestRuntime> {
  const runtime = await SlotTestRuntime.create()
  onTestFinished(async () => { await runtime.dispose() })
  const locale = new LocaleRuntime(runtime.ctx)
  runtime.ctx.provide('locale', locale)
  runtime.slots.installLocale(locale)
  await runtime.declare({
    'main': { kind: 'keyed', scope: 'root' },
    'sidebar.panellist': { kind: 'list', scope: 'root' },
  })
  return runtime
}

/** A read the test answers, so the loading and settled states are both observable. */
function pendingRead(): { read: Read & ReturnType<typeof vi.fn>; answer: (result: RemoteResult<SceneLibraryListing>) => void } {
  let answer: ((result: RemoteResult<SceneLibraryListing>) => void) | undefined
  const read = vi.fn<Read>(() => new Promise<RemoteResult<SceneLibraryListing>>((resolve) => { answer = resolve }))
  return { read, answer: (result) => { answer?.(result) } }
}

/** Let one resolved read publish inside a React act pass. */
const settle = async (): Promise<void> => {
  await act(async () => { await Promise.resolve() })
}

describe('ui-projects browser plugin', () => {
  it('registers the sidebar entry and its page, and lists the library when the page opens', async () => {
    const runtime = await bench()
    const pending = pendingRead()
    runtime.remote.provideNamespaces({ sceneLibrary: { list: pending.read } })
    await runtime.mount({ inject: [...inject], apply })

    const icon = runtime.slots.entries('sidebar.panellist')[0]!
    expect(icon.component).toBe(ProjectsIcon)
    expect(icon.options).toMatchObject({ id: 'projects', order: 20 })
    expect(icon.locale).toBe('projects')
    expect(resolveSlotLabel(icon.options.label)).toBe('项目')
    const page = runtime.slots.entries('main')[0]!
    expect(page.component).toBe(ProjectsPage)
    expect(page.options).toMatchObject({ key: 'projects' })
    expect(page.locale).toBe('projects')

    const view = runtime.renderSlot('main', {}, { entryKey: 'projects' })
    // Opening the page reads the library once; the read renders the loading state until it settles.
    expect(pending.read).toHaveBeenCalledTimes(1)
    expect(view.view.getByRole('status', { name: '正在加载项目' })).toBeTruthy()
    await act(async () => {
      pending.answer({ ok: true, value: { scenes: [scene] } })
      await Promise.resolve()
    })
    const cards = view.view.getAllByRole('listitem')
    expect(cards).toHaveLength(1)
    expect(within(cards[0] as HTMLElement).getByRole('heading', { level: 2 }).textContent).toBe(scene.id)
    expect(within(cards[0] as HTMLElement).getByRole('img').getAttribute('alt')).toBe('dsh-scene-laas 的预览图')

    // Selecting the card opens the project page inside the same panel, and back returns to the list.
    fireEvent.click(within(cards[0] as HTMLElement).getByRole('button', { name: '打开 dsh-scene-laas' }))
    expect(view.view.getByRole('heading', { level: 1 }).textContent).toBe(scene.id)
    fireEvent.click(view.view.getByRole('button', { name: '返回项目' }))
    expect(view.view.getByRole('heading', { level: 1 }).textContent).toBe('项目')

    // The collapsed rail renders the shared glyph at the size the sidebar asks for.
    const rail = runtime.renderSlot('sidebar.panellist', { size: 18, active: false })
    expect(rail.container.querySelector('svg')?.getAttribute('width')).toBe('18')
  })

  it('shows the localized empty state for a listing with no scene', async () => {
    const runtime = await bench()
    runtime.remote.provideNamespaces({ sceneLibrary: { list: async () => ({ ok: true, value: { scenes: [] } }) } })
    await runtime.mount({ inject: [...inject], apply })
    const view = runtime.renderSlot('main', {}, { entryKey: 'projects' })
    await settle()
    expect(view.view.getByRole('heading', { level: 2 }).textContent).toBe('暂无项目')
    expect(view.view.queryByRole('list')).toBeNull()
  })

  it('shows the localized error with Retry after a failed read and recovers on retry', async () => {
    const runtime = await bench()
    const answers: Array<RemoteResult<SceneLibraryListing>> = [
      { ok: false, error: new RemoteError('gateway/internal', 'unavailable', {}) },
      { ok: true, value: { scenes: [scene] } },
    ]
    const list = vi.fn(async () => answers.shift() as RemoteResult<SceneLibraryListing>)
    runtime.remote.provideNamespaces({ sceneLibrary: { list } })
    await runtime.mount({ inject: [...inject], apply })
    const view = runtime.renderSlot('main', {}, { entryKey: 'projects' })
    await settle()
    const alert = view.view.getByRole('alert')
    expect(within(alert).getByRole('heading', { level: 2 }).textContent).toBe('无法加载项目')
    expect(view.view.queryByRole('list')).toBeNull()
    await act(async () => {
      fireEvent.click(within(alert).getByRole('button', { name: '重试' }))
    })
    await settle()
    expect(list).toHaveBeenCalledTimes(2)
    expect(view.view.getAllByRole('listitem')).toHaveLength(1)
  })

  it('registers nothing without the scene library Remote, and starts once a composition provides it', async () => {
    const runtime = await bench()
    const fiber = runtime.ctx.plugin({ inject: [...inject], apply })
    await Promise.resolve()
    // A composition that provides no `remote.sceneLibrary` namespace never applies the plugin.
    expect(runtime.slots.entries('main')).toEqual([])
    expect(runtime.slots.entries('sidebar.panellist')).toEqual([])

    runtime.ctx.provide('remote.sceneLibrary', { list: async () => ({ ok: true, value: { scenes: [] } }) })
    await fiber.await()
    expect(runtime.slots.entries('main')).toHaveLength(1)
    expect(runtime.slots.entries('sidebar.panellist')).toHaveLength(1)
    expect(resolveSlotLabel(runtime.slots.entries('sidebar.panellist')[0]!.options.label)).toBe('项目')
  })
})
