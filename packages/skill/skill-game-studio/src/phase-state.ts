/** Read and update the canonical and compatibility stage records. */
import { isMap, isScalar, parseDocument } from 'yaml'
import type { ArtifactReader } from '../assets/game-studio-review/artifact-scan.mjs'
import { STAGES } from './project-settings.ts'
import { optionalGameText } from './reviewed-game-tree.ts'

/** Canonical names stored in both stage records. */
export type StageName = typeof STAGES[number]

function stage(value: unknown, file: string): StageName | undefined {
  if (value === undefined) return undefined
  const found = typeof value === 'string' && STAGES.find(name => name.toLowerCase() === value.trim().toLowerCase())
  if (!found) throw new Error('Invalid stage in ' + file + '.')
  return found
}

function settingsDocument(text: string) {
  const yaml = parseDocument(text, { logLevel: 'silent' })
  if (yaml.errors.length || yaml.warnings.length || !isMap(yaml.contents)) {
    throw new Error('project.yaml must be a valid settings map.')
  }
  const project = yaml.get('project', true)
  if (project !== undefined && !isMap(project)) throw new Error('project.yaml must use a project settings map.')
  return yaml
}

/**
 * Read the two stage records inside the scoped game directory.
 * @param tree - Workspace or committed snapshot.
 * @returns Stage and original file bytes as decoded text.
 */
export async function readStageSnapshot(tree: ArtifactReader): Promise<{
  shared: string | undefined
  legacy: string | undefined
  primary: StageName | undefined
  compatibility: StageName | undefined
  stage: StageName
}> {
  const [shared, legacy] = await Promise.all([optionalGameText(tree, 'project.yaml'), optionalGameText(tree, 'production/stage.txt')])
  const yaml = shared === undefined ? undefined : settingsDocument(shared)
  const primary = stage(yaml?.getIn(['project', 'stage']), 'project.yaml')
  const compatibility = stage(legacy, 'production/stage.txt')
  if (primary && compatibility && primary !== compatibility) throw new Error('Stage files disagree in the selected game.')
  return { shared, legacy, primary, compatibility, stage: primary ?? compatibility ?? 'Concept' as const }
}

/**
 * Change only the stage field in valid project YAML.
 * @param original - Existing project settings.
 * @param target - Canonical target stage.
 * @returns Replacement YAML with other text preserved.
 */
export function renderStageYaml(original: string | undefined, target: StageName): string {
  if (original === undefined) return 'schema_version: 1\nproject:\n  stage: ' + target + '\n'
  const yaml = settingsDocument(original)
  const existing = yaml.getIn(['project', 'stage'], true)
  if (isScalar(existing) && existing.range && ['PLAIN', 'QUOTE_SINGLE', 'QUOTE_DOUBLE'].includes(existing.type ?? '')) {
    if (existing.value === target) return original
    const [start, end] = existing.range
    const quote = existing.type === 'QUOTE_SINGLE' ? "'" : existing.type === 'QUOTE_DOUBLE' ? '"' : ''
    return original.slice(0, start) + quote + target + quote + original.slice(end)
  }
  if (existing !== undefined) throw new Error('Use a single-line scalar value for project.stage.')
  const project = yaml.get('project', true)
  const lineEnding = original.includes('\r\n') ? '\r\n' : '\n'
  if (isMap(project)) {
    if (project.flow || !project.range) throw new Error('Add project.stage inside a block-style project map.')
    const offset = project.range[0]
    const lineStart = original.lastIndexOf('\n', offset - 1) + 1
    const indent = original.slice(lineStart, offset)
    if (!/^ +$/u.test(indent)) throw new Error('Use an indented project settings block.')
    return original.slice(0, lineStart) + indent + 'stage: ' + target + lineEnding + original.slice(lineStart)
  }
  if (!isMap(yaml.contents) || yaml.contents.flow) throw new Error('Use block-style project settings before preparing an advance.')
  const documentEnd = /^\.{3}(?:\s|$)/mu.exec(original)?.index ?? original.length
  const prefix = original.slice(0, documentEnd)
  const separator = prefix.endsWith('\n') ? '' : lineEnding
  return prefix + separator + 'project:' + lineEnding + '  stage: ' + target + lineEnding + original.slice(documentEnd)
}
