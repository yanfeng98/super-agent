/** Validate data and report game design and source advisories from Git objects. */
import { execFileSync } from 'node:child_process'

const decoder = new TextDecoder('utf-8', { fatal: true })
const maxAssetBytes = 16 * 1024 * 1024
const advisoryBudget = 16 * 1024 * 1024
const warningLimit = 20
const gitOptions = { maxBuffer: 32 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'] }

function runGit(cwd, args, input) {
  try {
    return execFileSync('git', args, { ...gitOptions, cwd, input })
  } catch (error) {
    throw new Error(`git ${args[0]} failed with ${error.code ?? error.status ?? 'unknown status'}.`)
  }
}

function git(cwd, ...args) {
  return runGit(cwd, args)
}

function paths(data) {
  return decoder.decode(data).split('\0').filter(Boolean)
}

function assetJson(path) {
  return /^(?:assets|Assets|Content)\/(?:[^/]+\/)*[Dd]ata\/./u.test(path) && path.toLowerCase().endsWith('.json')
}

function records(cwd, staged, prefix) {
  const entries = new Map()
  const rows = staged ? git(cwd, 'ls-files', '--stage', '-z') : git(cwd, 'ls-tree', '-r', '-z', '--full-tree', 'HEAD')
  for (const row of paths(rows)) {
    const tab = row.indexOf('\t')
    const path = row.slice(tab + 1)
    if (!path.startsWith(prefix)) continue
    const [mode, middle, last] = row.slice(0, tab).split(' ')
    if (staged && last !== '0') continue
    entries.set(path.slice(prefix.length), { mode, oid: staged ? middle : last })
  }
  return entries
}

function stagedRecords(cwd, prefix) {
  const entries = new Map()
  const rows = paths(git(cwd, 'diff', '--cached', '--no-ext-diff', '--no-renames', '--no-abbrev', '--raw', '-z', '--diff-filter=ACMRTU', '--'))
  for (let index = 0; index < rows.length; index += 2) {
    const [, mode, , oid, status] = rows[index].split(' ')
    const path = rows[index + 1]
    if (!path || !status || !/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u.test(oid)) throw new Error('Git returned an invalid staged object record.')
    if (path.startsWith(prefix)) entries.set(path.slice(prefix.length), status === 'U' ? undefined : { mode, oid })
  }
  return entries
}

function regular(entry) {
  return entry?.mode === '100644' || entry?.mode === '100755'
}

function verifyAsset(cwd, path, entry) {
  const label = JSON.stringify(path)
  if (!entry) throw new Error(`${label} has no resolved staged file. Resolve its index entries first.`)
  if (!regular(entry)) throw new Error(`${label} must be stored as a regular file.`)
  const size = Number(decoder.decode(git(cwd, 'cat-file', '-s', entry.oid)).trim())
  if (!Number.isSafeInteger(size) || size < 0 || size > maxAssetBytes) {
    throw new Error(`${label} exceeds the ${maxAssetBytes}-byte validation budget or has an invalid object size.`)
  }
  const contents = git(cwd, 'cat-file', 'blob', entry.oid)
  try {
    JSON.parse(decoder.decode(contents))
  } catch {
    throw new Error(`${label} is not valid UTF-8 JSON.`)
  }
}

const sourceFile = /\.(?:gd|cs|cpp|cxx|cc|hpp|h|c|py|jsx?|tsx?|rs|java|kt|lua|gdshader|shader|hlsl)$/iu
const gameplayLiteral = /\b(?:damage|health|speed|rate|chance|cost|duration)\s*[:=]\s*-?\d/iu
const unownedTodo = /\b(?:TODO|FIXME|HACK)\b(?![ \t]*\([^()\r\n]+\))/u
const systemGdd = /^design\/gdd\/(?!\b(?:game-concept|systems-index|game-pillars|gameplay-tags|fixture-swap-ledger|entity-registry|sound-bible)\.md$|gdd-cross-review-)[^/]+\.md$/iu
const required = {
  minimal: [],
  standard: [['overview'], ['detailed design', 'detailed rules'], ['edge cases'], ['dependencies'], ['acceptance criteria']],
  full: [['overview'], ['player fantasy'], ['detailed design', 'detailed rules'], ['formulas'], ['edge cases'], ['dependencies'], ['tuning knobs'], ['acceptance criteria']],
}

function inferredCodeRoot(entries) {
  const roots = [
    entries.has('project.godot') ? 'src' : undefined,
    entries.has('ProjectSettings/ProjectVersion.txt') ? 'Assets' : undefined,
    [...entries.keys()].some(path => /^[^/]+\.uproject$/iu.test(path)) ? 'Source' : undefined,
  ].filter(Boolean)
  if (roots.length === 1) return roots[0]
  if (roots.length === 0 && entries.has('package.json')) {
    return [...entries.keys()].some(path => path.startsWith('src/')) ? 'src' : '.'
  }
}

function headingsOf(text) {
  const headings = new Set()
  let fence
  for (const line of text.split(/\r?\n/u)) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line)
    if (marker) {
      if (!fence) fence = marker[1]
      else if (marker[1].startsWith(fence) && !marker[2].trim()) fence = undefined
      continue
    }
    if (fence) continue
    const heading = /^ {0,3}#{1,6}[ \t]+(.+?)\s*#*\s*$/u.exec(line)?.[1]
    if (heading) headings.add(heading.toLowerCase())
  }
  return headings
}

function readAdvisoryBlobs(cwd, entries) {
  if (!entries.size) return { contents: new Map(), skipped: 0 }
  const ids = [...new Set([...entries.values()].map(entry => entry.oid))]
  const list = ids.join('\n') + '\n'
  const metadata = decoder.decode(runGit(cwd, ['cat-file', '--batch-check'], list)).trimEnd().split('\n')
  const requested = []
  let used = 0
  for (const meta of metadata) {
    const [oid, type, amount] = meta.split(' ')
    const size = Number(amount)
    if (type !== 'blob' || !Number.isSafeInteger(size) || size < 0 || used + size > advisoryBudget) continue
    requested.push(oid)
    used += size
  }
  const contents = new Map()
  if (requested.length) {
    const raw = runGit(cwd, ['cat-file', '--batch'], requested.join('\n') + '\n')
    let start = 0
    for (const oid of requested) {
      const end = raw.indexOf(10, start)
      const [actual, type, amount] = raw.subarray(start, end).toString('ascii').split(' ')
      const size = Number(amount)
      if (actual !== oid || type !== 'blob' || !Number.isSafeInteger(size) || size < 0 || end < 0 || raw[end + size + 1] !== 10) {
        throw new Error('Git returned an incomplete advisory blob.')
      }
      // Replacement decoding is enough for text advisories. Valid UTF-8 is enforced separately for data assets.
      contents.set(oid, raw.subarray(end + 1, end + size + 1).toString('utf8'))
      start = end + size + 2
    }
  }
  return { contents, skipped: [...entries.values()].filter(entry => !contents.has(entry.oid)).length }
}

function advise(cwd, selected, entries, { workflow, codeRoot: root }) {
  const source = selected.filter(path => sourceFile.test(path))
  const design = required[workflow].length ? selected.filter(path => systemGdd.test(path)) : []
  const inCodeRoot = root ? source.filter(path => root === '.' || path.startsWith(root + '/')) : []
  let warningCount = 0
  function warn(message) {
    warningCount++
    if (warningCount <= warningLimit) console.log(`Advisory: ${message}`)
  }
  if (!root && source.length) warn('No unambiguous game source root was found. Pass --code-root to enable source checks.')
  const candidates = new Map()
  for (const path of [...design, ...inCodeRoot]) {
    const entry = entries.get(path)
    if (regular(entry)) candidates.set(path, entry)
    else warn(`Skipped ${JSON.stringify(path)} because it is not a resolved regular file.`)
  }

  const { contents, skipped } = readAdvisoryBlobs(cwd, candidates)
  if (skipped) warn(`Skipped ${skipped} files outside the advisory read budget or unavailable as Git blobs.`)
  for (const path of design) {
    const body = contents.get(candidates.get(path)?.oid)
    if (body === undefined) continue
    const found = headingsOf(body)
    const missing = required[workflow].filter(section => !section.some(title => found.has(title))).map(section => section[0])
    if (missing.length) warn(`${JSON.stringify(path)} lacks ${workflow} design headings: ${missing.join(', ')}.`)
  }
  for (const path of inCodeRoot) {
    const body = contents.get(candidates.get(path)?.oid)
    if (body === undefined) continue
    if (gameplayLiteral.test(body)) warn(`${JSON.stringify(path)} may contain a hardcoded gameplay value. Check its data source.`)
    if (unownedTodo.test(body)) warn(`${JSON.stringify(path)} has a TODO, FIXME or HACK without an owner tag.`)
  }
  if (warningCount > warningLimit) console.log(`Game Studio: ${warningCount - warningLimit} additional advisories omitted.`)
}

function check(options) {
  const staged = options.mode === '--staged'
  const cwd = decoder.decode(git(process.cwd(), 'rev-parse', '--show-toplevel')).replace(/\r?\n$/u, '')
  const prefix = decoder.decode(git(process.cwd(), 'rev-parse', '--show-prefix')).replace(/\r?\n$/u, '')
  const tree = records(cwd, staged, prefix)
  const entries = staged ? stagedRecords(cwd, prefix) : tree
  const selected = [...entries.keys()]
  let count = 0
  let failures = 0
  for (const path of selected.filter(assetJson)) {
    count++
    try {
      verifyAsset(cwd, path, entries.get(path))
    } catch (error) {
      failures++
      console.error(error.message)
    }
  }
  const source = staged ? 'the Git index' : 'HEAD'
  if (failures > 0) {
    console.error(`Game Studio: ${failures} of ${count} data assets failed validation in ${source}.`)
    process.exitCode = 1
  } else {
    try {
      advise(cwd, selected, entries, { ...options, codeRoot: options.codeRoot ?? inferredCodeRoot(tree) })
    } catch (error) {
      console.log(`Advisory: Source and design checks were skipped. ${error.message}`)
    }
    console.log(`Game Studio: checked ${count} data assets in ${source}.`)
  }
}

function optionsOf(args) {
  const [mode, ...flags] = args
  if (mode !== '--staged' && mode !== '--head') return
  const options = { mode, workflow: 'standard', codeRoot: undefined }
  const seen = new Set()
  for (let index = 0; index < flags.length; index += 2) {
    const [flag, value] = [flags[index], flags[index + 1]]
    if (!value || seen.has(flag)) return
    seen.add(flag)
    if (flag === '--workflow' && Object.hasOwn(required, value)) options.workflow = value
    else if (flag === '--code-root' && (value === '.' || /^(?:[^/\\:]+\/)*[^/\\:]+$/u.test(value)
      && value.split('/').every(part => part !== '.' && part !== '..'))) options.codeRoot = value
    else return
  }
  return options
}

const options = optionsOf(process.argv.slice(2))
if (!options) {
  console.error('Usage: node check-assets.mjs --staged|--head [--workflow minimal|standard|full] [--code-root relative/path]')
  process.exitCode = 2
} else {
  try {
    check(options)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
