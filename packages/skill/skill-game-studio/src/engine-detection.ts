/**
 * Detect the game engine from workspace files, and report the version source and support tier that
 * follow from it. Detection is advisory: it names the markers it saw and never replaces the engine
 * decision or the project's recorded settings.
 *
 * @module @deepseek-ai/dsh-skill-game-studio/engine-detection
 */

/** Engine families Game Studio recognizes from workspace files. */
export type EngineFamily =
  | 'godot' | 'unity' | 'unreal' | 'web' | 'ebitengine' | 'bevy' | 'defold' | 'love2d' | 'pygame' | 'roblox'

/** Renderer a Web project's package manifest names. */
export type WebRenderer = 'three' | 'phaser' | 'pixijs' | 'babylon'

/** One engine detected from workspace files. */
export interface EngineDetection {
  /** Engine family the markers identify. */
  readonly family: EngineFamily
  /** Display label for the workspace advisory and the engine view. */
  readonly label: string
  /** The file or dependency that produced the detection. */
  readonly evidence: string
  /** Web renderer named by the package manifest, when the family is `web`. */
  readonly renderer?: WebRenderer
  /** Every Web renderer the manifest names, when more than one is present. */
  readonly renderers?: readonly WebRenderer[]
}

/** Directory entry the detector reads; the path is already contained by the caller. */
export interface DetectionEntry {
  /** Entry name inside its directory. */
  readonly name: string
  /** Entry kind reported by the filesystem. */
  readonly type: string
}

/** Readers the detector needs; both must stay inside the active workspace. */
export interface DetectionReaders {
  /** List one workspace-relative directory. */
  readonly entries: (path: string) => Promise<readonly DetectionEntry[]>
  /** Read one workspace-relative file, bounded by `maxBytes`. */
  readonly text: (path: string, maxBytes: number) => Promise<string>
}

/** Largest file the detector reads; manifests and project files are smaller. */
const MAX_BYTES = 64 * 1024

/** Root Python files inspected for a pygame import. */
const MAX_PYTHON_FILES = 20

/** Display label per engine family. */
export const ENGINE_LABELS: Readonly<Record<EngineFamily, string>> = {
  godot: 'Godot',
  unity: 'Unity',
  unreal: 'Unreal',
  web: 'Web',
  ebitengine: 'Ebitengine',
  bevy: 'Bevy',
  defold: 'Defold',
  love2d: 'LÖVE',
  pygame: 'pygame',
  roblox: 'Roblox',
}

/** Where the engine view says the version comes from, per family. */
export const VERSION_SOURCES: Readonly<Record<EngineFamily, string>> = {
  godot: 'feature tags in project.godot, then the project documentation or `godot --version`',
  unity: 'ProjectSettings/ProjectVersion.txt and Packages/manifest.json or packages-lock.json',
  unreal: 'EngineAssociation in the .uproject, then the project documentation',
  web: 'package.json and the resolved lockfile',
  ebitengine: 'go.mod, go.work and replace directives',
  bevy: 'Cargo.toml and the resolved Cargo.lock',
  defold: 'the editor or bob.jar release the project builds with, and library.defold_min_version',
  love2d: 'conf.lua when declared, then the installed runtime',
  pygame: 'pyproject.toml, requirements or the lockfile, then the active environment',
  roblox: 'current Creator Hub documentation for rolling platform APIs',
}

/**
 * Support tier of one engine family.
 * @param family - Engine family to classify.
 * @returns `A` for a family with native commands and coherence checks, `B` for a detected family whose
 * commands come from the implementation kit.
 */
export function engineTier(family: EngineFamily): 'A' | 'B' {
  return family === 'godot' || family === 'unity' || family === 'unreal' || family === 'web' ? 'A' : 'B'
}

/** Read one file, treating absence and undecodable bytes as no signal. */
async function read(readers: DetectionReaders, path: string): Promise<string | undefined> {
  try {
    return await readers.text(path, MAX_BYTES)
  } catch {
    return undefined
  }
}

/** Dependency names a package manifest declares. */
function manifestDependencies(source: string): Set<string> {
  const names = new Set<string>()
  let parsed: unknown
  try {
    parsed = JSON.parse(source)
  } catch {
    return names
  }
  if (typeof parsed !== 'object' || parsed === null) return names
  for (const section of ['dependencies', 'devDependencies']) {
    const value = (parsed as Record<string, unknown>)[section]
    if (typeof value !== 'object' || value === null) continue
    for (const name of Object.keys(value)) names.add(name)
  }
  return names
}

/** Web renderer a package dependency names, if any. */
function rendererOf(dependency: string): WebRenderer | undefined {
  if (dependency === 'three') return 'three'
  if (dependency === 'phaser') return 'phaser'
  if (dependency === 'pixi.js') return 'pixijs'
  if (dependency === '@babylonjs/core') return 'babylon'
}

/**
 * Detect every engine the workspace root identifies.
 * @param readers - Workspace-contained directory and file readers.
 * @returns Detections in upstream precedence order, each with its evidence; empty when no marker matches.
 */
export async function detectEngines(readers: DetectionReaders): Promise<readonly EngineDetection[]> {
  const root = await readers.entries('')
  const files = new Set(root.filter(entry => entry.type === 'file').map(entry => entry.name))
  const directories = new Set(root.filter(entry => entry.type === 'directory').map(entry => entry.name))
  const detections: EngineDetection[] = []

  if (files.has('project.godot')) detections.push({ family: 'godot', label: ENGINE_LABELS.godot, evidence: 'project.godot' })
  const uproject = [...files].find(name => name.endsWith('.uproject'))
  if (uproject !== undefined) {
    detections.push({ family: 'unreal', label: ENGINE_LABELS.unreal, evidence: uproject })
  } else if (directories.has('Config')) {
    const config = await readers.entries('Config')
    if (config.some(entry => entry.type === 'file' && entry.name === 'DefaultEngine.ini')) {
      detections.push({ family: 'unreal', label: ENGINE_LABELS.unreal, evidence: 'Config/DefaultEngine.ini' })
    }
  }
  if (directories.has('Assets') && directories.has('ProjectSettings')) {
    const version = await read(readers, 'ProjectSettings/ProjectVersion.txt')
    detections.push({
      family: 'unity',
      label: ENGINE_LABELS.unity,
      evidence: version === undefined ? 'Assets/ and ProjectSettings/' : 'Assets/ and ProjectSettings/ProjectVersion.txt',
    })
  }
  const goMod = files.has('go.mod') ? await read(readers, 'go.mod') : undefined
  if (goMod !== undefined && goMod.includes('github.com/hajimehoshi/ebiten/v2')) {
    detections.push({ family: 'ebitengine', label: ENGINE_LABELS.ebitengine, evidence: 'go.mod requires github.com/hajimehoshi/ebiten/v2' })
  }
  const cargo = files.has('Cargo.toml') ? await read(readers, 'Cargo.toml') : undefined
  if (cargo !== undefined && /(?:^|\n)\s*bevy\s*=/u.test(cargo)) {
    detections.push({ family: 'bevy', label: ENGINE_LABELS.bevy, evidence: 'Cargo.toml depends on bevy' })
  }
  if (files.has('package.json')) {
    const manifest = await read(readers, 'package.json')
    if (manifest !== undefined) {
      const dependencies = manifestDependencies(manifest)
      const renderers = [...dependencies].map(rendererOf).filter((renderer): renderer is WebRenderer => renderer !== undefined)
      if (renderers.length > 0) {
        detections.push({
          family: 'web',
          label: ENGINE_LABELS.web,
          evidence: `package.json dependencies: ${[...dependencies].filter(dependency => rendererOf(dependency) !== undefined).join(', ')}`,
          ...(renderers[0] === undefined ? {} : { renderer: renderers[0] }),
          renderers,
        })
      }
    }
  }
  if (files.has('game.project')) detections.push({ family: 'defold', label: ENGINE_LABELS.defold, evidence: 'game.project' })
  const mainLua = files.has('main.lua') ? await read(readers, 'main.lua') : undefined
  if (!files.has('game.project') && (files.has('conf.lua') || mainLua?.includes('love.') === true)) {
    detections.push({ family: 'love2d', label: ENGINE_LABELS.love2d, evidence: files.has('conf.lua') ? 'conf.lua' : 'main.lua calls love.*' })
  }
  const manifest = files.has('pyproject.toml') ? 'pyproject.toml'
    : files.has('requirements.txt') ? 'requirements.txt' : undefined
  const declared = manifest === undefined ? undefined : await read(readers, manifest)
  if (manifest !== undefined && declared?.includes('pygame') === true) {
    detections.push({ family: 'pygame', label: ENGINE_LABELS.pygame, evidence: `pygame in ${manifest}` })
  } else {
    for (const name of [...files].filter(file => file.endsWith('.py')).slice(0, MAX_PYTHON_FILES)) {
      const source = await read(readers, name)
      if (source?.includes('import pygame') === true) {
        detections.push({ family: 'pygame', label: ENGINE_LABELS.pygame, evidence: `${name} imports pygame` })
        break
      }
    }
  }
  const roblox = [...files].find(name => /\.(?:rbxlx?|rbxl)$/u.test(name) || (name.endsWith('.project.json') && name !== 'package.json'))
  if (roblox !== undefined) detections.push({ family: 'roblox', label: ENGINE_LABELS.roblox, evidence: roblox })
  return detections
}

/**
 * Render detections for the engine view and the workspace advisory.
 * @param detections - Detections returned by {@link detectEngines}.
 * @returns A bounded report naming each engine, its evidence, tier and version source.
 */
export function formatEngineDetections(detections: readonly EngineDetection[]): string {
  if (detections.length === 0) {
    return 'Detected engines: none at the workspace root. Choose the engine with game-studio-engine instead of guessing.'
  }
  const lines = ['Detected engines:']
  for (const detection of detections) {
    const renderer = detection.renderers !== undefined && detection.renderers.length > 1
      ? ` (${detection.renderers.join(', ')} declared; prefer the imported one or ask)`
      : detection.renderer !== undefined && detection.family === 'web' ? ` (${detection.renderer})` : ''
    lines.push(`- ${detection.label}${renderer}: ${detection.evidence}; tier ${engineTier(detection.family)}; version source: ${VERSION_SOURCES[detection.family]}`)
  }
  if (detections.length > 1) {
    lines.push('Multiple engines detected. Route by the files the request touches; ask one targeted question when it is still ambiguous.')
  }
  return lines.join('\n')
}
