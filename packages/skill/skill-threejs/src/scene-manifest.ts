/**
 * Packaged scene library: the manifest that indexes the shipped scene snapshots.
 *
 * The manifest is read and validated against the shipped scene directories while
 * the provider applies, so a copy that disagrees with its manifest fails at load
 * with the offending field or directory named instead of serving a shorter scene
 * list.
 *
 * @module @deepseek-ai/dsh-skill-threejs/src/scene-manifest
 */

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { isSkillName } from '@deepseek-ai/dsh-skill'
import { imageMediaTypeOf, realPathInside } from './scene-images.ts'

/** Packaged router skill directory, whose `references/` guides ship beside it. */
export const ROUTER_SKILL_NAME = 'dsh-threejs'

/** File name of the manifest inside the scene library root. */
const MANIFEST_FILE = 'manifest.json'

/** A pinned upstream commit: the full lowercase SHA the snapshot was taken from. */
const PINNED_COMMIT = /^[0-9a-f]{40}$/u

/** Host names a showcase address may use, because a locally served page is opened in the Sidebar Browser. */
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

/** Toolchain requirement: one package name mapped to the version this scene needs. */
export type SceneToolchain = Readonly<Record<string, string>>

/** One scene snapshot the manifest indexes. */
export interface SceneRow {
  /** Scene id, which is also its catalog entry name and its directory name. */
  readonly id: string
  /** Routing description rendered in the session catalog for this scene's entry. */
  readonly description: string
  /** Upstream repository the snapshot was taken from, as `owner/repository`. */
  readonly upstream: string
  /** Full upstream commit the snapshot is pinned to. */
  readonly commit: string
  /** License file inside the scene directory whose notice travels with the snapshot. */
  readonly license: string
  /** Preview image inside the scene directory, shown as the scene's own picture. */
  readonly preview: string
  /** Command that copies the scene into the workspace, with `<scene>` standing for its base directory. */
  readonly entryCommand: string
  /** Command that installs the toolchain in the workspace copy. */
  readonly installCommand: string
  /** Command that serves the scene's showcase. */
  readonly showcaseCommand: string
  /** Loopback address the showcase serves, opened in the right-Sidebar Browser tab. */
  readonly showcaseUrl: string
  /** Packages the consumer must install in the workspace before the scene runs. */
  readonly toolchain: SceneToolchain
  /** Reference material inside the scene directory, such as reference frames. */
  readonly referenceMaterial: readonly string[]
}

/** Validated scene library. */
export interface SceneManifest {
  /** Scene rows in manifest order, which is also their registration order. */
  readonly scenes: readonly SceneRow[]
}

/** Fields one manifest row may declare; any other field is a manifest defect. */
const ROW_FIELDS: ReadonlySet<string> = new Set([
  'id',
  'description',
  'upstream',
  'commit',
  'license',
  'preview',
  'entryCommand',
  'installCommand',
  'showcaseCommand',
  'showcaseUrl',
  'toolchain',
  'referenceMaterial',
])

/** Top-level fields the manifest document may declare. */
const MANIFEST_FIELDS: ReadonlySet<string> = new Set(['scenes'])

/**
 * Refuse every JSON shape except a string-keyed object.
 * @param value - parsed JSON value being narrowed.
 * @returns whether the value is a record with string keys.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Build the one load-time failure message shape for manifest defects.
 * @param logPrefix - prefix identifying this provider.
 * @param message - what is wrong, naming the offending field, row or directory.
 * @returns the error to throw.
 */
function manifestError(logPrefix: string, message: string): Error {
  return new Error(`${logPrefix}: scene manifest ${message}`)
}

/**
 * Read the scene library manifest and validate it against the shipped directories.
 * @param root - absolute scene library directory holding `manifest.json` and one directory per scene.
 * @param logPrefix - prefix identifying this provider in every failure message.
 * @param reserved - skill names this package already publishes besides the scenes, which a scene id may not reuse.
 * @returns the validated manifest, with rows in declared order.
 * @throws When the manifest is unreadable, malformed, or disagrees with the shipped directories.
 */
export function readSceneManifest(root: string, logPrefix: string, reserved: readonly string[]): SceneManifest {
  const path = join(root, MANIFEST_FILE)
  let raw: string
  try {
    raw = readFileSync(path, 'utf8')
  } catch (error) {
    throw manifestError(logPrefix, `${path} cannot be read: ${String(error)}`)
  }
  let document: unknown
  try {
    document = JSON.parse(raw)
  } catch (error) {
    throw manifestError(logPrefix, `${path} is not valid JSON: ${String(error)}`)
  }
  if (!isRecord(document)) throw manifestError(logPrefix, `${path} must be a JSON object`)
  const record = document
  for (const field of Object.keys(record)) {
    if (!MANIFEST_FIELDS.has(field)) {
      throw manifestError(logPrefix, `${path} declares unknown field ${JSON.stringify(field)}`)
    }
  }
  const declared = record.scenes
  if (!Array.isArray(declared)) throw manifestError(logPrefix, `${path} must declare a "scenes" array`)
  const scenes = declared.map((row: unknown, index) => sceneRowOf(row, index, root, logPrefix))
  const ids = new Set<string>()
  for (const scene of scenes) {
    if (ids.has(scene.id)) throw manifestError(logPrefix, `scene id "${scene.id}" appears more than once`)
    if (reserved.includes(scene.id)) {
      throw manifestError(logPrefix, `scene id "${scene.id}" collides with another entry this package publishes`)
    }
    ids.add(scene.id)
  }
  checkShippedDirectories(root, ids, logPrefix)
  return { scenes }
}

/**
 * Validate one manifest row and the files it names inside the scene library.
 * @param value - the row as parsed from JSON.
 * @param index - zero-based row position, used when the row has no readable id.
 * @param root - absolute scene library directory.
 * @param logPrefix - prefix identifying this provider in every failure message.
 * @returns the validated row.
 * @throws When a field is unknown, missing, malformed, or names a missing path.
 */
function sceneRowOf(value: unknown, index: number, root: string, logPrefix: string): SceneRow {
  if (!isRecord(value)) throw manifestError(logPrefix, `row ${index + 1} must be a JSON object`)
  const row = value
  const id = typeof row.id === 'string' ? row.id : undefined
  const label = id === undefined ? `row ${index + 1}` : `scene "${id}"`
  for (const field of Object.keys(row)) {
    if (!ROW_FIELDS.has(field)) throw manifestError(logPrefix, `${label} declares unknown field ${JSON.stringify(field)}`)
  }
  const sceneId = requiredText(row, 'id', label, logPrefix)
  if (!isSkillName(sceneId)) {
    throw manifestError(logPrefix, `${label} id ${JSON.stringify(sceneId)} is not a kebab-case skill name`)
  }
  const commit = requiredText(row, 'commit', label, logPrefix)
  if (!PINNED_COMMIT.test(commit)) {
    throw manifestError(logPrefix, `${label} field "commit" must be a full lowercase commit SHA, received ${JSON.stringify(commit)}`)
  }
  const directory = join(root, sceneId)
  if (kindOf(directory) !== 'directory') {
    throw manifestError(logPrefix, `${label} names directory ${directory}, which is not shipped`)
  }
  const license = requiredText(row, 'license', label, logPrefix)
  const licensePath = containedPath(directory, license, 'license file', label, logPrefix)
  if (kindOf(licensePath) !== 'file') {
    throw manifestError(logPrefix, `${label} license file ${licensePath} is missing`)
  }
  const preview = previewImageOf(row.preview, directory, label, logPrefix)
  const referenceMaterial = referenceMaterialOf(row.referenceMaterial, label, logPrefix)
  for (const material of referenceMaterial) {
    const materialPath = containedPath(directory, material, 'reference material', label, logPrefix)
    if (kindOf(materialPath) === undefined) {
      throw manifestError(logPrefix, `${label} reference material ${materialPath} is missing`)
    }
  }
  return {
    id: sceneId,
    description: requiredText(row, 'description', label, logPrefix),
    upstream: requiredText(row, 'upstream', label, logPrefix),
    commit,
    license,
    preview,
    entryCommand: requiredText(row, 'entryCommand', label, logPrefix),
    installCommand: requiredText(row, 'installCommand', label, logPrefix),
    showcaseCommand: requiredText(row, 'showcaseCommand', label, logPrefix),
    showcaseUrl: showcaseUrlOf(row.showcaseUrl, label, logPrefix),
    toolchain: toolchainOf(row.toolchain, label, logPrefix),
    referenceMaterial,
  }
}

/**
 * Read one required non-empty string field.
 * @param row - manifest row being validated.
 * @param field - field name to read.
 * @param label - row label used in failure messages.
 * @param logPrefix - prefix identifying this provider in every failure message.
 * @returns the field text.
 * @throws When the field is absent, empty, or not a string.
 */
function requiredText(row: Record<string, unknown>, field: string, label: string, logPrefix: string): string {
  const value = row[field]
  if (typeof value !== 'string' || value.length === 0) {
    throw manifestError(logPrefix, `${label} has no ${JSON.stringify(field)}`)
  }
  return value
}

/**
 * Read an HTTP(S) URL that a loopback host serves.
 * @param text - declared address.
 * @returns whether the address is an HTTP(S) URL on a loopback host.
 */
function isLoopbackHttpUrl(text: string): boolean {
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return false
  }
  return (url.protocol === 'http:' || url.protocol === 'https:') && LOOPBACK_HOSTS.has(url.hostname.toLowerCase())
}

/**
 * Validate the loopback address a scene's showcase serves.
 * @param value - the declared `showcaseUrl` value.
 * @param label - row label used in failure messages.
 * @param logPrefix - prefix identifying this provider in every failure message.
 * @returns the address the scene entry tells the reader to open.
 * @throws When the field is absent, empty, not an HTTP(S) URL, or not a loopback host.
 */
function showcaseUrlOf(value: unknown, label: string, logPrefix: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw manifestError(logPrefix, `${label} has no "showcaseUrl"`)
  }
  if (!isLoopbackHttpUrl(value)) {
    throw manifestError(logPrefix, `${label} "showcaseUrl" must be an http(s) loopback address, received ${JSON.stringify(value)}`)
  }
  return value
}

/**
 * Validate the toolchain requirements of one scene.
 * @param value - the declared `toolchain` value.
 * @param label - row label used in failure messages.
 * @param logPrefix - prefix identifying this provider in every failure message.
 * @returns package names mapped to the version each one must provide.
 * @throws When the mapping is absent, empty, or carries a non-string version.
 */
function toolchainOf(value: unknown, label: string, logPrefix: string): SceneToolchain {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw manifestError(logPrefix, `${label} has no "toolchain" mapping`)
  }
  const entries = Object.entries(value)
  if (entries.length === 0) throw manifestError(logPrefix, `${label} declares an empty "toolchain"`)
  const toolchain: Record<string, string> = {}
  for (const [requirement, version] of entries) {
    if (typeof version !== 'string' || version.length === 0) {
      throw manifestError(logPrefix, `${label} toolchain entry ${JSON.stringify(requirement)} must be a version string`)
    }
    toolchain[requirement] = version
  }
  return toolchain
}

/**
 * Validate the reference material paths of one scene.
 * @param value - the declared `referenceMaterial` value.
 * @param label - row label used in failure messages.
 * @param logPrefix - prefix identifying this provider in every failure message.
 * @returns the declared paths, relative to the scene directory.
 * @throws When the list is absent, empty, or holds a non-string path.
 */
function referenceMaterialOf(value: unknown, label: string, logPrefix: string): readonly string[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw manifestError(logPrefix, `${label} has no "referenceMaterial" list`)
  }
  for (const material of value) {
    if (typeof material !== 'string' || material.length === 0) {
      throw manifestError(logPrefix, `${label} "referenceMaterial" must hold relative paths`)
    }
  }
  return value as readonly string[]
}

/**
 * Resolve a scene-relative path and refuse anything that leaves the scene directory.
 * @param directory - absolute scene directory.
 * @param name - declared relative path.
 * @param what - what the path names, used in failure messages.
 * @param label - row label used in failure messages.
 * @param logPrefix - prefix identifying this provider in every failure message.
 * @returns the absolute path inside the scene directory.
 * @throws When the path is absolute or resolves outside the scene directory.
 */
function containedPath(directory: string, name: string, what: string, label: string, logPrefix: string): string {
  const target = resolve(directory, name)
  const inside = relative(directory, target)
  if (isAbsolute(name) || inside === '' || inside.startsWith('..') || isAbsolute(inside)) {
    throw manifestError(logPrefix, `${label} ${what} ${JSON.stringify(name)} must stay inside the scene directory`)
  }
  return target
}

/**
 * Validate the preview image one scene declares.
 *
 * The preview is what the scene's own picture is drawn from, so it must be a readable image file
 * inside the scene directory: an absent, escaping, directory, missing or non-image value refuses
 * the load instead of leaving the library with a row that cannot be shown.
 * @param value - the declared `preview` value.
 * @param directory - absolute scene directory.
 * @param label - row label used in failure messages.
 * @param logPrefix - prefix identifying this provider in every failure message.
 * @returns the declared scene-relative image path.
 * @throws When the value is absent, empty, absolute, escaping, a directory, missing, or not a browser-supported image.
 */
function previewImageOf(value: unknown, directory: string, label: string, logPrefix: string): string {
  const preview = requiredText({ preview: value }, 'preview', label, logPrefix)
  const path = containedPath(directory, preview, 'preview image', label, logPrefix)
  const kind = kindOf(path)
  if (kind === 'directory') {
    throw manifestError(logPrefix, `${label} preview image ${path} is a directory, not an image file`)
  }
  if (kind === undefined) {
    throw manifestError(logPrefix, `${label} preview image ${path} is missing`)
  }
  if (imageMediaTypeOf(path) === undefined) {
    throw manifestError(logPrefix, `${label} preview image ${path} is not a browser-supported image`)
  }
  if (realPathInside(directory, path) === undefined) {
    throw manifestError(logPrefix, `${label} preview image ${path} resolves outside the scene directory`)
  }
  return preview
}

/**
 * Report what one path is, if it exists.
 * @param path - absolute path to inspect.
 * @returns `'directory'`, `'file'`, or `undefined` when nothing is there.
 */
function kindOf(path: string): 'directory' | 'file' | undefined {
  const stats = statSync(path, { throwIfNoEntry: false })
  if (stats === undefined) return undefined
  return stats.isDirectory() ? 'directory' : 'file'
}

/**
 * Refuse a scene library whose directories and manifest rows disagree.
 * @param root - absolute scene library directory.
 * @param declared - ids the manifest declares.
 * @param logPrefix - prefix identifying this provider in every failure message.
 * @throws When a directory has no row, or the root holds something other than the manifest and scene directories.
 */
function checkShippedDirectories(root: string, declared: ReadonlySet<string>, logPrefix: string): void {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.name === MANIFEST_FILE) continue
    const path = join(root, entry.name)
    if (!entry.isDirectory()) {
      throw manifestError(logPrefix, `${path} is neither the manifest nor a scene directory`)
    }
    if (!declared.has(entry.name)) {
      throw manifestError(logPrefix, `shipped scene directory ${path} has no manifest row`)
    }
  }
}
