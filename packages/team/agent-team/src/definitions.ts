/**
 * Loading and validation of named team definitions.
 *
 * Definitions can be edited in Web settings (user scope) or supplied as JSONC files at
 * `$DSH_HOME/teams/{name}/config.json` (user scope) and `<cwd>/.dsh/teams/{name}/config.json`
 * (project scope). Priority is project file > settings definition > user file. A
 * definition seeds members into a Team-enabled tree but never becomes a membership
 * authority: the live session tree remains the only source of membership.
 */

import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { Dirent } from 'node:fs'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import { TeamError } from './error.ts'
import type {
  NamedTeamDefinition,
  TeamConfigDefinition,
  TeamBoundaries,
  TeamDefinitionRoots,
  TeamDefinitionScope,
  TeamMemberSpec,
} from './types.ts'

/** Directory name below a scope root that holds one definition per team. Fixed by the file format. */
const TEAMS_DIRECTORY = 'teams'
/** Project-root directory that contains the `.dsh` configuration tree. Fixed by the file format. */
const PROJECT_CONFIG_DIRECTORY = '.dsh'
/** File name inside one team directory. Fixed by the file format. */
const DEFINITION_FILE = 'config.json'
/** Accepted member keys; `category` and `prompt` are required, `provider` and `model` pair together. */
const MEMBER_KEYS = ['category', 'provider', 'model', 'prompt'] as const
/** Accepted boundary keys; every value is an optional positive safe integer. */
const BOUNDARY_KEYS = [
  'maxMembers',
  'maxParallel',
  'wallClockMs',
  'maxTurnsPerMember',
  'maxMessageBytes',
  'maxUnreadBytes',
] as const
type BoundaryKey = typeof BOUNDARY_KEYS[number]

/** Valid definition names: one or more alphanumeric, dot, underscore or dash characters, starting alphanumeric. */
const DEFINITION_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u

/**
 * Raise a typed failure that names the offending key.
 * @param name - definition name.
 * @param sourcePath - absolute path of the file being loaded.
 * @param key - dotted key path of the invalid value.
 * @param reason - concrete validation failure.
 * @returns never; always throws.
 */
function invalid(name: string, sourcePath: string, key: string, reason: string): never {
  throw new TeamError(`team definition "${name}" at ${sourcePath}: ${key} ${reason}`, 'TEAM_INVALID_DEFINITION')
}

/**
 * Read a Node error code when the error carries one.
 * @param error - thrown value.
 * @returns the error code, or undefined when the value has none.
 */
function errorCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as Record<string, unknown>).code
    return typeof code === 'string' ? code : undefined
  }
  return undefined
}

/**
 * Test whether a directory name can be a definition name without throwing.
 * @param name - candidate directory name.
 * @returns whether the name is safe to use as a path segment.
 */
function isDefinitionName(name: string): boolean {
  return DEFINITION_NAME.test(name)
}

/**
 * Validate a definition name before it is used as a path segment.
 * @param name - caller-supplied definition name.
 * @returns the unchanged name.
 * @throws TEAM_INVALID_DEFINITION when the name could escape a scope root.
 */
export function validateDefinitionName(name: string): string {
  if (!isDefinitionName(name)) {
    throw new TeamError(
      `invalid team definition name ${JSON.stringify(name)}: use letters, digits, '.', '_' or '-' and start with a letter or digit`,
      'TEAM_INVALID_DEFINITION',
    )
  }
  return name
}

/**
 * Remove JSONC comments while preserving string contents and escapes.
 * @param text - raw file text.
 * @returns text with line and block comments replaced by whitespace.
 */
function stripComments(text: string): string {
  let out = ''
  let index = 0
  let inString = false
  let escaped = false
  while (index < text.length) {
    const ch = text.charAt(index)
    if (inString) {
      out += ch
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      index += 1
      continue
    }
    if (ch === '"') {
      inString = true
      out += ch
      index += 1
      continue
    }
    if (ch === '/' && text[index + 1] === '/') {
      index += 2
      while (index < text.length && text[index] !== '\n' && text[index] !== '\r') index += 1
      continue
    }
    if (ch === '/' && text[index + 1] === '*') {
      index += 2
      while (index + 1 < text.length && !(text[index] === '*' && text[index + 1] === '/')) index += 1
      index += 2
      continue
    }
    out += ch
    index += 1
  }
  return out
}

/**
 * Remove trailing commas before closing brackets while preserving string contents.
 * @param text - comment-free JSON text.
 * @returns text that strict JSON.parse accepts.
 */
function stripTrailingCommas(text: string): string {
  let out = ''
  let inString = false
  let escaped = false
  for (let index = 0; index < text.length; index += 1) {
    const ch = text.charAt(index)
    if (inString) {
      out += ch
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') {
      inString = true
      out += ch
      continue
    }
    if (ch === ',') {
      let next = index + 1
      while (next < text.length && /\s/u.test(text.charAt(next))) next += 1
      if (next < text.length && (text.charAt(next) === '}' || text.charAt(next) === ']')) continue
    }
    out += ch
  }
  return out
}

/**
 * Require an object value at a dotted key path.
 * @param value - parsed JSON value.
 * @param key - dotted key path used in diagnostics.
 * @param name - definition name.
 * @param sourcePath - absolute path of the file being loaded.
 * @returns the value as a string-keyed record.
 */
function asRecord(value: unknown, key: string, name: string, sourcePath: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    invalid(name, sourcePath, key, 'must be an object')
  }
  return value as Record<string, unknown>
}

/**
 * Require a non-empty string at a dotted key path.
 * @param value - parsed JSON value.
 * @param key - dotted key path used in diagnostics.
 * @param name - definition name.
 * @param sourcePath - absolute path of the file being loaded.
 * @returns the trimmed string.
 */
function requiredString(value: unknown, key: string, name: string, sourcePath: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    invalid(name, sourcePath, key, 'must be a non-empty string')
  }
  return value.trim()
}

/**
 * Validate the `members` array of a definition.
 * @param value - parsed JSON value at `members`.
 * @param name - definition name.
 * @param sourcePath - absolute path of the file being loaded.
 * @returns validated member seeds in declaration order.
 */
function parseMembers(value: unknown, name: string, sourcePath: string): readonly TeamMemberSpec[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) invalid(name, sourcePath, 'members', 'must be an array')
  return value.map((entry, index) => {
    const key = `members[${index}]`
    const record = asRecord(entry, key, name, sourcePath)
    for (const own of Object.keys(record)) {
      if (!MEMBER_KEYS.includes(own as typeof MEMBER_KEYS[number])) {
        invalid(name, sourcePath, `${key}.${own}`, 'is not a recognized member key')
      }
    }
    const category = requiredString(record.category, `${key}.category`, name, sourcePath)
    const prompt = requiredString(record.prompt, `${key}.prompt`, name, sourcePath)
    const provider = record.provider === undefined
      ? undefined
      : requiredString(record.provider, `${key}.provider`, name, sourcePath)
    const model = record.model === undefined
      ? undefined
      : requiredString(record.model, `${key}.model`, name, sourcePath)
    if (provider !== undefined && model === undefined) {
      invalid(name, sourcePath, `${key}.provider`, 'requires model')
    }
    if (model !== undefined && provider === undefined) {
      invalid(name, sourcePath, `${key}.model`, 'requires provider')
    }
    return {
      category,
      ...provider === undefined ? {} : { provider },
      ...model === undefined ? {} : { model },
      prompt,
    }
  })
}

/**
 * Validate the `boundaries` object of a definition.
 * @param value - parsed JSON value at `boundaries`.
 * @param name - definition name.
 * @param sourcePath - absolute path of the file being loaded.
 * @returns validated boundaries; absent keys stay absent.
 */
function parseBoundaries(value: unknown, name: string, sourcePath: string): TeamBoundaries {
  if (value === undefined) return {}
  const record = asRecord(value, 'boundaries', name, sourcePath)
  for (const own of Object.keys(record)) {
    if (!BOUNDARY_KEYS.includes(own as BoundaryKey)) {
      invalid(name, sourcePath, `boundaries.${own}`, 'is not a recognized boundary key')
    }
  }
  const result: { -readonly [K in keyof TeamBoundaries]?: number } = {}
  for (const key of BOUNDARY_KEYS) {
    const raw = record[key]
    if (raw === undefined) continue
    if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 1) {
      invalid(name, sourcePath, `boundaries.${key}`, 'must be a positive safe integer')
    }
    result[key] = raw
  }
  return result
}

/**
 * Parse and validate one JSONC definition text.
 * @param name - definition name.
 * @param text - raw JSONC file contents.
 * @param sourcePath - absolute path of the file, used in diagnostics.
 * @param scope - scope that supplied the file.
 * @returns the resolved member seeds and boundaries.
 * @throws TEAM_INVALID_DEFINITION naming the offending key, including for malformed JSONC.
 */
export function parseNamedTeamDefinition(
  name: string,
  text: string,
  sourcePath: string,
  scope: TeamDefinitionScope,
): NamedTeamDefinition {
  validateDefinitionName(name)
  let raw: unknown
  try {
    raw = JSON.parse(stripTrailingCommas(stripComments(text)))
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new TeamError(
      `team definition "${name}" at ${sourcePath}: invalid JSONC (${detail})`,
      'TEAM_INVALID_DEFINITION',
      { cause: error },
    )
  }
  const record = asRecord(raw, 'definition', name, sourcePath)
  for (const own of Object.keys(record)) {
    if (own !== 'members' && own !== 'boundaries') {
      invalid(name, sourcePath, own, 'is not a recognized definition key')
    }
  }
  return {
    name,
    scope,
    sourcePath,
    members: parseMembers(record.members, name, sourcePath),
    boundaries: parseBoundaries(record.boundaries, name, sourcePath),
  }
}

/**
 * Read and parse one definition file, treating a missing file as absence.
 * @param path - absolute path of the candidate file.
 * @param name - definition name.
 * @param scope - scope that supplied the candidate.
 * @returns the definition, or undefined when the file does not exist.
 */
async function readDefinitionFile(
  path: string,
  name: string,
  scope: TeamDefinitionScope,
): Promise<NamedTeamDefinition | undefined> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return undefined
    throw new TeamError(
      `team definition "${name}" at ${path}: cannot read (${error instanceof Error ? error.message : String(error)})`,
      'TEAM_INVALID_DEFINITION',
      { cause: error },
    )
  }
  return parseNamedTeamDefinition(name, text, path, scope)
}

/**
 * Resolve the two directories searched for named team definitions.
 * @param cwd - project root for project-scoped definitions; defaults to the process directory.
 * @returns absolute user and project definition roots.
 */
export function definitionRoots(cwd: string = process.cwd()): TeamDefinitionRoots {
  return {
    user: join(resolveDshHome(), TEAMS_DIRECTORY),
    project: join(cwd, PROJECT_CONFIG_DIRECTORY, TEAMS_DIRECTORY),
  }
}

/**
 * Validate settings-provided definitions with the same strict rules as JSONC files.
 * @param specs - definitions from the user's settings document.
 * @param sourcePath - synthetic source path used in diagnostics.
 * @returns validated user-scoped definitions in declaration order.
 * @throws TEAM_INVALID_DEFINITION naming the offending key when any definition is malformed.
 */
export function parseConfigTeamDefinitions(
  specs: readonly TeamConfigDefinition[],
  sourcePath: string,
): NamedTeamDefinition[] {
  return specs.map((spec) => {
    validateDefinitionName(spec.name)
    for (const own of Object.keys(spec)) {
      if (own !== 'name' && own !== 'members' && own !== 'boundaries') {
        invalid(spec.name, sourcePath, own, 'is not a recognized definition key')
      }
    }
    return parseNamedTeamDefinition(
      spec.name,
      JSON.stringify({ members: spec.members, boundaries: spec.boundaries }),
      sourcePath,
      'user',
    )
  })
}

/**
 * Load one named definition, preferring the project scope over the user scope.
 * @param name - definition name.
 * @param roots - absolute scope roots to search.
 * @param configured - validated settings-provided definitions, ranked between project and user files.
 * @returns the winning definition, or undefined when no scope has it.
 * @throws TEAM_INVALID_DEFINITION naming the offending key when the winning file is malformed.
 */
export async function loadNamedTeamDefinition(
  name: string,
  roots: TeamDefinitionRoots,
  configured: readonly NamedTeamDefinition[] = [],
): Promise<NamedTeamDefinition | undefined> {
  validateDefinitionName(name)
  const project = await readDefinitionFile(join(roots.project, name, DEFINITION_FILE), name, 'project')
  if (project !== undefined) return project
  const setting = configured.find(definition => definition.name === name)
  if (setting !== undefined) return setting
  return await readDefinitionFile(join(roots.user, name, DEFINITION_FILE), name, 'user')
}

/**
 * List directory names that may hold a definition.
 * @param directory - scope root to scan.
 * @returns valid definition names in the directory.
 */
async function listDefinitionNames(directory: string): Promise<string[]> {
  let entries: Dirent[]
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return []
    throw new TeamError(
      `cannot list team definitions in ${directory}: ${error instanceof Error ? error.message : String(error)}`,
      'TEAM_INVALID_DEFINITION',
      { cause: error },
    )
  }
  return entries.filter(entry => entry.isDirectory() && isDefinitionName(entry.name)).map(entry => entry.name)
}

/**
 * List all named definitions visible from a project root, with project scope winning duplicates.
 * @param roots - absolute scope roots to scan.
 * @param configured - validated settings-provided definitions, ranked between project and user files.
 * @returns definitions sorted by name.
 * @throws TEAM_INVALID_DEFINITION naming the offending key when any winning file is malformed.
 */
export async function listNamedTeamDefinitions(
  roots: TeamDefinitionRoots,
  configured: readonly NamedTeamDefinition[] = [],
): Promise<NamedTeamDefinition[]> {
  const [userNames, projectNames] = await Promise.all([
    listDefinitionNames(roots.user),
    listDefinitionNames(roots.project),
  ])
  const names = new Set([...userNames, ...projectNames, ...configured.map(definition => definition.name)])
  const loaded = await Promise.all(
    [...names].sort().map(name => loadNamedTeamDefinition(name, roots, configured)),
  )
  return loaded.filter((definition): definition is NamedTeamDefinition => definition !== undefined)
}
