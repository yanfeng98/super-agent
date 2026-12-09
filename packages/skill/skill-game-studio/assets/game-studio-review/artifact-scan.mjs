/** Evaluate the packaged Studio catalog against a Session or commit snapshot. */
import catalog from './artifact-catalog.json' with { type: 'json' }

const MAX_TEXT = 256 * 1024
const MAX_DIRECTORY_READS = 512
const MAX_PATTERN_READS = 128

function segmentPattern(segment) {
  return new RegExp('^' + segment.split('*').map(part => part.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')).join('[^/]*') + '$', 'u')
}

function artifactPattern(glob, pattern) {
  const expression = pattern.replaceAll('[[:space:]]', '\\s').replaceAll('[^[]', '[^\\[]')
  // Engine names may come from a native workspace that uses lowercase settings.
  return new RegExp(expression, glob === 'project.yaml' ? 'imu' : 'mu')
}

/** Return a stable key for all steps in the selected catalog route. */
function select(phase, route) {
  if (phase && route) throw new Error('Select one phase or one tier path.')
  const pool = route ? catalog.paths : catalog.phases
  const filter = route || phase
  if (filter && !Object.hasOwn(pool, filter)) {
    throw new Error(`Unknown ${route ? 'path' : 'phase'} "${filter}". Use ${Object.keys(pool).join(', ')}.`)
  }
  return Object.entries(pool).filter(([key]) => !filter || filter === key)
}

/**
 * Scan the trusted catalog using workspace-relative listings and bounded UTF-8 text reads.
 * @param {{entries: Function, text: Function}} reader - Workspace snapshot adapter.
 * @param {{phase?: string, path?: string}} selection - Optional phase or tier path.
 * @returns {Promise<object>} Counts and observations, independent of approval policy.
 */
export async function scanArtifacts(reader, selection = {}) {
  const routes = select(selection.phase, selection.path)
  const directories = new Map()
  const contents = new Map()
  let reads = 0
  let textReads = 0

  async function entries(path) {
    if (!directories.has(path)) {
      if (++reads > MAX_DIRECTORY_READS) throw new Error('Directory scan budget exceeded.')
      directories.set(path, await reader.entries(path))
    }
    return directories.get(path)
  }

  async function text(path) {
    if (!contents.has(path)) {
      if (++textReads > MAX_PATTERN_READS) throw new Error('Content scan budget exceeded.')
      contents.set(path, await reader.text(path, MAX_TEXT))
    }
    return contents.get(path)
  }

  async function matches(glob) {
    let parents = ['']
    const segments = glob.split('/')
    for (const [i, segment] of segments.entries()) {
      const matches = segmentPattern(segment)
      const type = i === segments.length - 1 ? 'file' : 'directory'
      const children = []
      for (const parent of parents) {
        for (const entry of await entries(parent)) {
          if (entry.type !== type || (entry.name.startsWith('.') && !segment.startsWith('.')) || !matches.test(entry.name)) continue
          children.push(parent ? `${parent}/${entry.name}` : entry.name)
        }
      }
      parents = children
      if (!parents.length) break
    }
    return parents.sort()
  }

  async function checkGlob(spec) {
    const files = await matches(spec.glob)
    const min = spec.min_count ?? 1
    if (!files.length) return { status: 'ABSENT', glob: spec.glob, matched: 0, min }
    if (!spec.pattern) return { status: files.length < min ? 'SHORT' : 'PRESENT', glob: spec.glob, matched: files.length, min }
    const pattern = artifactPattern(spec.glob, spec.pattern)
    let hits = 0
    let unreadable = 0
    for (const file of files) {
      try {
        if (pattern.test(await text(file))) ++hits
      } catch {
        ++unreadable
      }
    }
    const status = hits >= min ? 'PRESENT' : unreadable ? 'UNKNOWN' : hits ? 'SHORT' : 'PATTERN_MISS'
    return { status, glob: spec.glob, matched: hits, min }
  }

  async function observe(spec) {
    if (!spec?.glob && !spec?.any_of) return { status: 'NO_CHECK', ...spec?.note && { note: spec.note } }
    if (spec.glob) return checkGlob(spec)
    let uncertainty = false
    for (const option of spec.any_of) {
      let result
      try {
        result = await checkGlob(option)
      } catch {
        uncertainty = true
        continue
      }
      if (result.status === 'PRESENT') return result
      uncertainty ||= result.status === 'UNKNOWN'
    }
    return { status: uncertainty ? 'UNKNOWN' : 'ABSENT', alternatives: spec.any_of.map(option => option.glob) }
  }

  const rows = []
  for (const [route, { steps }] of routes) {
    for (const { artifact, ...step } of steps) {
      let observation
      try {
        observation = await observe(artifact)
      } catch {
        // An unreadable path is neither evidence nor proof of absence.
        observation = { status: 'UNKNOWN', ...artifact?.glob && { glob: artifact.glob } }
      }
      rows.push({ key: `${route}:${step.id}`, ...step, ...observation })
    }
  }
  return { revision: catalog.revision, routeCount: routes.length, noCheck: rows.filter(row => row.status === 'NO_CHECK').length, rows }
}

/**
 * Render bounded metadata and catalog notes without loading artifact bodies into the model.
 * @param {object} report - Artifact observations from scanArtifacts.
 * @returns {string} Ready-to-display text.
 */
export function formatArtifacts(report) {
  const lines = [`Game Studio artifact catalog: ${report.routeCount} route(s), ${report.rows.length} steps, ${report.noCheck} require manual review.`]
  for (const { key, required, repeatable, status, glob, matched, min, alternatives, note } of report.rows) {
    const flags = [required ? 'catalog-required' : 'catalog-optional', ...(repeatable ? ['repeatable'] : [])].join(', ')
    const location = glob ? ` ${glob}${matched === undefined ? '' : ` (${matched}/${min})`}`
      : alternatives ? ` ${alternatives.join(' or ')}` : note ? ` ${note}` : ''
    lines.push(`${key} ${status} [${flags}]${location}`)
  }
  return lines.join('\n')
}
