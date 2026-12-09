/** Workspace-local Game Studio facts in the normal DSH context snapshot. */
import type { Context } from '@deepseek-ai/cordis'
import type { FsTarget } from '@deepseek-ai/dsh-fs'
import type {} from '@deepseek-ai/dsh-system-prompt'
import type {} from '@deepseek-ai/dsh-working-directory'
import { readProjectSettings } from './project-settings.ts'
import { hasGameCheckpoint } from './recovery.ts'
import { workspaceRelativePath } from './workspace-path.ts'

const METADATA_BYTES = 64 * 1024
const CONTEXT_NAME = 'game-studio:workspace'

function property(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null || !Object.hasOwn(value, key)) return undefined
  return (value as Record<string, unknown>)[key]
}

async function inspect(ctx: Context, cwd: string, signal: AbortSignal | undefined): Promise<string | undefined> {
  const options = signal ? { cwd, signal } : { cwd }

  async function target(path: string): Promise<FsTarget | undefined> {
    const resolved = await ctx.fs.resolve(path, options)
    return workspaceRelativePath(cwd, ctx.fs.processPath(resolved)) === path ? resolved : undefined
  }

  async function file(path: string): Promise<boolean> {
    const resolved = await target(path)
    return resolved !== undefined && (await ctx.fs.stat(resolved, signal))?.type === 'file'
  }

  async function list(path: string) {
    const resolved = await target(path)
    if (!resolved || (await ctx.fs.stat(resolved, signal))?.type !== 'directory') return []
    return ctx.fs.listDir(resolved, signal)
  }

  async function metadata(path: string, decode: (source: string) => unknown): Promise<unknown> {
    const resolved = await target(path)
    if (!resolved || (await ctx.fs.stat(resolved, signal))?.type !== 'file') return undefined
    try {
      const bytes = await ctx.fs.readBytes(resolved, signal, METADATA_BYTES)
      return decode(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    } catch {
      signal?.throwIfAborted()
      return undefined
    }
  }

  const [settings, brief, concept, godot, unity, unrealConfig, webEntry] = await Promise.all([
    readProjectSettings(ctx, cwd, signal),
    file('design/game-brief.md'),
    file('design/gdd/game-concept.md'),
    file('project.godot'),
    file('ProjectSettings/ProjectVersion.txt'),
    file('Config/DefaultEngine.ini'),
    file('index.html'),
  ])
  const configured = settings.engine.name
  const workflow = settings.workflow.value
  const stage = settings.stage.source === 'default' ? undefined : settings.stage.value

  const packageData = webEntry ? await metadata('package.json', JSON.parse) : undefined
  const web = ['dependencies', 'devDependencies'].some(section =>
    ['three', 'phaser', '@babylonjs/core', 'pixi.js'].some(dependency =>
      typeof property(property(packageData, section), dependency) === 'string'))
  const unreal = unrealConfig && (await ctx.fs.listDir(await ctx.fs.resolve('.', options), signal))
    .some(entry => entry.type === 'file' && entry.name.endsWith('.uproject'))
  const engines = [godot && 'Godot', unity && 'Unity', unreal && 'Unreal', web && 'Web']
    .filter((name): name is string => typeof name === 'string')
  const checkpoint = settings.sessionState.value === 'on' && await hasGameCheckpoint(ctx, cwd, signal)
  if (!checkpoint && !configured && !settings.studioSchema && engines.length === 0 && !brief && !concept) return undefined

  const [prototypes, evidence, testRecord] = await Promise.all([
    list('prototypes'),
    list('production/qa/evidence'),
    file('production/qa/test-evidence.md'),
  ])
  const hasPrototype = prototypes.some(entry => entry.type === 'directory' && !entry.name.startsWith('.'))
  const reports = evidence.filter(entry => entry.type === 'directory' && !entry.name.startsWith('.')).slice(0, 8)
  const hasEvidence = testRecord || evidence.some(entry => entry.type === 'file' && !entry.name.startsWith('.'))
    || (await Promise.all(reports.map(entry => list(`production/qa/evidence/${entry.name}`))))
      .some(entries => entries.some(entry => entry.type === 'file' && !entry.name.startsWith('.')))

  const markers = new Set(engines)
  if (configured) markers.add(configured)
  const facts = ['Game Studio workspace']
  if (markers.size > 1) facts.push(`Conflicting engine markers (${[...markers].join(', ')}). Check the intended engine with game-studio-engine before changing engine files.`)
  else if (markers.size === 1) facts.push(`Engine indicated by workspace metadata: ${[...markers][0]}.`)
  if (stage) facts.push(`Stage recorded in ${settings.stage.source}: ${stage}.`)
  facts.push(settings.workflow.source === 'project.yaml' ? `Workflow recorded in project.yaml: ${workflow}.`
    : `Effective workflow: ${workflow} (${settings.workflow.source}).`)
  if (!brief && (!concept || workflow === 'minimal')) facts.push('Game brief missing. Use game-studio-start to prepare design and acceptance criteria when needed.')
  if (checkpoint) facts.push('A game checkpoint is available. Use game_studio_artifacts with view resume to inspect it when resuming work.')
  if (hasPrototype) facts.push('Prototype directory present.')
  if (hasEvidence) facts.push('Playtest evidence files present.')
  if (!stage && !brief && !concept && engines.length === 0 && !hasPrototype && !hasEvidence) facts.push('The checked locations show a workspace still in setup.')
  if (!hasEvidence && (engines.length > 0 || hasPrototype)) facts.push('No playtest evidence found in the standard QA locations checked. Use game-studio-verify when the current build is ready.')
  return facts.join('\n')
}

/**
 * Contribute small, advisory game workspace facts through the DSH assembly waterfall.
 * @param ctx - Context with the session directory, filesystem and system prompt services.
 */
export function registerWorkspaceContext(ctx: Context): void {
  ctx.on('system-prompt/assemble', async (_assembly, { agent, signal }, next) => {
    const assembly = await next()
    if (!agent) return assembly
    try {
      const cwd = ctx.workingDirectory.get(agent.session)
      const text = await inspect(ctx, cwd, signal)
      signal?.throwIfAborted()
      if (text && cwd === ctx.workingDirectory.get(agent.session)) {
        assembly.contexts.push({ name: CONTEXT_NAME, text, interpolate: false })
      }
    } catch {
      // Metadata failure is advisory. Preserve the original assembly and cancellation.
      signal?.throwIfAborted()
    }
    return assembly
  })
}
