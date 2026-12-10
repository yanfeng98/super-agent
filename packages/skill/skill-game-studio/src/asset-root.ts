/** Locate a bundled asset from either the source tree or the compiled output. */
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/**
 * Resolve one bundled asset.
 *
 * The plugin and its checks are published from two layouts: `src/` during tests and `lib/` after a
 * build. Walking up from this module's own directory finds `assets/` in both without hard-coding the
 * depth, and a missing asset fails here rather than at a later import.
 * @param relative - Asset path from the package's `assets/` directory.
 * @returns The asset's file URL.
 * @throws When no parent directory carries the asset.
 */
export function assetUrl(relative: string): URL {
  let directory = dirname(fileURLToPath(import.meta.url))
  for (let depth = 0; depth < 4; depth++) {
    const candidate = join(directory, 'assets', relative)
    if (existsSync(candidate)) return pathToFileURL(candidate)
    directory = dirname(directory)
  }
  throw new Error(`Bundled asset ${relative} is missing from this installation.`)
}
