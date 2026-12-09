/** Infer a Game Studio phase from files while keeping the recorded phase visible. */
import type { ArtifactReader } from '../assets/game-studio-review/artifact-scan.mjs'
import { resolveEngineCodeRoot } from './engine-profile.ts'
import type { StageName } from './phase-state.ts'
import type { ProjectSettings } from './project-settings.ts'

const EXCLUDED = new Set(['node_modules', 'vendor', 'thirdparty', 'third_party', 'packages', 'addons', 'plugins',
  'tests', 'test', 'testing', 'bin', 'obj', 'dist', 'build', 'library', 'binaries', 'intermediate', 'design', 'docs',
  'production', 'prototypes', 'studio-tests'])
const SOURCE = /\.(?:gd|gdshader|cs|c|cc|cpp|cxx|h|hh|hpp|js|jsx|mjs|cjs|ts|tsx|py|rs|lua|java|kt|swift|go|dart|wgsl|glsl)$/iu
const MAX_DIRS = 192
const MAX_FILES = 2048

async function sourceCount(tree: ArtifactReader, codeRoot: string, signal: AbortSignal) {
  const queue = [codeRoot === '.' ? '' : codeRoot]
  let count = 0
  for (const directory of queue) {
    signal.throwIfAborted()
    for (const entry of await tree.entries(directory)) {
      const name = entry.name
      if (!name || name.startsWith('.') || /[/\\:\p{Cc}\p{Cf}]/u.test(name)) continue
      if (entry.type === 'directory' && !EXCLUDED.has(name.toLowerCase())) {
        if (queue.length >= MAX_DIRS) return { count, complete: false }
        queue.push(directory ? directory + '/' + name : name)
      } else if (entry.type === 'file' && SOURCE.test(name) && !/\.d\.ts$|\.(?:test|spec)\.[^.]+$/iu.test(name)) {
        if (++count >= MAX_FILES) return { count, complete: false }
      }
    }
  }
  return { count, complete: true }
}

/**
 * Describe inferred and recorded stage without advancing the project.
 * @param tree - Scoped reader for the active game directory.
 * @param settings - Effective Studio configuration for this game.
 * @param signal - Stop reading when the tool call is cancelled.
 * @returns Evidence and confidence for the stage view.
 */
export async function inspectDetectedStage(tree: ArtifactReader, settings: ProjectSettings, signal: AbortSignal): Promise<string> {
  const listings = new Map<string, ReturnType<ArtifactReader['entries']>>()
  const entries: ArtifactReader['entries'] = (path) => {
    signal.throwIfAborted()
    let pending = listings.get(path)
    if (!pending) {
      pending = tree.entries(path)
      listings.set(path, pending)
    }
    return pending
  }
  const root = await resolveEngineCodeRoot(settings.engine, entries)
  const plausibleRoots = (await entries('')).filter(item => item.type === 'directory' && ['src', 'Assets', 'Source'].includes(item.name))
  const unresolvedRoot = !root && (Boolean(settings.engine.name) || plausibleRoots.length > 0 ||
    Boolean(settings.engine.codeRoot))
  const minimal = settings.workflow.value === 'minimal'
  const [design, gdd, source, architecture, stories, prototypes] = await Promise.all([
    entries('design'),
    entries('design/gdd'),
    root ? sourceCount({ entries, text: (path, maxBytes) => tree.text(path, maxBytes) }, root, signal) : undefined,
    minimal ? [] : entries('docs/architecture'),
    minimal ? [] : entries('production/sprints'),
    entries('prototypes'),
  ])
  const contains = (files: typeof design, name: string) => files.some(file => file.name === name && file.type === 'file')
  const brief = contains(design, 'game-brief.md')
  const concept = contains(gdd, 'game-concept.md') || contains(design, 'game-concept.md') || (minimal && brief)
  const systems = contains(gdd, 'systems-index.md') || contains(design, 'systems-index.md')
  const count = source?.count
  let inferred: StageName | undefined
  if (count !== undefined && count >= 10) inferred = 'Production'
  else if (settings.engine.name && source?.complete) inferred = 'Pre-Production'
  else if (!settings.engine.name && systems) inferred = 'Technical Setup'
  else if (!settings.engine.name && concept) inferred = 'Systems Design'
  else if (!settings.engine.name && !unresolvedRoot && !source?.count) inferred = 'Concept'

  const recorded = settings.stage.source !== 'default' ? settings.stage.value : undefined
  const expectedMinimalLag = Boolean(minimal && inferred && recorded && recorded !== inferred)
  const conflict = settings.notes.some(note => note.includes('project.stage and production/stage.txt disagree'))
  const mismatch = Boolean(!minimal && recorded && inferred && inferred !== recorded)
  const confidence = conflict || mismatch ? 'CONCERNS'
    : !inferred || unresolvedRoot || source?.complete === false ? 'NOT ASSESSED' : 'PASS'
  const listCount = (files: typeof design, pattern: RegExp) => files.filter(file => file.type === 'file' && pattern.test(file.name)).length
  const summary = [
    'Game Studio project stage',
    recorded ? 'Recorded stage: ' + recorded + ' (' + settings.stage.source + ')' : 'Recorded stage: unset',
    `Observed stage: ${inferred ?? 'not assessed'}`,
    `Stage confidence: ${confidence}`,
    `Workflow: ${settings.workflow.value}`,
    `Engine: ${settings.engine.name ?? 'unconfigured'}`,
    root && source ? `Source: ${source.complete ? '' : 'at least '}${source.count} files under ${JSON.stringify(root)}`
      : 'Source: not assessed because no unique accessible code root was resolved.',
    `Design: ${concept ? 'concept or brief found' : 'concept or brief absent'}${minimal ? '' : `; systems index ${systems ? 'present' : 'absent'}`}`,
    `Prototype folders: ${prototypes.filter(item => item.type === 'directory' && !item.name.startsWith('.')).length}`,
  ]
  if (!minimal) {
    summary.push(`Design Markdown files: ${listCount(gdd, /\.md$/iu)}`)
    summary.push(`Architecture decisions: ${listCount(architecture, /^adr-\d+.*\.md$/iu)}`)
    summary.push(`Sprint plans: ${listCount(stories, /^sprint-\d+\.md$/iu)}`)
  }
  if (expectedMinimalLag) summary.push('The recorded and observed phases differ. Minimal workflows can progress without advancing the recorded phase.')
  else if (mismatch) summary.push('The recorded phase and the artifact-based stage differ. Polish and Release require explicit review.')
  if (conflict) summary.push('The shared and compatibility stage records disagree.')
  if (source?.complete === false) summary.push('The source inventory reached its scan budget.')
  summary.push('Use the gate view to assess phase advancement.')
  return summary.join('\n')
}
