/**
 * Public scene library presentation records shared with Client consumers.
 *
 * A scene project carries what a person judges a scene by, in scene-relative paths only. The
 * records are produced by the threejs provider's read-only listing; images resolve through the
 * provider's declared image endpoint.
 *
 * @module @deepseek-ai/dsh-skill-threejs/types
 */

/** The four display steps one scene entry states, in the order the reader runs them. */
export interface SceneDisplaySteps {
  /** Step 1: copy the snapshot into the workspace, with the loaded base directory already substituted. */
  readonly copy: string
  /** Step 2: install the scene's toolchain in the workspace copy. */
  readonly install: string
  /** Step 3: serve the scene's showcase from the copy. */
  readonly showcase: string
  /** Step 4: open the showcase's loopback address in the right-Sidebar Browser tab. */
  readonly open: string
}

/** One scene as the read-only library surface presents it. */
export interface SceneProject {
  /** Scene id, which is also its catalog entry name. */
  readonly id: string
  /** Catalog description, reused as the scene's purpose and effect summary. */
  readonly description: string
  /** Upstream repository the snapshot was taken from, as `owner/repository`. */
  readonly upstream: string
  /** Full upstream commit the snapshot is pinned to. */
  readonly commit: string
  /** Scene-relative path of the preview image. */
  readonly preview: string
  /** Scene-relative paths of the reference frames, in the order the manifest declares them. */
  readonly referenceFrames: readonly string[]
  /** Gate screenshots keyed by their phase directory, ordered within each group. */
  readonly gateShots: Readonly<Record<string, readonly string[]>>
  /** The four display steps, which are the steps the scene entry's body states. */
  readonly displaySteps: SceneDisplaySteps
}

/** The scene library as the read-only Remote lists it, in manifest order. */
export interface SceneLibraryListing {
  /** One record per validated manifest row, in manifest order. */
  readonly scenes: readonly SceneProject[]
}
