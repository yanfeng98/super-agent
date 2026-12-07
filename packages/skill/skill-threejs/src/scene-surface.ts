/**
 * Scene library presentation: the read-only records the GUI shows, built from validated manifest rows.
 *
 * One record carries what a person judges a scene by: its identity, purpose, upstream repository and pinned commit, preview
 * image, the reference frames and gate screenshots the library serves, and the four display steps
 * its catalog entry states. Paths are scene-relative, so a record never carries an absolute path
 * outside the scene directory and the image endpoint can resolve every one of them.
 *
 * @module @deepseek-ai/dsh-skill-threejs/src/scene-surface
 */

import { readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { imageMediaTypeOf } from './scene-images.ts'
import type { RenderedSceneEntry } from './scene-library.ts'
import { renderSceneEntry } from './scene-library.ts'
import type { SceneRow } from './scene-manifest.ts'
import type { SceneLibraryListing, SceneProject } from './types.ts'

/**
 * Resolve one scene-relative path, whose containment the manifest validator already checked.
 * @param directory - absolute scene directory.
 * @param path - `/`-separated scene-relative path.
 * @returns the absolute path inside the scene directory.
 */
function insideScene(directory: string, path: string): string {
  return join(directory, ...path.split('/'))
}

/**
 * Render one absolute path inside a scene as a `/`-separated scene-relative path.
 * @param directory - absolute scene directory.
 * @param path - absolute path inside it.
 * @returns the scene-relative path the library records and serves.
 */
function relativeToScene(directory: string, path: string): string {
  return relative(directory, path).split(sep).join('/')
}

/** Compare two directory entries by name, without locale-dependent collation. */
function byName(left: { readonly name: string }, right: { readonly name: string }): number {
  if (left.name < right.name) return -1
  return left.name > right.name ? 1 : 0
}

/**
 * List the image files directly inside one directory, sorted by name.
 * @param directory - absolute directory to read.
 * @returns the image file names, as a browser-supported image type identifies them.
 */
function imageFileNames(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => entry.name)
    .sort()
    .filter(name => imageMediaTypeOf(join(directory, name)) !== undefined)
}

/**
 * Build one scene's presentation record from its validated manifest row.
 *
 * A declared reference material file that is an image becomes a reference frame, in declaration
 * order. A declared directory contributes gate-shot groups: its immediate subdirectories are phase
 * directories, and each group holds that directory's image files in name order, so a metric or
 * notes file beside a screenshot never reaches the listing.
 * @param scene - validated manifest row for this scene.
 * @param directory - absolute scene directory.
 * @returns the record the library lists and whose images the endpoint serves.
 */
export function presentScene(scene: SceneRow, directory: string): SceneProject {
  const referenceFrames: string[] = []
  const gateShots: Record<string, string[]> = {}
  const declaredFrames = new Set<string>()
  for (const material of scene.referenceMaterial) {
    const target = insideScene(directory, material)
    const stats = statSync(target, { throwIfNoEntry: false })
    if (stats === undefined) continue
    if (stats.isFile()) {
      if (imageMediaTypeOf(target) !== undefined && !declaredFrames.has(material)) {
        declaredFrames.add(material)
        referenceFrames.push(material)
      }
      continue
    }
    if (!stats.isDirectory()) continue
    for (const entry of readdirSync(target, { withFileTypes: true }).sort(byName)) {
      if (!entry.isDirectory()) continue
      const groupDirectory = join(target, entry.name)
      const images = imageFileNames(groupDirectory).map(name => relativeToScene(directory, join(groupDirectory, name)))
      if (images.length === 0) continue
      const group = gateShots[entry.name] ??= []
      for (const image of images) {
        if (!group.includes(image)) group.push(image)
      }
    }
  }
  const rendered: RenderedSceneEntry = renderSceneEntry(scene, directory)
  return {
    id: scene.id,
    description: scene.description,
    upstream: scene.upstream,
    commit: scene.commit,
    preview: scene.preview,
    referenceFrames,
    gateShots,
    displaySteps: rendered.displaySteps,
  }
}

/**
 * Build the presentation listing for every validated manifest row, in manifest order.
 * @param scenes - validated manifest rows, in the order the manifest declares them.
 * @param root - absolute scene library directory holding one directory per scene.
 * @returns the listing the scene library Remote serves.
 */
export function presentSceneLibrary(scenes: readonly SceneRow[], root: string): SceneLibraryListing {
  return { scenes: scenes.map(scene => presentScene(scene, join(root, scene.id))) }
}

/**
 * Collect every scene-relative image path one record declares, for the endpoint's served set.
 * @param scene - one presentation record.
 * @returns the preview, every reference frame, and every gate screenshot.
 */
export function sceneImagePaths(scene: SceneProject): readonly string[] {
  return [
    scene.preview,
    ...scene.referenceFrames,
    ...Object.values(scene.gateShots).flat(),
  ]
}
