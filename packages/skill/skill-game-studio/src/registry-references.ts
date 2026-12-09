/** Registry references and technical requirement citations in game design records. */
import type { ArtifactReader } from '../assets/game-studio-review/artifact-scan.mjs'

const EPICS = 'production/epics'
const MAX_DIRECTORIES = 512
const MAX_DOCUMENTS = 512
const MAX_DOCUMENT_BYTES = 128 * 1024
const MAX_CITATIONS = 8192
const ID_PATTERN = /(?<![A-Za-z0-9-])TR-[a-z0-9]+(?:-[a-z0-9]+)*-\d+(?![A-Za-z0-9])/gu

/** One game-relative record field that cites a document. */
export interface RegistryReference {
  field: string
  path: string
}

interface Citation {
  id: string
  path: string
  line: number
}

/**
 * Resolve a regular game-relative reference, with an optional Markdown anchor.
 * @param value - Candidate reference text from a registry field.
 * @returns The resolved game-relative path, or undefined for anything unsafe.
 */
export function referencePath(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value || value !== value.trim() || value.length > 320) return undefined
  const [head] = value.split('#', 1)
  const target = head?.replace(/\/$/u, '')
  if (!target || !target.split('/').every(part => part && part !== '.' && part !== '..' && !/[:\\\p{Cc}\p{Cf}]/u.test(part))) return undefined
  return target
}

/**
 * Read bounded citations from the game worktree without returning story text.
 * @param tree - Workspace or committed snapshot reader.
 * @returns Citation rows, unreadable-or-over-budget findings, and the document count.
 */
export async function storyCitations(tree: ArtifactReader): Promise<{
  citations: { id: string; path: string; line: number }[]
  findings: string[]
  files: number
}> {
  const directories = [EPICS]
  const citations: Citation[] = []
  const findings: string[] = []
  let files = 0
  for (const dir of directories) {
    const children = (await tree.entries(dir)).slice().sort((a, b) => a.name.localeCompare(b.name, 'en'))
    for (const child of children) {
      const path = dir + '/' + child.name
      if (referencePath(path) !== path) continue
      if (child.type === 'directory') {
        if (directories.length >= MAX_DIRECTORIES) return incomplete()
        directories.push(path)
      } else if (child.type === 'file' && child.name.endsWith('.md')) {
        if (++files > MAX_DOCUMENTS) return incomplete()
        let document: string
        try {
          document = await tree.text(path, MAX_DOCUMENT_BYTES)
        } catch {
          findings.push(path + ' could not be read within the story citation size limit.')
          continue
        }
        for (const [index, line] of document.split(/\r?\n/u).entries()) {
          for (const id of new Set([...line.matchAll(ID_PATTERN)].map(match => match[0]))) {
            if (citations.length >= MAX_CITATIONS) return incomplete()
            citations.push({ id, path, line: index + 1 })
          }
        }
      }
    }
  }
  return { citations, findings, files }

  function incomplete() {
    findings.push(EPICS + ' exceeded the registry citation scan budget.')
    return { citations, findings, files }
  }
}

/**
 * Check referenced files and directories from scoped workspace listings.
 * @param tree - Workspace or committed snapshot reader.
 * @returns A predicate answering whether one game-relative path exists.
 */
export function referenceExists(tree: ArtifactReader): (path: string) => Promise<boolean | undefined> {
  const directories = new Map<string, ReturnType<ArtifactReader['entries']>>()
  return async (path: string) => {
    const segments = path.split('/')
    let parent = ''
    for (const [index, name] of segments.entries()) {
      if (!directories.has(parent)) directories.set(parent, tree.entries(parent))
      const entry = (await directories.get(parent))?.find(item => item.name === name)
      if (index === segments.length - 1) return entry?.type === 'directory' || entry?.type === 'file'
      if (entry?.type !== 'directory') return false
      parent = parent ? parent + '/' + name : name
    }
    return false
  }
}
