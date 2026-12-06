/**
 * The reconstruction entry: the packaged img2threejs skill, published from this
 * package under its own name and upstream attribution.
 *
 * The entry keeps the shared bundled-provider semantics: discovery and each load
 * read the packaged `SKILL.md`, a missing or invalid file is reported once and
 * omitted from a complete catalog, and a load returns `undefined` after
 * invalidating the catalog. The pipeline it names, its plugin home, its reference
 * libraries and its GLB route ship beside it in the same skill directory.
 *
 * @module @deepseek-ai/dsh-skill-threejs/src/img2threejs
 */

import type { Context } from '@deepseek-ai/cordis'
import type { BundledSkillSource } from '@deepseek-ai/dsh-skill/bundled-provider'
import { registerBundledSkillProvider, strictSkillParser } from '@deepseek-ai/dsh-skill/bundled-provider'

/** Packaged reconstruction skill directory, which is also its catalog entry and provider name. */
export const IMG2THREEJS_SKILL = 'dsh-img2threejs'

/** Upstream project the packaged reconstruction text is taken from. */
const UPSTREAM = 'img2threejs/img2threejs'

/** Prefix every reconstruction failure report carries. */
const LOG_PREFIX = 'skill-img2threejs'

/** Provider identity and asset rules the reconstruction entry registers with. */
const SOURCE = {
  providerName: IMG2THREEJS_SKILL,
  logPrefix: LOG_PREFIX,
  upstream: UPSTREAM,
  skillNames: [IMG2THREEJS_SKILL],
  parse: strictSkillParser(LOG_PREFIX),
} satisfies BundledSkillSource

/**
 * Register the packaged reconstruction skill as one bundled provider.
 * @param ctx - Context whose skill registry receives the provider once the service is available.
 * @param assetRoot - absolute assets directory holding the `dsh-img2threejs` skill directory.
 */
export function registerImg2threejsProvider(ctx: Context, assetRoot: string): void {
  registerBundledSkillProvider(ctx, SOURCE, assetRoot)
}
