/** Resolve configured engine values and inspect their workspace paths without executing commands. */
const ACTIONS = ['run', 'build', 'test', 'smoke'] as const
type Action = typeof ACTIONS[number]
const BUDGETS = ['target_framerate', 'frame_budget_ms', 'draw_call_limit', 'memory_ceiling_mb'] as const
type Budget = typeof BUDGETS[number]
/** Engine families a Game Studio project can record; tier A has native commands and coherence. */
export type Engine = 'Godot' | 'Unity' | 'Unreal' | 'Web' | 'Ebitengine' | 'Bevy' | 'Defold' | 'LÖVE' | 'pygame' | 'Roblox'

/** Operating systems supported by the project's command map. */
export type EnginePlatform = 'linux' | 'windows' | 'macos'

interface Fact {
  value: string
  source: string
}

/** Engine and workspace metadata resolved from shared configuration and legacy text. */
export interface EnginePreferences {
  name: Engine | undefined
  source: string
  version?: Fact
  language?: Fact
  codeRoot: unknown
  testRoot: unknown
  commands: Record<Action, unknown>
  input?: { methods: string[]; primary: string | undefined; source: string }
  budgets: Record<Budget, unknown>
  specialists?: { source: string; code: unknown; shader: unknown; ui: unknown; additional: unknown }
}

const LEGACY = '.claude/docs/technical-preferences.md'
const SHARED = 'project.yaml'
const DENIED = new Set(['.claude', '.git', 'production', 'design', 'docs', 'studio-tests', 'prototypes'])
const ENGINE_ROLES = new Set([
  'lead-programmer', 'godot-specialist', 'godot-gdscript-specialist', 'godot-csharp-specialist',
  'godot-shader-specialist', 'godot-gdextension-specialist', 'unity-specialist', 'unity-shader-specialist',
  'unity-ui-specialist', 'unity-addressables-specialist', 'unity-dots-specialist', 'unreal-specialist',
  'ue-umg-specialist', 'ue-gas-specialist', 'ue-blueprint-specialist', 'ue-replication-specialist',
])
const ENGINE_LENSES: Record<Engine, { shader: string; ui: string; additional: string[] }> = {
  Godot: { shader: 'godot-shader-specialist', ui: 'godot-specialist', additional: ['godot-gdextension-specialist'] },
  Unity: { shader: 'unity-shader-specialist', ui: 'unity-ui-specialist', additional: ['unity-addressables-specialist', 'unity-dots-specialist'] },
  Unreal: { shader: 'unreal-specialist', ui: 'ue-umg-specialist', additional: ['ue-gas-specialist', 'ue-blueprint-specialist', 'ue-replication-specialist'] },
  Web: { shader: 'lead-programmer', ui: 'lead-programmer', additional: [] },
  Ebitengine: { shader: 'lead-programmer', ui: 'lead-programmer', additional: [] },
  Bevy: { shader: 'lead-programmer', ui: 'lead-programmer', additional: [] },
  Defold: { shader: 'lead-programmer', ui: 'lead-programmer', additional: [] },
  'LÖVE': { shader: 'lead-programmer', ui: 'lead-programmer', additional: [] },
  pygame: { shader: 'lead-programmer', ui: 'lead-programmer', additional: [] },
  Roblox: { shader: 'lead-programmer', ui: 'lead-programmer', additional: [] },
}

/** Engines with a native profile, commands and coherence check; the rest are tier B. */
export const NATIVE_ENGINES: ReadonlySet<Engine> = new Set(['Godot', 'Unity', 'Unreal', 'Web'])
const PROFILES = {
  Godot: {
    code: 'src', test: 'tests', assets: 'assets', primary: 'godot-specialist',
    commands: {
      run: 'godot --path . --windowed --resolution 1280x720',
      test: 'godot --headless -s -d --remote-debug tcp://127.0.0.1:0 res://addons/gdUnit4/bin/GdUnitCmdTool.gd -a res://tests --ignoreHeadlessMode',
      smoke: 'godot --headless --quit-after 5',
    },
  },
  Unity: { code: 'Assets', test: 'Assets/Tests', assets: 'Assets', primary: 'unity-specialist', commands: {} },
  Unreal: { code: 'Source', test: undefined, assets: 'Content', primary: 'unreal-specialist', commands: {} },
  Web: {
    code: 'src', test: 'tests', assets: 'assets', primary: 'lead-programmer',
    commands: { run: 'npm run dev', build: 'npm run build', test: 'npm test', smoke: 'npm run smoke' },
  },
  // Tier B: detected and recorded, with no native commands or coherence check. The implementation kit
  // supplies the recipes; the project records the commands it actually runs.
  Ebitengine: { code: undefined, test: undefined, assets: undefined, primary: 'lead-programmer', commands: {} },
  Bevy: { code: undefined, test: undefined, assets: undefined, primary: 'lead-programmer', commands: {} },
  Defold: { code: undefined, test: undefined, assets: undefined, primary: 'lead-programmer', commands: {} },
  'LÖVE': { code: undefined, test: undefined, assets: undefined, primary: 'lead-programmer', commands: {} },
  pygame: { code: undefined, test: undefined, assets: undefined, primary: 'lead-programmer', commands: {} },
  Roblox: { code: undefined, test: undefined, assets: undefined, primary: 'lead-programmer', commands: {} },
} satisfies Record<Engine, {
  code: string | undefined
  test: string | undefined
  assets: string | undefined
  primary: string
  commands: Partial<Record<Action, string>>
}>

function plain(value: unknown, max = 96): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (trimmed && trimmed.length <= max && !/^\[.*\]$/u.test(trimmed) && !/[\p{Cc}\p{Cf}]/u.test(trimmed)) return trimmed
}

function inputMethods(get: (key: string) => unknown, legacyMethods: string | undefined, legacyPrimary: string | undefined) {
  const platform = get('platform')
  if (!(platform instanceof Map) || !platform.size) {
    return legacyMethods ? { methods: [legacyMethods], primary: legacyPrimary, source: LEGACY } : undefined
  }
  const platformFacts = platform as ReadonlyMap<unknown, unknown>
  const targets = platformFacts.get('targets')
  const methods = new Set<string>()
  if (Array.isArray(targets) && targets.some(target => /^(?:pc|web)$/iu.test(plain(target) ?? ''))) methods.add('keyboard/mouse')
  if (/^(?:full|partial)$/iu.test(plain(platformFacts.get('gamepad_support')) ?? '')) methods.add('gamepad')
  if (/^(?:full|partial)$/iu.test(plain(platformFacts.get('touch_support')) ?? '')) methods.add('touch')
  const primary = plain(platformFacts.get('primary_input'))
  if (primary) {
    const name = primary.toLowerCase()
    const key = name.replace(/\s+/gu, '')
    if (KEYBOARD_MOUSE.test(key)) {
      methods.add('keyboard/mouse')
    } else if (/^(?:gamepad|controller|gamecontroller|joypad)$/u.test(key)) {
      methods.add('gamepad')
    } else if (/^(?:touch|touchscreen)$/u.test(key)) {
      methods.add('touch')
    } else {
      methods.add(name)
    }
  }
  return { methods: [...methods], primary, source: SHARED }
}

const KEYBOARD_MOUSE = new RegExp('^(?:keyboard|mouse|keyboard[\\/+&-]mouse|mouse[\\/+&]keyboard|keyboardandmouse|'
  + 'mouseandkeyboard|kbm|kb[\\/+]m|m\\+kb|mkb)$', 'u')

/**
 * Map a configured engine name to its family.
 * @param value - Value read from project.yaml or the legacy preferences file.
 * @returns The canonical family, or undefined for an unsupported name.
 */
export function engineName(value: unknown): Engine | undefined {
  switch (plain(value)?.toLowerCase()) {
    case 'godot': return 'Godot'
    case 'unity': return 'Unity'
    case 'unreal':
    case 'unreal engine': return 'Unreal'
    case 'web':
    case 'three.js':
    case 'threejs':
    case 'phaser':
    case 'pixi':
    case 'pixi.js': return 'Web'
    case 'ebitengine': return 'Ebitengine'
    case 'bevy': return 'Bevy'
    case 'defold': return 'Defold'
    case 'love':
    case 'löve':
    case 'love2d': return 'LÖVE'
    case 'pygame':
    case 'pygame-ce': return 'pygame'
    case 'roblox': return 'Roblox'
    default: return undefined
  }
}

/**
 * Map shared YAML and legacy engine values to native Studio metadata.
 * @param get - Read one dotted key from the parsed shared YAML map.
 * @param legacy - Optional technical preferences markdown.
 * @returns Values and where each one came from for engine inspection.
 */
export function enginePreferences(get: (key: string) => unknown, legacy?: string): EnginePreferences {
  const oldEngine = /^\s*-\s*\*\*Engine\*\*:\s*([^\r\n]+)$/mu.exec(legacy ?? '')?.[1]
  const oldLanguage = /^\s*-\s*\*\*Language\*\*:\s*([^\r\n]+)$/mu.exec(legacy ?? '')?.[1]
  const oldValues = /^(Godot|Unity|Unreal(?: Engine)?|Web|Ebitengine|Bevy|Defold|LÖVE|LOVE|pygame(?:-ce)?|Roblox)(?:\s+(.*))?$/iu.exec(oldEngine?.trim() ?? '')
  const sharedName = engineName(get('engine.name'))
  const legacyName = engineName(oldValues?.[1])
  const name = sharedName ?? legacyName
  const oldValue = (label: string) => {
    const line = (legacy ?? '').split(/\r?\n/u).find(row => row.startsWith(`- **${label}**:`))
    return plain(line?.slice(label.length + 7))
  }
  const oldRoles = {
    code: oldValue('Language/Code Specialist'),
    shader: oldValue('Shader Specialist'),
    ui: oldValue('UI Specialist'),
    additional: oldValue('Additional Specialists'),
  }
  const specialists = get('specialists') instanceof Map ? {
    source: SHARED, code: get('specialists.code'), shader: get('specialists.shader'),
    ui: get('specialists.ui'), additional: get('specialists.additional'),
  } : (!sharedName || legacyName === sharedName) && Object.values(oldRoles).some(Boolean) ? { source: LEGACY, ...oldRoles } : undefined
  function field(key: string, legacyValue: string | undefined): Fact | undefined {
    const local = plain(get('engine.' + key))
    if (local) return { value: local, source: SHARED }
    const old = plain(legacyValue)
    if (old && (!sharedName || !legacyName || sharedName === legacyName)) return { value: old, source: LEGACY }
  }
  const input = inputMethods(get, oldValue('Input Methods'), oldValue('Primary Input'))
  const version = field('version', oldValues?.[2])
  const language = field('language', oldLanguage)
  return {
    name,
    source: sharedName ? SHARED : legacyName ? LEGACY : 'unset',
    ...(version ? { version } : {}), ...(language ? { language } : {}), ...(specialists ? { specialists } : {}),
    ...(input ? { input } : {}),
    budgets: Object.fromEntries(BUDGETS.map(key => [key, get('performance.' + key)])) as Record<Budget, unknown>,
    codeRoot: get('engine.code_root'), testRoot: get('engine.test_root'),
    commands: Object.fromEntries(ACTIONS.map(action => [action, get('commands.' + action)])) as Record<Action, unknown>,
  }
}

type DirectoryEntries = (path: string) => Promise<readonly { name: string; type: string }[]>

function hasOverride(value: unknown) {
  return value != null && value !== '' && !(typeof value === 'string' && /^\s*(?:\[.*\])?\s*$/u.test(value))
}

function gameRoot(value: unknown, kind: string) {
  const path = typeof value === 'string' ? value.trim() : undefined
  if (path === '.') return path
  if (path && path.length <= 240 && path.split('/').every(part =>
    Boolean(part && part !== '.' && part !== '..' && !/[:\\\p{Cc}\p{Cf}]/u.test(part)))) {
    const [topSegment] = path.split('/')
    const top = topSegment?.toLowerCase()
    if (top === undefined) return undefined
    if (!DENIED.has(top) && (kind !== 'code_root' || top !== 'tests')) return path
  }
}

async function directoryExists(path: string, entries: DirectoryEntries): Promise<boolean> {
  if (path === '.') return true
  let parent = ''
  for (const child of path.split('/')) {
    if (!(await entries(parent)).some(entry => entry.name === child && entry.type === 'directory')) return false
    parent = parent ? parent + '/' + child : child
  }
  return true
}

async function defaultCodeRoot(preferences: EnginePreferences, entries: DirectoryEntries) {
  if (preferences.name) return PROFILES[preferences.name].code
  const candidates = (await entries('')).filter(entry => entry.type === 'directory' && ['src', 'Assets', 'Source'].includes(entry.name))
  if (candidates.length === 1) return candidates[0]?.name
}

/**
 * Resolve the same existing code root used by the engine view.
 * @param preferences - Resolved engine and optional explicit code-root setting.
 * @param entries - Scoped directory listing adapter.
 * @returns The actual game-relative folder or undefined if evidence is insufficient.
 */
export async function resolveEngineCodeRoot(preferences: EnginePreferences, entries: DirectoryEntries): Promise<string | undefined> {
  const path = hasOverride(preferences.codeRoot) ? gameRoot(preferences.codeRoot, 'code_root')
    : await defaultCodeRoot(preferences, entries)
  if (path && await directoryExists(path, entries)) return path
}

/**
 * Explain existing engine directories and command precedence in the selected worktree.
 * @param preferences - Shared engine preferences with legacy fallback.
 * @param platform - OS of the Executor that would run a command.
 * @param entries - Contained, case-preserving directory listing adapter.
 * @returns Read-only report for engine, verification, and review workflows.
 */
export async function inspectEnginePreferences(preferences: EnginePreferences, platform: EnginePlatform,
  entries: (path: string) => Promise<readonly { name: string; type: string }[]>): Promise<string> {
  const profile = preferences.name ? PROFILES[preferences.name] : undefined
  const format = (key: string, fact: Fact | undefined) => fact
    ? `${key}: ${JSON.stringify(fact.value)} (${fact.source})` : `${key}: unset`
  const read = new Map<string, Promise<readonly { name: string; type: string }[]>>()
  function list(path: string) {
    let known = read.get(path)
    if (!known) {
      known = entries(path)
      read.set(path, known)
    }
    return known
  }
  const exists = (path: string) => directoryExists(path, list)
  async function root(key: string, override: unknown, fallback: string | undefined): Promise<string> {
    if (hasOverride(override)) {
      const path = gameRoot(override, key)
      if (!path) return 'engine.' + key + ': invalid (project.yaml; use a game-relative folder)'
      return await exists(path) ? format('engine.' + key, { value: path, source: SHARED })
        : 'engine.' + key + ': invalid (project.yaml; directory absent, linked, or case differs)'
    }
    if (!fallback) return `engine.${key}: unresolved`
    return await exists(fallback) ? format('engine.' + key, { value: fallback, source: profile ? 'engine defaults' : 'workspace directories' })
      : `engine.${key}: ${JSON.stringify(fallback)} (engine defaults; directory unavailable)`
  }

  const codeDefault = await defaultCodeRoot(preferences, list)
  let testDefault = profile?.test
  if (preferences.name === 'Unreal' && preferences.testRoot == null && await exists('Source')) {
    const modules = []
    for (const { name, type } of (await list('Source')).slice(0, 64)) {
      if (type !== 'directory' || !/^[a-zA-Z0-9_-]+$/u.test(name)) continue
      if ((await list(`Source/${name}`)).some(item => item.type === 'file' && item.name === `${name}.Build.cs`)) modules.push(name)
    }
    if (modules.length === 1) testDefault = `Source/${modules[0]}/Private/Tests`
  }

  const code = profile?.primary === 'godot-specialist' && preferences.language
    ? /^(?:c#|csharp|c\s*sharp|\.net)$/iu.test(preferences.language.value) ? 'godot-csharp-specialist'
      : /^gdscript$/iu.test(preferences.language.value) ? 'godot-gdscript-specialist' : profile.primary
    : profile?.primary
  function preset(value: unknown): string | undefined {
    const role = plain(value)?.replace(/^`|`$/gu, '').replace(/^game-studio-/u, '')
    if (role && ENGINE_ROLES.has(role)) return 'game-studio-' + role
  }
  const lenses = preferences.name ? ENGINE_LENSES[preferences.name] : undefined
  const chosen = preferences.specialists ?? (lenses && { source: 'engine defaults', ...lenses, code })
  const extras = chosen?.additional
  const extraPresets = [...new Set((Array.isArray(extras) ? extras : typeof extras === 'string' ? extras.split(',') : [])
    .map(preset).filter(Boolean))]
  const roles = chosen ? [
    `specialists.code: ${preset(chosen.code) ?? 'unset'} (${chosen.source})`,
    `specialists.shader: ${preset(chosen.shader) ?? 'unset'} (${chosen.source})`,
    `specialists.ui: ${preset(chosen.ui) ?? 'unset'} (${chosen.source})`,
    `specialists.additional: ${extraPresets.join(', ') || 'none'} (${chosen.source})`,
  ] : []
  const defaults: Partial<Record<Action, string>> | undefined = profile?.commands
  return [
    `Game Studio engine configuration for ${platform}`,
    format('engine.name', preferences.name ? { value: preferences.name, source: preferences.source } : undefined),
    ...(preferences.name && !NATIVE_ENGINES.has(preferences.name)
      ? ['profile: tier B (no native commands or coherence; record commands from game-studio-implementation in project.yaml)']
      : []),
    format('engine.version', preferences.version),
    format('engine.language', preferences.language),
    await root('code_root', preferences.codeRoot, codeDefault),
    await root('test_root', preferences.testRoot, testDefault),
    await root('asset_root', undefined, profile?.assets),
    ...(profile ? [`specialists.primary: game-studio-${profile.primary} (engine defaults)`] : []),
    ...roles,
    ...(preferences.input ? [
      `input_methods: ${preferences.input.methods.join(', ') || 'none'} (${preferences.input.source}; primary: ${preferences.input.primary ?? 'unset'})`,
    ] : ['input_methods: unset']),
    ...BUDGETS.map((key) => {
      const value = preferences.budgets[key]
      const number = typeof value === 'string' && /^\d+(?:\.\d+)?$/u.test(value.trim()) ? Number(value) : value
      if (number === undefined || number === null) return `performance.${key}: unset`
      if (typeof number !== 'number' || !Number.isFinite(number) || number <= 0) return `performance.${key}: invalid (project.yaml; expected a positive number)`
      return `performance.${key}: ${number} (project.yaml)`
    }),
    ...ACTIONS.map((action) => {
      const input = preferences.commands[action]
      const configured = input instanceof Map ? plain(input.get(platform), 512) ?? plain(input.get('default'), 512) : plain(input, 512)
      const source = input instanceof Map ? `project.yaml commands.${action}.${plain(input.get(platform), 512) ? platform : 'default'}` : SHARED
      const value = defaults?.[action]
      return format('commands.' + action, configured ? { value: configured, source } : value ? { value, source: 'engine defaults' } : undefined)
    }),
    'Check the selected worktree, executable and approved scope before running a command.',
  ].join('\n')
}
