/** Resolve shared and personal Game Studio settings in the active worktree. */
import type { Context } from '@deepseek-ai/cordis'
import { isMap, isScalar, isSeq, parseDocument } from 'yaml'
import { enginePreferences } from './engine-profile.ts'
import type { EnginePreferences } from './engine-profile.ts'
import { workspaceRelativePath } from './workspace-path.ts'

const TIERS = ['minimal', 'standard', 'full'] as const
/** Stage names used in shared YAML and the legacy stage file. */
export const STAGES = ['Concept', 'Systems Design', 'Technical Setup', 'Pre-Production', 'Production', 'Polish', 'Release'] as const
const REVIEW = ['solo', 'lean', 'full'] as const
const DEFAULT_REVIEW = { minimal: 'solo', standard: 'lean', full: 'full' } as const
const STORY_TYPES = ['logic', 'integration', 'visual', 'ui', 'config'] as const
const ASK_DEFAULT = ['scope_changes', 'file_deletions', 'schema_changes']
const MAX_SETTINGS_BYTES = 64 * 1024
const decoder = new TextDecoder('utf-8', { fatal: true })
const safeKey = /^[a-zA-Z0-9_-]{1,80}$/u

/** Supported workflow tiers from the upstream rigor matrix. */
export type WorkflowTier = typeof TIERS[number]

interface Setting<T> {
  readonly value: T
  readonly source: string
}

type KeyMap = Map<string, unknown>
type StoryType = typeof STORY_TYPES[number]
interface FileData {
  value?: string
  note?: string
}

/** Resolved project preferences and the provenance of each value. */
export interface ProjectSettings {
  rigor: Setting<WorkflowTier>
  workflow: Setting<WorkflowTier>
  stage: Setting<typeof STAGES[number]>
  qa: Setting<WorkflowTier>
  density: Setting<string>
  granularity: Setting<string>
  reviewMode: Setting<string>
  teamSize: Setting<string>
  automation: Setting<string>
  alwaysAsk: Setting<readonly string[]>
  testing: Record<StoryType, Setting<boolean | undefined>>
  performance: Setting<string>
  readGuard: Setting<boolean>
  readGuardKb: Setting<number | undefined>
  sessionState: Setting<string>
  updates: Setting<boolean>
  tokenBudget: Setting<number | undefined>
  overrides: ReadonlyMap<string, WorkflowTier>
  edgeCases: boolean
  tuningKnobs: boolean
  artBibleStrict: boolean
  engine: EnginePreferences
  studioSchema: boolean
  notes: string[]
}

/** The bounded inputs used to resolve a project's preferences. */
export interface ProjectSettingFiles {
  shared: FileData
  local: FileData
  review: FileData
  stage: FileData
  technical?: FileData
}

/** Settings that the upstream policy permits in project.local.yaml. */
export const LOCAL_SETTING_NAMES: readonly string[] = [
  'modes.review_mode', 'modes.automation', 'modes.automation_always_ask', 'team.size',
  ...STORY_TYPES.map(type => `testing.strict.${type}`),
  'performance.enforce', 'features.session_state', 'features.token_budget_warn_at',
  'features.read_guard', 'features.read_guard_kb', 'updates.check',
]
const LOCAL_KEYS = new Set(LOCAL_SETTING_NAMES)

function isKeyMap(value: unknown): value is KeyMap {
  return value instanceof Map
}

function at(map: KeyMap, dotted: string): unknown {
  let node: unknown = map
  for (const part of dotted.split('.')) node = isKeyMap(node) ? node.get(part) : undefined
  return node
}

function yamlMap(raw: string | undefined, label: string, notes: string[]): KeyMap {
  if (raw === undefined) return new Map()
  if (!raw.trim()) {
    notes.push(`${label} is empty.`)
    return new Map()
  }
  try {
    const doc = parseDocument(raw, { uniqueKeys: false, logLevel: 'silent' })
    if (doc.errors.length || doc.warnings.length || !isMap(doc.contents)) throw new Error('invalid settings map')

    // Read scalar values directly from the AST. No alias expansion or dynamic tags.
    function apply(node: unknown, map: KeyMap, path: string, depth: number): void {
      if (!isMap(node) || depth > 16) throw new Error('invalid settings depth')
      for (const { key, value } of node.items) {
        if (!isScalar(key) || typeof key.value !== 'string' || !safeKey.test(key.value)) continue
        const name = key.value
        const field = path ? `${path}.${name}` : name
        const prior = map.get(name)
        if (map.has(name)) notes.push(`${label}: repeated ${field}; merged maps and used last scalar value.`)
        if (isMap(value)) {
          const nested: KeyMap = isKeyMap(prior) ? prior : new Map()
          apply(value, nested, field, depth + 1)
          map.set(name, nested)
        } else if (isScalar(value)) {
          map.set(name, value.value)
        } else if (isSeq(value)) {
          map.set(name, value.items.map(item => isScalar(item) ? item.value : undefined))
        } else {
          map.set(name, undefined)
        }
      }
    }

    const result: KeyMap = new Map()
    apply(doc.contents, result, '', 0)
    return result
  } catch {
    notes.push(`${label} could not be read as a settings map.`)
    return new Map()
  }
}

const enumerated = <T extends string>(choices: readonly T[]) => (value: unknown): T | undefined =>
  typeof value === 'string' ? choices.find(choice => choice.toLowerCase() === value.trim().toLowerCase()) : undefined

const boolean = (value: unknown): boolean | undefined => {
  if (value === true || value === 'true') return true
  if (value === false || value === 'false') return false
}

const readSwitch = (value: unknown): boolean | undefined =>
  value === 'on' ? true : value === 'off' ? false : boolean(value)

const positive = (value: unknown): number | undefined => {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/u.test(value))) return undefined
  const n = Number(value)
  if (Number.isSafeInteger(n) && n > 0 && n <= Math.floor(Number.MAX_SAFE_INTEGER / 1024)) return n
}

const askList = (value: unknown): string[] | undefined => {
  if (!Array.isArray(value) || value.length > 32) return undefined
  const items: unknown[] = value
  const strings = items.filter((item): item is string => typeof item === 'string')
  if (strings.length !== items.length || !strings.every(item => safeKey.test(item))) return undefined
  return [...new Set(strings)]
}

/**
 * Resolve Studio preferences using local whitelist, shared values, legacy files and rigor defaults.
 * @param files - Contents scoped to a single game workspace.
 * @returns Validated settings and their source labels.
 */
export function resolveProjectSettings(files: ProjectSettingFiles): ProjectSettings {
  const settingFiles: FileData[] = [files.shared, files.local, files.review, files.stage]
  if (files.technical !== undefined) settingFiles.push(files.technical)
  const notes = settingFiles.flatMap(file => typeof file.note === 'string' ? [file.note] : [])
  const shared = yamlMap(files.shared.value, 'project.yaml', notes)
  const local = yamlMap(files.local.value, 'project.local.yaml', notes)
  if (files.local.value !== undefined && files.shared.value === undefined) notes.push('project.local.yaml has no base project.yaml.')

  function reviewLocal(map: KeyMap, prefix = ''): void {
    for (const [key, value] of map) {
      const field = prefix ? `${prefix}.${key}` : key
      if (field === 'framework' || field === 'schema_version') continue
      if (isKeyMap(value)) reviewLocal(value, field)
      else if (!LOCAL_KEYS.has(field)) notes.push(`project.local.yaml: ignored non-local setting ${field}.`)
    }
  }
  reviewLocal(local)

  function resolve<T>(
    field: string,
    validate: (value: unknown) => T | undefined,
    fallback: Setting<T>,
    legacy?: { value: string | undefined; source: string },
    inheritedShared?: unknown,
  ): Setting<T> {
    const choices = [
      ...(LOCAL_KEYS.has(field) ? [{ value: at(local, field), source: 'project.local.yaml' }] : []),
      { value: at(shared, field), source: 'project.yaml' },
      ...(inheritedShared === undefined ? [] : [{ value: inheritedShared, source: 'project.yaml testing.strict' }]),
      ...(legacy ? [{ ...legacy, value: legacy.value?.trim() }] : []),
    ]
    for (const choice of choices) {
      if (choice.value === undefined || choice.value === null || choice.value === '') continue
      const value = validate(choice.value)
      if (value !== undefined) return { value, source: choice.source }
      notes.push(`${choice.source}: invalid ${field}; tried the next source.`)
    }
    return fallback
  }

  const byDefault = <T>(value: T): Setting<T> => ({ value, source: 'default' })
  const unset = { value: undefined, source: 'unset' }
  const tier = enumerated(TIERS)
  const rigor = resolve('modes.rigor', tier, byDefault<WorkflowTier>('minimal'))
  const derived = <T>(value: T): Setting<T> => ({ value, source: `rigor:${rigor.value}` })
  const workflow = resolve('modes.workflow', tier, derived(rigor.value))
  const qa = resolve('qa.level', tier, derived(rigor.value))
  const stage = resolve('project.stage', enumerated(STAGES), byDefault<typeof STAGES[number]>('Concept'),
    { value: files.stage.value, source: 'production/stage.txt' })
  const legacyStage = enumerated(STAGES)(files.stage.value)
  if (stage.source === 'project.yaml' && legacyStage !== undefined && legacyStage !== stage.value) {
    notes.push('project.stage and production/stage.txt disagree; the shared YAML stage takes precedence.')
  }
  const reviewMode = resolve('modes.review_mode', enumerated(REVIEW), derived(DEFAULT_REVIEW[rigor.value]), { value: files.review.value, source: 'production/review-mode.txt' })
  const testing = Object.fromEntries(STORY_TYPES.map(type => [
    type, resolve(`testing.strict.${type}`, boolean, unset, undefined, boolean(at(shared, 'testing.strict'))),
  ])) as ProjectSettings['testing']
  const overrides = new Map<string, WorkflowTier>()
  const perSystem = at(shared, 'workflow_overrides.system_overrides')
  if (isKeyMap(perSystem)) for (const [system, raw] of perSystem) {
    const value = tier(raw)
    if (value) overrides.set(system, value)
    else notes.push(`project.yaml: invalid workflow for system ${system}; using the project tier.`)
  }
  const flag = (key: string) => resolve(`workflow_overrides.${key}`, boolean, byDefault(false)).value

  const engine = enginePreferences(key => at(shared, key), files.technical?.value)
  return {
    rigor, workflow, qa, stage, reviewMode, testing, overrides, engine,
    studioSchema: at(shared, 'schema_version') === 1 && typeof at(shared, 'framework.version') === 'string',
    notes,
    density: resolve('docs.density', enumerated(['terse', 'balanced', 'thorough']), derived({
      minimal: 'terse', standard: 'balanced', full: 'thorough',
    }[rigor.value])),
    granularity: resolve('modes.story_granularity', enumerated(['coarse', 'balanced', 'fine']), derived({
      minimal: 'coarse', standard: 'balanced', full: 'fine',
    }[rigor.value])),
    teamSize: resolve('team.size', enumerated(['individual', 'small', 'studio']), derived(rigor.value === 'full' ? 'studio' : 'individual')),
    automation: resolve('modes.automation', enumerated(['collaborative', 'guided', 'autonomous']), byDefault('collaborative')),
    alwaysAsk: resolve('modes.automation_always_ask', askList, byDefault(ASK_DEFAULT)),
    performance: resolve('performance.enforce', enumerated(['warn', 'block', 'off']), byDefault('warn')),
    readGuard: resolve('features.read_guard', readSwitch, byDefault(true)),
    readGuardKb: resolve('features.read_guard_kb', positive, unset),
    sessionState: resolve('features.session_state', enumerated(['on', 'off']), byDefault('on')),
    tokenBudget: resolve('features.token_budget_warn_at', positive, unset),
    updates: resolve('updates.check', boolean, byDefault(true)),
    edgeCases: flag('edge_cases'), tuningKnobs: flag('tuning_knobs'), artBibleStrict: flag('art_bible_strict'),
  }
}

/**
 * Read the supported settings sources from the Session's current workspace.
 * @param ctx - Context with the DSH filesystem service.
 * @param cwd - Canonical working directory of the game Session.
 * @param signal - Cancels reads for the caller.
 * @returns Validated settings from this directory.
 */
export async function readProjectSettings(ctx: Context, cwd: string, signal?: AbortSignal): Promise<ProjectSettings> {
  const options = signal ? { cwd, signal } : { cwd }
  async function read(path: string): Promise<FileData> {
    try {
      signal?.throwIfAborted()
      const target = await ctx.fs.resolve(path, options)
      if (workspaceRelativePath(cwd, ctx.fs.processPath(target)) !== path) return { note: `${path} is a linked settings location and was ignored.` }
      const info = await ctx.fs.stat(target, signal)
      if (!info) return {}
      if (info.type !== 'file') return { note: `${path} is not a settings file.` }
      return { value: decoder.decode(await ctx.fs.readBytes(target, signal, MAX_SETTINGS_BYTES)) }
    } catch {
      signal?.throwIfAborted()
      return { note: `${path} could not be read within the settings budget.` }
    }
  }
  const [shared, local, review, stage, technical] = await Promise.all([
    read('project.yaml'), read('project.local.yaml'), read('production/review-mode.txt'), read('production/stage.txt'),
    read('.claude/docs/technical-preferences.md'),
  ])
  return resolveProjectSettings({ shared, local, review, stage, technical })
}
