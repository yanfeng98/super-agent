// @vitest-environment jsdom
/** The Projects page: its list, the project material, the image viewer, and its states. */

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  allowAllAccess, contextMenuHook, makeTranslate, responsiveHooks, themeHooks, workspaceSnapshot,
} from '@deepseek-ai/dsh-client-test-runtime'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SceneProject } from '@deepseek-ai/dsh-skill-threejs/types'
import { ProjectsPage, type ProjectsPageProps } from '../src/client/ProjectsPage.tsx'
import type { ProjectsSnapshot } from '../src/client/projects-source.ts'
import { en, zh } from '../src/client/locales.ts'

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
  if (originalClipboard === undefined) Reflect.deleteProperty(navigator, 'clipboard')
  else Object.defineProperty(navigator, 'clipboard', originalClipboard)
})

/** The packaged base directory the listing substitutes into the copy step. */
const PACKAGED_BASE = '/opt/dsh/node_modules/@deepseek-ai/dsh-skill-threejs/assets/scenes/dsh-scene-laas'

type Dictionary = typeof en | typeof zh

const sessions: SessionListState = { ids: [], byId: {}, phase: 'ready', projectionsBySession: {} }

const laas: SceneProject = {
  id: 'dsh-scene-laas',
  description: 'A 4x4 km procedural open world with CSM shadows, volumetric light, and water.',
  upstream: 'mli/laas',
  commit: 'c55bf44bea20612140872224909b1a01a556dc15',
  preview: 'reference/scene1.png',
  referenceFrames: ['reference/scene1.png', 'reference/scene2.png', 'reference/scene3.png'],
  gateShots: {
    'phase-0': ['shots/phase-0/sanity.png', 'shots/phase-0/cmp_sanity_vs_scene1.png'],
    'phase-1': ['shots/phase-1/water.png'],
  },
  displaySteps: {
    copy: `cp -R "${PACKAGED_BASE}" ./laas`,
    install: 'npm install',
    showcase: 'npm run showcase',
    open: 'http://127.0.0.1:5173/',
  },
}

const bare: SceneProject = {
  ...laas,
  id: 'dsh-scene-bare',
  referenceFrames: [],
  gateShots: {},
}

const broadleaf: SceneProject = {
  ...laas,
  id: 'dsh-scene-broadleaf',
  description: 'A deciduous broadleaf forest reference scene.',
  upstream: 'example/broadleaf',
  commit: '0123456789abcdef0123456789abcdef01234567',
  preview: 'reference/cover.png',
  referenceFrames: ['reference/cover.png'],
  gateShots: {},
}

/**
 * Compose the page's five shares.
 * @param state - the read state the source hook answers.
 * @param dictionary - copy the page renders.
 * @param overrides - per-case replacements.
 * @returns props composed as the renderer would compose them.
 */
function pageProps(
  state: ProjectsSnapshot,
  dictionary: Dictionary = en,
  overrides: Partial<ProjectsPageProps> = {},
): ProjectsPageProps {
  return {
    useProjects: select => select(state),
    retry: vi.fn(),
    ...allowAllAccess,
    ...responsiveHooks(),
    ...themeHooks(),
    useContextMenu: contextMenuHook(),
    usePanelInfo: select => select({ activePanelId: null }),
    useSessions: select => select(sessions),
    useSessionRetainInfo: () => undefined,
    useSessionStatus: select => select(new Map()),
    useWorkspaces: select => select(workspaceSnapshot()),
    useResource: () => { throw new Error('The Projects page reads no resource') },
    t: makeTranslate(dictionary),
    ...overrides,
  }
}

/**
 * Read one card's name and preview image.
 * @param card - the card list item.
 * @returns the card's scene name and its preview image element.
 */
function cardParts(card: HTMLElement) {
  return {
    name: within(card).getByRole('heading', { level: 2 }).textContent,
    img: within(card).getByRole('img'),
  }
}

/**
 * Open the LAAS project from the list.
 * @returns the rendered page view.
 */
function openLaas(dictionary: Dictionary = en) {
  const view = render(<ProjectsPage {...pageProps({ status: 'ready', scenes: [laas, broadleaf] }, dictionary)} />)
  fireEvent.click(screen.getByRole('button', { name: dictionary['card.open'].replace('{name}', laas.id) }))
  return view
}

/**
 * Expand the gate-screenshot section.
 * @param dictionary - copy the page renders.
 */
function expandGates(dictionary: Dictionary = en): void {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(dictionary['gallery.gates.title']) }))
}

describe('Projects page', () => {
  it('shows one card per scene in manifest order with its preview, description, and source line', () => {
    const state: ProjectsSnapshot = { status: 'ready', scenes: [laas, broadleaf] }
    render(<ProjectsPage {...pageProps(state)} />)

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(en['page.title'])
    const list = screen.getByRole('list', { name: en['list.aria'] })
    const cards = within(list).getAllByRole('listitem')
    expect(cards).toHaveLength(2)

    const first = cards[0] as HTMLElement
    expect(cardParts(first).name).toBe(laas.id)
    expect(first.textContent).toContain(laas.description)
    expect(first.textContent).toContain('From mli/laas · c55bf44')
    expect(within(first).getByRole('button', { name: 'Open dsh-scene-laas' })).toBeTruthy()
    const image = cardParts(first).img
    expect(image.getAttribute('alt')).toBe('Preview of dsh-scene-laas')
    expect(image.getAttribute('loading')).toBe('lazy')
    const url = new URL(image.getAttribute('src') ?? '', document.baseURI)
    expect(url.pathname).toBe('/api/scene-library/image')
    expect(url.searchParams.get('scene')).toBe(laas.id)
    expect(url.searchParams.get('image')).toBe(laas.preview)

    const second = cards[1] as HTMLElement
    expect(cardParts(second).name).toBe(broadleaf.id)
    expect(second.textContent).toContain('From example/broadleaf · 0123456')
    expect(new URL(cardParts(second).img.getAttribute('src') ?? '', document.baseURI).searchParams.get('image')).toBe(broadleaf.preview)
    expect(screen.queryAllByRole('link')).toHaveLength(0)
  })

  it('opens a project from its card and returns to the list with the back control', () => {
    const openWindow = vi.spyOn(window, 'open')
    openLaas()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(laas.id)
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }))
    expect(screen.getByText(laas.description)).toBeTruthy()
    expect(screen.getByText(/From mli\/laas · c55bf44/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Back to projects' })).toBeTruthy()
    expect(screen.queryByRole('list', { name: en['list.aria'] })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Back to projects' }))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(en['page.title'])
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(openWindow).not.toHaveBeenCalled()
  })

  it('renders reference thumbnails lazily and reveals gate groups grouped by phase directory', () => {
    openLaas()
    const referenceButtons = screen.getAllByRole('button', { name: /^Open reference frame/ })
    expect(referenceButtons).toHaveLength(3)
    expect(referenceButtons.map(button => button.getAttribute('aria-label'))).toEqual([
      'Open reference frame 1 of 3',
      'Open reference frame 2 of 3',
      'Open reference frame 3 of 3',
    ])
    for (const button of referenceButtons) {
      const image = button.querySelector('img')
      expect(image?.getAttribute('loading')).toBe('lazy')
      expect(image?.getAttribute('alt')).toBe('')
    }

    const gates = screen.getByRole('button', { name: /Gate screenshots/ })
    expect(gates.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('heading', { level: 3 })).toBeNull()

    fireEvent.click(gates)
    expect(gates.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('heading', { level: 3, name: /phase-0/ })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 3, name: /phase-1/ })).toBeTruthy()
    const gateButtons = screen.getAllByRole('button', { name: /^Open gate screenshot/ })
    expect(gateButtons.map(button => button.getAttribute('aria-label'))).toEqual([
      'Open gate screenshot 1 of 2 from phase-0',
      'Open gate screenshot 2 of 2 from phase-0',
      'Open gate screenshot 1 of 1 from phase-1',
    ])
    for (const button of gateButtons) {
      expect(button.querySelector('img')?.getAttribute('loading')).toBe('lazy')
    }
  })

  it('opens a thumbnail in the viewer, navigates its group with arrows, and restores focus on Escape', () => {
    openLaas()
    const origin = screen.getByRole('button', { name: 'Open reference frame 2 of 3' })
    fireEvent.click(origin)

    const dialog = screen.getByRole('dialog', { name: 'Image viewer' })
    const close = within(dialog).getByRole('button', { name: 'Close image viewer' })
    expect(document.activeElement).toBe(close)
    expect(within(dialog).getByRole('img').getAttribute('alt')).toBe('Reference frame 2 of 3')
    expect(new URL(within(dialog).getByRole('img').getAttribute('src') ?? '', document.baseURI).searchParams.get('image'))
      .toBe('reference/scene2.png')
    expect(within(dialog).getByText('2 / 3')).toBeTruthy()

    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(within(dialog).getByRole('img').getAttribute('alt')).toBe('Reference frame 3 of 3')
    expect(within(dialog).getByText('3 / 3')).toBeTruthy()
    // The group wraps at both ends.
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(within(dialog).getByRole('img').getAttribute('alt')).toBe('Reference frame 1 of 3')
    fireEvent.keyDown(window, { key: 'ArrowLeft' })
    expect(within(dialog).getByRole('img').getAttribute('alt')).toBe('Reference frame 3 of 3')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Previous image' }))
    expect(within(dialog).getByRole('img').getAttribute('alt')).toBe('Reference frame 2 of 3')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next image' }))
    expect(within(dialog).getByRole('img').getAttribute('alt')).toBe('Reference frame 3 of 3')

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(origin)
  })

  it('steps only through the gate group that was opened and hides navigation for a single image', () => {
    openLaas()
    expandGates()
    fireEvent.click(screen.getByRole('button', { name: 'Open gate screenshot 1 of 2 from phase-0' }))
    const dialog = screen.getByRole('dialog', { name: 'Image viewer' })
    expect(within(dialog).getByText('1 / 2')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(within(dialog).getByRole('img').getAttribute('alt')).toBe('Gate screenshot 2 of 2 from phase-0')
    expect(new URL(within(dialog).getByRole('img').getAttribute('src') ?? '', document.baseURI).searchParams.get('image'))
      .toBe('shots/phase-0/cmp_sanity_vs_scene1.png')
    fireEvent.keyDown(window, { key: 'Escape' })

    fireEvent.click(screen.getByRole('button', { name: 'Open gate screenshot 1 of 1 from phase-1' }))
    const single = screen.getByRole('dialog', { name: 'Image viewer' })
    expect(within(single).queryByRole('button', { name: 'Previous image' })).toBeNull()
    expect(within(single).queryByRole('button', { name: 'Next image' })).toBeNull()
    expect(within(single).queryByText(/1 \/ 1/)).toBeNull()
    // Arrow keys stay inert for a single image rather than wrapping onto itself.
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(within(single).getByRole('img').getAttribute('alt')).toBe('Gate screenshot 1 of 1 from phase-1')
  })

  it('renders a project with no declared material as the Showcase section alone', () => {
    render(<ProjectsPage {...pageProps({ status: 'ready', scenes: [bare] })} />)
    fireEvent.click(screen.getByRole('button', { name: 'Open dsh-scene-bare' }))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(bare.id)
    expect(screen.getAllByRole('heading', { level: 2 }).map(heading => heading.textContent)).toEqual([en['showcase.title']])
    expect(screen.queryAllByRole('button', { name: /^Open (reference frame|gate screenshot)/ })).toHaveLength(0)
  })

  it('localizes the project page, its Showcase trigger, and the viewer labels', () => {
    openLaas(zh)
    expect(screen.getByRole('button', { name: '返回项目' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: '参考帧' })).toBeTruthy()
    const showcase = screen.getByRole('region', { name: zh['showcase.title'] })
    expect(within(showcase).getByText(zh['showcase.trigger'].replace('{name}', laas.id))).toBeTruthy()
    expect(within(showcase).getByRole('button', { name: zh['showcase.copy'] })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '打开参考帧 1/3' }))
    const dialog = screen.getByRole('dialog', { name: '图片查看器' })
    expect(within(dialog).getByRole('button', { name: '关闭图片查看器' })).toBeTruthy()
    expect(within(dialog).getByRole('button', { name: '上一张' })).toBeTruthy()
    expect(within(dialog).getByRole('button', { name: '下一张' })).toBeTruthy()
  })

  it('centers a loading indicator while the read is in flight', () => {
    render(<ProjectsPage {...pageProps({ status: 'loading' })} />)
    expect(screen.getByRole('status', { name: en['loading'] })).toBeTruthy()
    expect(screen.queryByRole('list')).toBeNull()
  })

  it('shows the localized empty state when the library declares no scene', () => {
    render(<ProjectsPage {...pageProps({ status: 'ready', scenes: [] }, zh)} />)
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(zh['empty.title'])
    expect(screen.getByText(zh['empty.body'])).toBeTruthy()
    expect(screen.queryByRole('list')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('copies exactly the localized trigger phrase and shows the copied toast until it dismisses', async () => {
    vi.useFakeTimers()
    const writeText = vi.fn<Clipboard['writeText']>().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    openLaas()
    const showcase = screen.getByRole('region', { name: en['showcase.title'] })
    const copy = within(showcase).getByRole('button', { name: en['showcase.copy'] })

    await act(async () => {
      fireEvent.click(copy)
      await Promise.resolve()
    })
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText).toHaveBeenCalledWith(en['showcase.trigger'].replace('{name}', laas.id))
    expect(screen.getByRole('alert').textContent).toContain(en['showcase.copied'])

    act(() => { vi.advanceTimersByTime(4000) })
    expect(screen.queryByRole('alert')).toBeNull()

    // A later press reports success again instead of staying silent behind the first toast.
    await act(async () => {
      fireEvent.click(copy)
      await Promise.resolve()
    })
    expect(writeText).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('alert').textContent).toContain(en['showcase.copied'])
    act(() => { vi.advanceTimersByTime(4000) })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows no copied toast when the clipboard refuses the write', async () => {
    const writeText = vi.fn<Clipboard['writeText']>().mockRejectedValue(new Error('denied'))
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    openLaas()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: en['showcase.copy'] }))
      await Promise.resolve()
    })
    expect(writeText).toHaveBeenCalledWith(en['showcase.trigger'].replace('{name}', laas.id))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('renders the four display steps verbatim as read-only text with no run, install, or open action', () => {
    const openWindow = vi.spyOn(window, 'open')
    openLaas()
    const showcase = screen.getByRole('region', { name: en['showcase.title'] })
    const stepList = within(showcase).getByRole('list', { name: en['showcase.steps'] })
    const steps = within(stepList).getAllByRole('listitem')
    expect(steps.map(step => step.querySelector('code')?.textContent)).toEqual([
      laas.displaySteps.copy,
      laas.displaySteps.install,
      laas.displaySteps.showcase,
      laas.displaySteps.open,
    ])
    // Step 1 carries the packaged base directory exactly as the scene entry renders it.
    expect(steps[0]?.textContent).toContain(PACKAGED_BASE)

    // The copy control is the section's only action: nothing starts, installs, or opens the scene.
    expect(within(showcase).getAllByRole('button')).toHaveLength(1)
    expect(within(showcase).getByRole('button').textContent).toBe(en['showcase.copy'])
    expect(screen.queryAllByRole('link')).toHaveLength(0)
    expect(openWindow).not.toHaveBeenCalled()
  })

  it('shows the localized error with Retry and no list after a failed read, and retries', () => {
    const retry = vi.fn()
    render(<ProjectsPage {...pageProps({ status: 'error' }, zh, { retry })} />)
    const alert = screen.getByRole('alert')
    expect(within(alert).getByRole('heading', { level: 2 }).textContent).toBe(zh['error.title'])
    expect(alert.textContent).toContain(zh['error.body'])
    expect(screen.queryByRole('list')).toBeNull()
    fireEvent.click(within(alert).getByRole('button', { name: zh['error.retry'] }))
    expect(retry).toHaveBeenCalledTimes(1)
  })
})
