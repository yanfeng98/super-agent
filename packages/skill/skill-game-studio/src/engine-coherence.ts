/** Compare declared Game Studio engine settings with the selected game's files. */
import { isMap, isScalar, parseDocument } from 'yaml'
import type { ArtifactReader } from '../assets/game-studio-review/artifact-scan.mjs'
import { engineName, NATIVE_ENGINES, type EnginePlatform } from './engine-profile.ts'
import { openReviewedGameHead, optionalGameText } from './reviewed-game-tree.ts'
import { referencePath } from './registry-references.ts'

const CHECKS = ['engine', 'version.project', 'version.reference', 'version.pin-evidence', 'version.installed', 'godot.rendering',
  'godot.physics', 'godot.export', 'commands.build', 'commands.test'] as const
type Check = typeof CHECKS[number]
type Result = 'MATCH' | 'DIFFERS' | 'NOT CHECKED'
type Finding = { id: Check; result: Result; detail: string }

const BUNDLERS = ['vite', 'webpack', 'parcel', '@parcel/core', 'rollup', 'esbuild']
const RENDERERS = new Map([
  ['compatibility', 'gl_compatibility'], ['gl compatibility', 'gl_compatibility'], ['gl_compatibility', 'gl_compatibility'],
  ['forward+', 'forward_plus'], ['forward plus', 'forward_plus'], ['forward_plus', 'forward_plus'], ['mobile', 'mobile'],
])
const PHYSICS = new Map([
  ['jolt', 'jolt'], ['jolt physics', 'jolt'], ['godotphysics3d', 'godotphysics3d'],
  ['godot physics 3d', 'godotphysics3d'], ['godotphysics 3d', 'godotphysics3d'],
])

function scalar(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value !== 'string') return undefined
  const cooked = value.trim()
  if (cooked && cooked.length <= 512 && !/[\p{Cc}\p{Cf}]/u.test(cooked)) return cooked
}

function series(value: string | undefined, engine: string) {
  const version = /(?:^|[^\d])(\d+)\.(\d+)(?!\d)/u.exec(value ?? '')
  const major = version?.[1]
  const minor = version?.[2]
  if (major === undefined || minor === undefined) return undefined
  return `${engine === 'unity' && major === '6000' ? '6' : major}.${minor}`
}

function ini(content: string | undefined) {
  const fields = new Map<string, string>()
  let section = ''
  for (const line of (content ?? '').split(/\r?\n/u)) {
    const header = /^\s*\[([^\]]+)\]\s*(?:;.*)?$/u.exec(line)
    const headerName = header?.[1]
    if (headerName !== undefined) section = headerName
    else {
      const assignment = /^\s*([\w./]+)\s*=\s*(.*?)\s*$/u.exec(line)
      const key = assignment?.[1]
      const value = assignment?.[2]
      if (key !== undefined && value !== undefined) fields.set(`${section}:${key}`, value.replace(/^"([^"]*)"$/u, '$1'))
    }
  }
  return fields
}

function commandWords(command: string | undefined) {
  if (!command || /[;&|<>$\x60]/u.test(command)) return []
  const tokens = command.match(/"[^"]*"|'[^']*'|[^\s"']+/gu) ?? []
  return tokens.map(token => token.replace(/^(['"])(.*)\1$/u, '$2'))
}

interface ObservationOptions {
  platform: EnginePlatform
  installedVersion?: string
}

/**
 * Compare the declared engine and relevant project artifacts using a scoped reader.
 * @param tree - Active game directory or committed snapshot.
 * @param options - Executor OS and optional independently obtained version evidence.
 * @returns Individual comparisons with their evidence state.
 */
export async function inspectEngineCoherence(tree: ArtifactReader, options: ObservationOptions): Promise<Finding[]> {
  const findings: Finding[] = []
  const note = (id: Check, result: Result, detail: string) => findings.push({ id, result, detail })
  const read = (path: string, limit?: number) => optionalGameText(tree, path, limit)
  const readJson = async (path: string, limit?: number) => {
    const text = await read(path, limit)
    if (text === undefined) return undefined
    let decoded: unknown
    try {
      decoded = JSON.parse(text)
    } catch (error: unknown) {
      // SyntaxError: report the invalid document without returning its contents.
      void error
    }
    if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) return decoded as Record<string, unknown>
    throw new Error(path + ' must contain a valid JSON object.')
  }

  const shared = await read('project.yaml')
  if (shared === undefined) return [{ id: 'engine', result: 'NOT CHECKED', detail: 'project.yaml is unavailable.' }]
  const yaml = parseDocument(shared, { logLevel: 'silent' })
  if (yaml.errors.length || yaml.warnings.length || !isMap(yaml.contents)) {
    return [{ id: 'engine', result: 'DIFFERS', detail: 'project.yaml must contain a valid settings map.' }]
  }
  function get(...path: string[]) {
    const node = yaml.getIn(path, true)
    return isScalar(node) ? scalar(node.value) : undefined
  }
  const family = engineName(get('engine', 'name'))
  if (family === undefined) {
    return [{ id: 'engine', result: 'NOT CHECKED', detail: 'project.yaml has no supported engine name.' }]
  }
  if (!NATIVE_ENGINES.has(family)) {
    return [
      { id: 'engine', result: 'MATCH', detail: 'project.yaml declares ' + family + ' (tier B).' },
      { id: 'version.project', result: 'NOT CHECKED',
        detail: 'No automated project-file check for ' + family + '; read the version from the project\'s own files and record it in project.yaml.' },
      { id: 'commands.build', result: 'NOT CHECKED',
        detail: 'No native build command; record commands.build in project.yaml from game-studio-implementation.' },
      { id: 'commands.test', result: 'NOT CHECKED',
        detail: 'No native test command; record commands.test in project.yaml from game-studio-implementation.' },
    ]
  }
  const engine = family.toLowerCase()
  note('engine', 'MATCH', 'project.yaml declares ' + engine + '.')
  const version = get('engine', 'version')
  function compareVersion(id: Check, seen: unknown, evidence: string) {
    const observed = scalar(seen)
    const wantedSeries = series(version, engine)
    const actualSeries = series(observed, engine)
    if (!wantedSeries || !actualSeries) {
      note(id, 'NOT CHECKED', !wantedSeries ? 'Set engine.version to a release series in project.yaml.' : 'No numeric version in ' + evidence + '.')
    } else {
      note(id, wantedSeries === actualSeries ? 'MATCH' : 'DIFFERS',
        'engine.version ' + JSON.stringify(version) + ' compared with ' + JSON.stringify(observed) + ' in ' + evidence + '.')
    }
  }
  const cmd = (action: string) => get('commands', action, options.platform) ??
    get('commands', action, 'default') ?? get('commands', action)
  const build = commandWords(cmd('build'))
  const test = commandWords(cmd('test'))

  const versionDoc = 'docs/engine-reference/' + engine + '/VERSION.md'
  const pinned = await read(versionDoc)
  const pin = /^\|\s*\*\*Engine Version\*\*\s*\|\s*([^|\n]+)/mu.exec(pinned ?? '')?.[1]
  const pinProbe = /^\|\s*\*\*Installed at pin time\*\*\s*\|\s*([^|\n]+)/mu.exec(pinned ?? '')?.[1]
  if (engine !== 'web') compareVersion('version.reference', pin, versionDoc)
  const pinnedProbe = scalar(pinProbe)
  if (!pinnedProbe || /^PER PROJECT|NOT DETERMINED/iu.test(pinnedProbe)) {
    note('version.pin-evidence', 'NOT CHECKED', 'No observed installation version recorded at pin time.')
  } else if (series(pinnedProbe, engine)) {
    note('version.pin-evidence', 'MATCH', versionDoc + ' records the installed version ' + JSON.stringify(pinnedProbe) + '.')
  } else note('version.pin-evidence', 'NOT CHECKED', 'The pin-time record has no comparable numeric version.')
  if (options.installedVersion) compareVersion('version.installed', options.installedVersion, 'supplied Executor version output')
  else note('version.installed', 'NOT CHECKED', 'No Executor version result supplied.')

  if (engine === 'godot') {
    const project = ini(await read('project.godot'))
    compareVersion('version.project', project.get('application:config/features'), 'project.godot application config/features')
    const renderer = RENDERERS.get(get('engine', 'rendering')?.toLowerCase() ?? '')
    const actualRenderer = scalar(project.get('rendering:renderer/rendering_method'))
    if (renderer && actualRenderer) note('godot.rendering', renderer === actualRenderer ? 'MATCH' : 'DIFFERS',
      'engine.rendering expects ' + renderer + ' and project.godot sets ' + JSON.stringify(actualRenderer) + '.')
    else note('godot.rendering', 'NOT CHECKED', 'A recognized engine.rendering and explicit project.godot rendering method are required.')

    const physics = PHYSICS.get(get('engine', 'physics')?.toLowerCase() ?? '')
    const actualPhysics = PHYSICS.get(project.get('physics:3d/physics_engine')?.toLowerCase() ?? '')
    if (physics && actualPhysics) note('godot.physics', physics === actualPhysics ? 'MATCH' : 'DIFFERS',
      'engine.physics expects ' + physics + ' and project.godot sets ' + actualPhysics + '.')
    else note('godot.physics', 'NOT CHECKED', 'A recognized engine.physics and explicit 3D physics setting are required.')

    const exporting = build.findIndex(part => /^--export-(?:debug|release|pack)$/u.test(part))
    const pathFlag = build.indexOf('--path')
    const preset = exporting >= 0 && build[exporting + 1]
    if (preset && (pathFlag < 0 || build[pathFlag + 1] === '.')) {
      const presets = ini(await read('export_presets.cfg'))
      const known = [...presets].some(([key, value]) => /^preset\.\d+:name$/u.test(key) && value === preset)
      note('godot.export', known ? 'MATCH' : 'DIFFERS', 'commands.build preset ' + JSON.stringify(preset) +
        (known ? ' is present in export_presets.cfg.' : ' is missing from export_presets.cfg.'))
    } else note('godot.export', 'NOT CHECKED', 'No literal export preset for this game directory was declared.')
  } else if (engine === 'unity') {
    const settings = await read('ProjectSettings/ProjectVersion.txt')
    compareVersion('version.project', /^\s*m_EditorVersion:\s*([^\r\n]+)/mu.exec(settings ?? '')?.[1], 'ProjectSettings/ProjectVersion.txt')
  } else if (engine === 'unreal') {
    const projects = (await tree.entries('')).filter(entry => entry.type === 'file' && /^[\p{L}\p{N} ._-]+\.uproject$/u.test(entry.name))
    const project = projects.length === 1 ? projects[0] : undefined
    if (project === undefined) note('version.project', 'NOT CHECKED', 'A unique .uproject descriptor is required.')
    else {
      const filename = project.name
      const association = scalar((await readJson(filename))?.EngineAssociation)
      compareVersion('version.project', /^\d+\.\d+(?:\.\d+)?$/u.test(association ?? '') ? association : undefined, filename + ' EngineAssociation')
    }
  } else {
    const manifest = await readJson('package.json')
    const scripts = manifest?.scripts as Record<string, unknown> | undefined
    const dependencies = { ...manifest?.dependencies as object, ...manifest?.devDependencies as object }
    const declared = BUNDLERS.filter(bundler => Object.hasOwn(dependencies, bundler))
    const direct = commandWords(scalar(scripts?.build))[0]
    const bundler = direct && declared.includes(direct) ? direct : declared.length === 1 ? declared[0] : undefined
    if (!bundler) note('version.project', 'NOT CHECKED', 'Could not identify one declared Web bundler.')
    else {
      const lockName = (await tree.entries('')).some(item => item.name === 'npm-shrinkwrap.json') ? 'npm-shrinkwrap.json' : 'package-lock.json'
      const lock = await readJson(lockName, 2 * 1024 * 1024)
      const packages = lock?.packages as Record<string, { version?: unknown }> | undefined
      compareVersion('version.project', packages?.['node_modules/' + bundler]?.version, lockName + ' for ' + bundler)
      if (bundler === 'vite') compareVersion('version.reference', /^\|\s*\x60vite\x60\s*\|\s*([^|\n]+)/mu.exec(pinned ?? '')?.[1], versionDoc)
    }
    for (const [id, words] of [['commands.build', build], ['commands.test', test]] as const) {
      const name = words[0] === 'npm' && (words[1] === 'run' || words[1] === 'run-script') ? words[2]
        : words[0] === 'npm' && words[1] === 'test' ? 'test' : undefined
      if (name) note(id, typeof scripts?.[name] === 'string' ? 'MATCH' : 'DIFFERS',
        'package.json scripts.' + name + (typeof scripts?.[name] === 'string' ? ' exists.' : ' is missing.'))
    }
  }

  const resource = test.find(word => /^res:\/\/[^/].*\.(?:gd|cs)$/u.test(word))
  const literal = resource?.slice('res://'.length)
  if (engine === 'godot' && literal && referencePath(literal) === literal) {
    const runner = await read(literal, 512 * 1024)
    note('commands.test', runner === undefined ? 'DIFFERS' : 'MATCH',
      'commands.test runner ' + JSON.stringify(literal) + (runner === undefined ? ' is missing.' : ' exists.'))
  }
  for (const id of ['commands.build', 'commands.test'] as const) {
    if (!findings.some(item => item.id === id)) note(id, 'NOT CHECKED', 'No supported literal script or runner was checked.')
  }
  return findings
}

/**
 * Format comparisons for the DSH tool and portable Superagent command.
 * @param findings - Scoped comparison results.
 * @returns Human-readable evidence with explicit unobserved checks.
 */
export function formatEngineCoherence(findings: readonly Finding[]): string {
  return ['Game Studio project coherence', ...findings.map(item => '[' + item.result + '] ' + item.id + ' — ' + item.detail)].join('\n')
}

/**
 * Check only the selected immutable game commit. Explicit requirements define failure.
 * @param options - Game directory, reviewed commit and selected checks.
 * @returns The marked check report.
 */
export async function checkCommittedEngineCoherence(options: {
  cwd: string
  head?: string
  platform: EnginePlatform
  requireMatch?: string[]
}): Promise<string> {
  const tree = await openReviewedGameHead(options.cwd, options.head)
  const findings = await inspectEngineCoherence(tree, options)
  const report = formatEngineCoherence(findings)
  const required = new Set(options.requireMatch)
  for (const id of required) {
    if (id === 'version.installed' || !CHECKS.some(field => field === id)) throw new Error('Unknown coherence requirement: ' + id)
    const matches = findings.filter(item => item.id === id)
    if (!matches.length || matches.some(item => item.result !== 'MATCH')) {
      throw new Error('Required coherence check did not pass: ' + id + '\n' + report)
    }
  }
  const fields = [...required].join(',')
  return 'GAME_STUDIO_COHERENCE_OK head=' + tree.head + (fields ? ' required=' + fields : ' observations-only') + '\n' + report
}
