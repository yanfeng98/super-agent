/**
 * The bundled three.js capability: one router entry, one entry per scene in the
 * packaged scene library, and the image-to-3D reconstruction entry.
 *
 * The router is the shared entry for the whole capability: when to reuse a scene,
 * how to display one, how to study one, the pinned three.js version and the API
 * notes that go with it. Every scene in the packaged manifest is published as its
 * own entry with its own upstream attribution; the reconstruction route keeps its
 * own skill directory, upstream attribution and pipeline under the same package.
 * The manifest is read and validated against the shipped directories while this
 * plugin applies, so a copy that disagrees with its manifest fails at load instead
 * of serving a shorter list.
 *
 * @module @deepseek-ai/dsh-skill-threejs
 */

import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { bundledAssetRoot, registerBundledSkillProvider, strictSkillParser } from '@deepseek-ai/dsh-skill/bundled-provider'
import { IMG2THREEJS_SKILL, registerImg2threejsProvider } from './img2threejs.ts'
import { ROUTER_SKILL_NAME, readSceneManifest } from './scene-manifest.ts'
import { registerSceneProviders } from './scene-library.ts'
import { SceneLibrary } from './scene-remote.ts'

export { SceneLibrary } from './scene-remote.ts'
export type { SceneLibraryConfig } from './scene-remote.ts'
export type { RenderedSceneEntry } from './scene-library.ts'
export type { SceneDisplaySteps, SceneLibraryListing, SceneProject } from './types.ts'

/** Log prefix shared by every failure report. */
const LOG_PREFIX = 'skill-threejs'

/** Scene library directory inside the assets root, holding the manifest and one directory per scene. */
const SCENE_LIBRARY = 'scenes'

/** Provider name reserved by the skill registry for runtime registrations. */
const RESERVED_PROVIDER = 'runtime'

// A bundled provider declares its own config type because the config catalog pastes
// that declaration verbatim and rejects an imported one.
/* jscpd:ignore-start */
/** Bundled asset location. */
export interface Config {
  /** Absolute assets directory holding the router skill and the scene library; defaults to the packaged assets. */
  assetRoot?: string
}

/** Validated resource configuration. */
export const Config: z<Config> = z.object({ assetRoot: z.string().min(1) })
/* jscpd:ignore-end */

/** Cordis plugin identity. */
export const name = 'skill-threejs'

/**
 * Publish the packaged three.js router, every scene the packaged manifest indexes,
 * and the packaged reconstruction entry.
 *
 * The manifest is read and validated against the shipped scene directories before
 * anything is registered, so a manifest that disagrees with the package is a
 * load-time failure naming the offending field or directory. The router and the
 * reconstruction entry keep the shared bundled-provider semantics: a missing or
 * invalid `SKILL.md` is reported once, omitted from a complete catalog, and removes
 * the entry on load. The validated rows also mount the scene library Remote and its
 * read-only image endpoint, so a composition that mounts this plugin exposes exactly
 * one scene library surface. A composition without a skill registry leaves every row
 * idle rather than reporting a pending dependency, and disposing the plugin removes
 * every registration.
 * @param ctx - Context whose skill registry receives the providers once the service is available.
 * @param config - Resolved configuration; `assetRoot` falls back to the packaged assets.
 * @throws When the scene manifest is unreadable, malformed, or disagrees with the shipped scene directories.
 */
export function apply(ctx: Context, config: Config): void {
  const assets = bundledAssetRoot(config.assetRoot, new URL('../assets/', import.meta.url), LOG_PREFIX)
  const manifest = readSceneManifest(join(assets, SCENE_LIBRARY), LOG_PREFIX, [ROUTER_SKILL_NAME, IMG2THREEJS_SKILL, RESERVED_PROVIDER])
  registerBundledSkillProvider(ctx, {
    providerName: ROUTER_SKILL_NAME,
    logPrefix: LOG_PREFIX,
    skillNames: [ROUTER_SKILL_NAME],
    parse: strictSkillParser(LOG_PREFIX),
  }, assets)
  registerImg2threejsProvider(ctx, assets)
  const sceneRoot = join(assets, SCENE_LIBRARY)
  registerSceneProviders(ctx, manifest.scenes, sceneRoot)
  ctx.plugin(SceneLibrary, { scenes: manifest.scenes, root: sceneRoot })
}
