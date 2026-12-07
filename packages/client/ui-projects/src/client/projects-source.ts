/**
 * Projects page read state: one read of the scene library per opening, and the retry of a
 * failed read.
 *
 * The listing is installation-wide packaged data, so this source holds no Session state and
 * reads the Remote only while the page that shows it has a subscriber. A failed or rejected
 * read publishes the retryable error state instead of an empty list.
 *
 * @module @deepseek-ai/dsh-client-ui-projects/src/client/projects-source
 */

import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type { HostObservable } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SceneLibraryListing, SceneProject } from '@deepseek-ai/dsh-skill-threejs/types'

/** What one read of the scene library shows. */
export type ProjectsSnapshot =
  /** A read is in flight, including the read a reopened page starts. */
  | { readonly status: 'loading' }
  /** The listing answered, possibly with no scene at all. */
  | { readonly status: 'ready'; readonly scenes: readonly SceneProject[] }
  /** The read failed or was rejected; the page offers Retry instead of a list. */
  | { readonly status: 'error' }

/** The Remote call and callbacks the Projects page receives. */
export interface ProjectsInjected {
  /** Read state bound to the framework's `useProjects` selector hook. */
  readonly hooks: { readonly projects: HostObservable<ProjectsSnapshot> }
  /** Read the library again after a failed read, while the page shows. */
  readonly retry: () => void
}

/** The Projects page read source. */
export interface ProjectsSource {
  /** The reading seat shared by every mounted page instance. */
  readonly injected: ProjectsInjected
}

/**
 * Create the scene library read state.
 * @param read - one Remote listing read.
 * @returns the injected hooks and retry; no read starts before the first subscriber.
 */
export function createProjectsSource(read: () => Promise<RemoteResult<SceneLibraryListing>>): ProjectsSource {
  let snapshot: ProjectsSnapshot = { status: 'loading' }
  const listeners = new Set<() => void>()
  // A superseded read never publishes: a retry, a reset, or the page's own unmount moves it on.
  let generation = 0
  const publish = (next: ProjectsSnapshot): void => {
    snapshot = next
    for (const listener of listeners) listener()
  }
  const load = (): void => {
    const current = ++generation
    publish({ status: 'loading' })
    void read().then(
      (result) => {
        if (current !== generation) return
        publish(result.ok ? { status: 'ready', scenes: result.value.scenes } : { status: 'error' })
      },
      (_error: unknown) => {
        // A rejected call leaves the outcome unknown, so it takes the same retryable error state a Remote failure does.
        if (current === generation) publish({ status: 'error' })
      },
    )
  }
  const projects: HostObservable<ProjectsSnapshot> = {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      // The page subscribes when it opens, which is when the library is read; a render never re-reads it.
      if (listeners.size === 1) load()
      return () => {
        listeners.delete(listener)
        // Nobody shows this read any more, so its late answer has no page to update.
        if (listeners.size === 0) generation++
      }
    },
  }
  return {
    injected: {
      hooks: { projects },
      retry: () => {
        // The page is mounted while it offers Retry, so its subscription keeps this read observable.
        if (listeners.size > 0) load()
      },
    },
  }
}
