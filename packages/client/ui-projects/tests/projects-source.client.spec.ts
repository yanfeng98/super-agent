/** The Projects read source: one read per opening, answer publication, retry, and supersession. */

import { describe, expect, it, vi } from 'vitest'
import { RemoteError } from '@deepseek-ai/dsh-client-test-runtime'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type { SceneLibraryListing, SceneProject } from '@deepseek-ai/dsh-skill-threejs/types'
import { createProjectsSource } from '../src/client/projects-source.ts'

const scene: SceneProject = {
  id: 'dsh-scene-laas',
  description: 'A procedural open world.',
  upstream: 'mli/laas',
  commit: 'c55bf44bea20612140872224909b1a01a556dc15',
  preview: 'reference/scene1.png',
  referenceFrames: ['reference/scene1.png'],
  gateShots: {},
  displaySteps: { copy: 'cp -R "scene" ./laas', install: 'npm install', showcase: 'npm run dev', open: 'http://localhost:5173/' },
}

const listing: SceneLibraryListing = { scenes: [scene] }

/** Resolve one read with a successful listing. */
const ready = async (): Promise<RemoteResult<SceneLibraryListing>> => ({ ok: true, value: listing })

/** Let one resolved read's continuation publish. */
const settle = async (): Promise<void> => {
  await Promise.resolve()
  await Promise.resolve()
}

describe('Projects read source', () => {
  it('starts loading and reads once when the page subscribes, not once per subscriber', async () => {
    const read = vi.fn(ready)
    const source = createProjectsSource(read)
    expect(source.injected.hooks.projects.getSnapshot()).toEqual({ status: 'loading' })
    expect(read).not.toHaveBeenCalled()
    const first = source.injected.hooks.projects.subscribe(() => {})
    source.injected.hooks.projects.subscribe(() => {})
    expect(read).toHaveBeenCalledTimes(1)
    await settle()
    expect(source.injected.hooks.projects.getSnapshot()).toEqual({ status: 'ready', scenes: [scene] })
    first()
  })

  it('notifies its subscribers when a read publishes', async () => {
    const source = createProjectsSource(ready)
    const listener = vi.fn()
    const stop = source.injected.hooks.projects.subscribe(listener)
    await settle()
    expect(listener).toHaveBeenCalled()
    stop()
  })

  it('publishes the retryable error state for a Remote failure and for a rejected call', async () => {
    const failed = createProjectsSource(async () => ({
      ok: false,
      error: new RemoteError('gateway/internal', 'unavailable', {}),
    }))
    failed.injected.hooks.projects.subscribe(() => {})
    await settle()
    expect(failed.injected.hooks.projects.getSnapshot()).toEqual({ status: 'error' })

    const rejected = createProjectsSource(() => Promise.reject(new Error('carrier lost')))
    rejected.injected.hooks.projects.subscribe(() => {})
    await settle()
    expect(rejected.injected.hooks.projects.getSnapshot()).toEqual({ status: 'error' })
  })

  it('reads again on retry while the page shows and ignores retry after it unmounts', async () => {
    const read = vi.fn(ready)
    const source = createProjectsSource(read)
    const stop = source.injected.hooks.projects.subscribe(() => {})
    await settle()
    source.injected.retry()
    expect(read).toHaveBeenCalledTimes(2)
    expect(source.injected.hooks.projects.getSnapshot()).toEqual({ status: 'loading' })
    await settle()
    expect(source.injected.hooks.projects.getSnapshot()).toEqual({ status: 'ready', scenes: [scene] })
    stop()
    source.injected.retry()
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('does not publish a rejected read the page has left', async () => {
    let reject: ((error: Error) => void) | undefined
    const source = createProjectsSource(() => new Promise<RemoteResult<SceneLibraryListing>>((_resolve, fail) => { reject = fail }))
    const stop = source.injected.hooks.projects.subscribe(() => {})
    stop()
    reject?.(new Error('carrier lost'))
    await settle()
    expect(source.injected.hooks.projects.getSnapshot()).toEqual({ status: 'loading' })
  })

  it('does not publish a read the page has left and reads afresh when it reopens', async () => {
    const answers: Array<(result: RemoteResult<SceneLibraryListing>) => void> = []
    const read = vi.fn(() => new Promise<RemoteResult<SceneLibraryListing>>((resolve) => { answers.push(resolve) }))
    const source = createProjectsSource(read)
    const stop = source.injected.hooks.projects.subscribe(() => {})
    expect(read).toHaveBeenCalledTimes(1)
    stop()
    answers[0]?.({ ok: true, value: listing })
    await settle()
    // The left page's read cannot republish a list the page no longer shows.
    expect(source.injected.hooks.projects.getSnapshot()).toEqual({ status: 'loading' })
    // Reopening starts a read newer than the abandoned one.
    const reopen = source.injected.hooks.projects.subscribe(() => {})
    expect(read).toHaveBeenCalledTimes(2)
    answers[1]?.({ ok: true, value: listing })
    await settle()
    expect(source.injected.hooks.projects.getSnapshot()).toEqual({ status: 'ready', scenes: [scene] })
    reopen()
  })
})
