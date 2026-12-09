/** Open scoped Git snapshots for Superagent named checks. */
import { execFileSync } from 'node:child_process'
import type { ArtifactReader } from '../assets/game-studio-review/artifact-scan.mjs'

/**
 * Read one optional regular file from a workspace snapshot.
 * @param tree - Workspace or committed-tree reader.
 * @param path - Game-relative file path.
 * @param maxBytes - Maximum UTF-8 input size.
 * @returns Text when present. A non-regular or unreadable file throws.
 */
export async function optionalGameText(tree: ArtifactReader, path: string, maxBytes = 64 * 1024): Promise<string | undefined> {
  const segments = path.split('/')
  const name = segments.pop()
  const entry = (await tree.entries(segments.join('/'))).find(file => file.name === name)
  if (!entry) return undefined
  if (entry.type !== 'file') throw new Error(path + ' must be a regular file.')
  return tree.text(path, maxBytes)
}

const revision = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u

/**
 * Open the selected game worktree at its reviewed commit.
 * @param cwd - Active game directory.
 * @param head - Expected immutable candidate ID when supplied by Superagent.
 * @returns Scoped Git reader for the reviewed candidate.
 */
export async function openReviewedGameHead(cwd: string, head: string | undefined): Promise<ArtifactReader & { readonly head: string }> {
  if (head !== undefined && !revision.test(head)) throw new Error('Use the complete Git object ID for the reviewed head.')
  const module = new URL('../assets/game-studio-review/committed-artifacts.mjs', import.meta.url).href
  const { committedArtifacts } = await import(module) as typeof import('../assets/game-studio-review/committed-artifacts.mjs')
  const after = committedArtifacts('HEAD', cwd)
  if (head !== undefined && after.head !== head) throw new Error('The worktree HEAD differs from the reviewed commit.')
  return after
}

/**
 * Verify the identities and ancestry of the two Ticket snapshots.
 * @param options - Game directory and expected immutable commit IDs.
 * @returns Scoped readers for the base and reviewed snapshots.
 */
export async function openReviewedGameTree(options: { cwd: string; base: string; head?: string }): Promise<{
  before: ArtifactReader & { readonly head: string }
  after: ArtifactReader & { readonly head: string }
}> {
  const { cwd, base, head } = options
  if (!revision.test(base)) throw new Error('Use the complete Git object ID for the Ticket base.')
  const module = new URL('../assets/game-studio-review/committed-artifacts.mjs', import.meta.url).href
  const { committedArtifacts } = await import(module) as typeof import('../assets/game-studio-review/committed-artifacts.mjs')
  const before = committedArtifacts(base, cwd)
  const after = await openReviewedGameHead(cwd, head)
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', before.head, after.head], { cwd, stdio: 'ignore' })
  } catch {
    throw new Error('The Ticket base is not an ancestor of the checked commit.')
  }
  return { before, after }
}
