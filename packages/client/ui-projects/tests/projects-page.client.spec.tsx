// @vitest-environment jsdom
/** The Projects page: its list, and its loading, empty, and failure states. */

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  allowAllAccess, contextMenuHook, makeTranslate, responsiveHooks, themeHooks, workspaceSnapshot,
} from '@deepseek-ai/dsh-client-test-runtime'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SceneProject } from '@deepseek-ai/dsh-skill-threejs/types'
import { ProjectsPage, type ProjectsPageProps } from '../src/client/ProjectsPage.tsx'
import type { ProjectsSnapshot } from '../src/client/projects-source.ts'
import { en, zh } from '../src/client/locales.ts'

afterEach(cleanup)

type Dictionary = typeof en | typeof zh

const sessions: SessionListState = { ids: [], byId: {}, phase: 'ready', projectionsBySession: {} }

const laas: SceneProject = {
  id: 'dsh-scene-laas',
  description: 'A 4x4 km procedural open world with CSM shadows, volumetric light, and water.',
  upstream: 'mli/laas',
  commit: 'c55bf44bea20612140872224909b1a01a556dc15',
  preview: 'reference/scene1.png',
  referenceFrames: ['reference/scene1.png', 'reference/scene2.png'],
  gateShots: { 'phase-0': ['shots/phase-0/cmp_sanity_vs_scene1.png'] },
  displaySteps: { copy: 'cp -R "scene" ./laas', install: 'npm install', showcase: 'npm run dev', open: 'http://localhost:5173/' },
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
