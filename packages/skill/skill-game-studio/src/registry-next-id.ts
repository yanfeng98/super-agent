/** Suggest the next project identifier from the active worktree. */
import type { ArtifactReader } from '../assets/game-studio-review/artifact-scan.mjs'
import { optionalGameText } from './reviewed-game-tree.ts'

const NAMED = {
  adr: { directory: 'docs/architecture', match: /^adr-(\d+).*\.md$/u, prefix: 'ADR-', width: 4 },
  bug: { directory: 'production/qa/bugs', match: /^bug-(\d+).*\.md$/iu, prefix: 'BUG-', width: 4 },
  story: { directory: 'production/epics', match: /^story-(\d+).*\.md$/u, prefix: 'story-', width: 3 },
  sprint: { directory: 'production/sprints', match: /^sprint-(\d+)\.md$/u, prefix: 'sprint-', width: 3 },
  season: { directory: 'design/live-ops/seasons', match: /^S(\d+)_/u, prefix: 'S', width: 0 },
} as const

/** Identifier kinds named by the upstream project workflows. */
export const REGISTRY_ID_KINDS = ['tr', 'adr', 'bug', 'asset', 'td', 'story', 'sprint', 'season'] as const
type Kind = typeof REGISTRY_ID_KINDS[number]

/**
 * Read the highest known number and suggest its successor.
 * @param tree - Scoped workspace reader.
 * @param kind - Project identifier kind.
 * @param scope - System for a requirement ID, or epic folder for a story ID.
 * @param requirements - Loader for existing requirement IDs, including deprecated rows.
 * @returns A candidate calculated from currently observed records.
 */
export async function nextRegistryId(tree: ArtifactReader, kind: Kind, scope: string | undefined,
  requirements: () => Promise<string[]>): Promise<string> {
  const needsScope = kind === 'tr' || kind === 'story'
  if (needsScope ? !scope || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(scope) || scope.length > 64 : scope !== undefined) {
    throw new Error('Use a lowercase system or epic slug for tr or story. The other ID kinds take no scope.')
  }

  const seen = new Set<number>()
  function add(digits: string | undefined) {
    if (digits === undefined) return
    const value = Number(digits)
    if (!Number.isSafeInteger(value) || value >= Number.MAX_SAFE_INTEGER) {
      throw new Error('An existing identifier exceeds the supported number range.')
    }
    seen.add(value)
  }

  const slug = scope ?? ''
  let prefix: string
  let width: number
  if (kind === 'tr') {
    prefix = `TR-${slug}-`
    width = 3
    for (const id of await requirements()) {
      const suffix = id.startsWith(prefix) ? id.slice(prefix.length) : ''
      if (/^\d+$/u.test(suffix)) add(suffix)
    }
  } else if (kind === 'asset' || kind === 'td') {
    prefix = kind === 'asset' ? 'ASSET-' : 'TD-'
    width = 3
    const files = kind === 'asset'
      ? ['design/assets/asset-manifest.md', ...(await tree.entries('design/assets/specs'))
        .filter(file => file.type === 'file' && /^[^/\\:\p{Cc}\p{Cf}]+\.md$/u.test(file.name))
        .map(file => 'design/assets/specs/' + file.name)]
      : ['docs/tech-debt-register.md']
    if (files.length > 512) throw new Error('The identifier scan exceeds its document budget.')
    const pattern = new RegExp('(?<![A-Za-z0-9-])' + prefix + '(\\d+)(?![A-Za-z0-9])', 'gu')
    for (const file of files) {
      const text = await optionalGameText(tree, file, 256 * 1024)
      for (const match of (text ?? '').matchAll(pattern)) add(match[1])
    }
  } else {
    const config = NAMED[kind]
    prefix = config.prefix
    width = config.width
    const directory = kind === 'story' ? `${config.directory}/${slug}` : config.directory
    for (const { name, type } of await tree.entries(directory)) {
      if (type === 'file') add(config.match.exec(name)?.[1])
    }
  }

  let highest = 0
  for (const value of seen) highest = Math.max(highest, value)
  const format = (value: number) => `${prefix}${String(value).padStart(width, '0')}`
  return `Next ${kind} ID: ${format(highest + 1)}\n`
    + `Highest observed: ${seen.size ? format(highest) : 'none'}\n`
    + `Distinct IDs observed: ${seen.size}`
}
