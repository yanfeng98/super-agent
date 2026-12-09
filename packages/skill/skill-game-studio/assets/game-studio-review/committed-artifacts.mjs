import { execFileSync } from 'node:child_process'

const decoder = new TextDecoder('utf-8', { fatal: true })

/** Read only regular artifacts from a pinned Git commit in the current game directory. */
export function committedArtifacts(revision, cwd = process.cwd()) {
  const git = (...args) => execFileSync('git', args, { cwd, maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
  const prefix = decoder.decode(git('rev-parse', '--show-prefix')).replace(/\r?\n$/u, '')
  const head = decoder.decode(git('rev-parse', '--verify', '--end-of-options', revision + '^{commit}')).trim()
  const rows = decoder.decode(git('ls-tree', '-r', '-z', '--full-tree', head)).split('\0').filter(Boolean)
  const directories = new Map()
  const files = new Map()

  function add(directory, name, type) {
    if (!directories.has(directory)) directories.set(directory, new Map())
    directories.get(directory).set(name, { name, type })
  }

  for (const row of rows) {
    const tab = row.indexOf('\t')
    const path = row.slice(tab + 1)
    const [mode, , oid] = row.slice(0, tab).split(' ')
    if (!path.startsWith(prefix)) continue
    const regular = mode === '100644' || mode === '100755'
    const relative = path.slice(prefix.length)
    let directory = ''
    const segments = relative.split('/')
    for (const [index, segment] of segments.entries()) {
      const leaf = index === segments.length - 1
      add(directory, segment, leaf ? regular ? 'file' : 'other' : 'directory')
      directory = directory ? `${directory}/${segment}` : segment
    }
    if (regular) files.set(relative, oid)
  }

  return {
    head,
    async entries(path) { return [...directories.get(path)?.values() ?? []] },
    async text(path, maxBytes) {
      const oid = files.get(path)
      if (!oid) throw new Error('Artifact is missing from the committed snapshot.')
      const size = Number(decoder.decode(git('cat-file', '-s', oid)).trim())
      if (!Number.isSafeInteger(size) || size < 0 || size > maxBytes) throw new Error('Artifact exceeds the read budget.')
      return decoder.decode(git('cat-file', 'blob', oid))
    },
  }
}
