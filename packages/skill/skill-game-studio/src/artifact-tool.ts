/** Expose the pinned game artifact catalog in the active DSH Session. */
import { posix } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-working-directory'
import { formatEngineCoherence, inspectEngineCoherence } from './engine-coherence.ts'
import { detectEngines, formatEngineDetections } from './engine-detection.ts'
import { inspectEnginePreferences } from './engine-profile.ts'
import { inspectDesignCoverage } from './design-coverage.ts'
import { readProjectSettings } from './project-settings.ts'
import { formatProjectSettings, formatQaPlan } from './settings-report.ts'
import { inspectPhaseGate, PHASE_TARGETS } from './phase-gate.ts'
import { existingRequirementIds, inspectGameRegistries } from './registry-check.ts'
import { nextRegistryId, REGISTRY_ID_KINDS } from './registry-next-id.ts'
import { resumeGameCheckpoint } from './recovery.ts'
import { inspectDetectedStage } from './stage-detection.ts'
import { inspectSessionActivity } from './session-activity.ts'
import { gameStudioReference } from './reference.ts'
import { formatGameRules } from './rules-check.ts'
import { rolePermissions } from './role-permissions.ts'
import { workflowParity } from './parity.ts'
import { gameStudioTemplate } from './templates.ts'
import { workspaceRelativePath } from './workspace-path.ts'

const PHASES = ['all', 'concept', 'systems-design', 'technical-setup', 'pre-production', 'production', 'polish', 'release']
const decoder = new TextDecoder('utf-8', { fatal: true })

/**
 * Register a read-only artifact scan in the Session's current game directory.
 * @param ctx - DSH context with tools, filesystem, and working-directory services.
 * @param assets - Bundled skills and artifact data directory.
 */
export function registerArtifactTool(ctx: Context, assets: URL): void {
  const scanner = new URL('game-studio-review/artifact-scan.mjs', assets).href
  ctx.tools.register(defineTool({
    name: 'game_studio_artifacts',
    description: 'Inspect Game Studio files, settings, story QA requirements, per-system design sections, saved checkpoints, activity, or the bundled authoring templates. By default use the project workflow and recorded stage. Reports evidence for review and leaves phase approvals to the user.',
    parameters: {
      view: { type: 'string', enum: ['artifacts', 'settings', 'design', 'qa', 'resume', 'activity', 'engine', 'coherence', 'stage', 'gate', 'registries', 'templates', 'reference', 'rules', 'roles', 'parity'], description: 'Defaults to catalog artifacts. Use settings for where each value came from, design for section coverage, qa for story evidence, resume for recovery, activity for worktree logs, engine for detected engines, paths, commands, input methods and performance budgets, coherence for declared and actual engine settings, stage for observed and recorded phase, gate for phase readiness, registries for design and architecture identifiers, templates for authoring references, reference for the pinned upstream instruction files, rules for the mechanically checkable Studio rules, roles for the upstream tool grant of each role, or parity for how far each workflow reflects its upstream phases.' },
      template: { type: 'string', description: 'Template ID from the templates view catalog.' },
      section: { type: 'string', description: 'Exact heading title for a section of the selected template or upstream reference.' },
      reference: { type: 'string', description: 'Reference view: an indexed upstream path, or `workflow:<name>` for one upstream command instruction.' },
      role: { type: 'string', description: 'Roles view: one role id, as listed by that view, to show its tool grant.' },
      platform: { type: 'string', enum: ['linux', 'windows', 'macos'], description: 'Executor OS for the engine or coherence view. Specify for a remote Executor.' },
      system: { type: 'string', description: 'Optional design filename stem for the design view.' },
      installed_version: { type: 'string', description: 'Observed Executor version output for the coherence view.' },
      registry_lookup: { type: 'string', description: 'Exact registry identifier or game-relative path for the registries view.' },
      next_id: { type: 'string', enum: [...REGISTRY_ID_KINDS], description: 'Suggest the next identifier in the registries view.' },
      id_scope: { type: 'string', description: 'System slug for the next tr ID or epic folder slug for the next story ID.' },
      phase: { type: 'string', enum: PHASES, description: 'Choose a catalog milestone or all phases.' },
      path: { type: 'string', enum: ['minimal'], description: 'Use the brief-first path instead of the phase ladder.' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      const { agent, signal } = exec
      if (!agent) throw new ToolArgsError(['An active Session is required to inspect its game directory.'])
      if (args.phase && args.path) throw new ToolArgsError(['Select one phase or one tier path.'])
      const gateTarget = args.view === 'gate' ? PHASE_TARGETS.find(target => target === args.phase) : undefined
      if (args.view === 'gate' && (args.path || args.phase && !gateTarget)) {
        throw new ToolArgsError(['Use a transition target phase for the gate view.'])
      }
      if (args.view && args.view !== 'artifacts' && args.view !== 'gate' && (args.phase || args.path)) {
        throw new ToolArgsError(['Phase and path apply to the artifact catalog or phase preflight.'])
      }
      if (args.system && (args.view !== 'design' || !/^[\w-]{1,80}$/u.test(args.system))) {
        throw new ToolArgsError(['Pass a design filename stem only to the design view.'])
      }

      if (args.next_id !== undefined && (args.view !== 'registries' || args.registry_lookup !== undefined) ||
        args.id_scope !== undefined && args.next_id === undefined) {
        throw new ToolArgsError(['Use next_id without a lookup in the registries view.'])
      }
      if (args.registry_lookup !== undefined && (args.view !== 'registries' || !args.registry_lookup ||
        args.registry_lookup.length > 320 || /[\p{Cc}\p{Cf}]/u.test(args.registry_lookup))) {
        throw new ToolArgsError(['Use a bounded exact identifier or game-relative path in the registries view.'])
      }

      if (args.platform && args.view !== 'engine' && args.view !== 'coherence') {
        throw new ToolArgsError(['Platform applies to the engine or coherence view.'])
      }
      if (args.installed_version !== undefined && (args.view !== 'coherence' ||
        !args.installed_version.trim() || args.installed_version.length > 120 || /[\p{Cc}\p{Cf}]/u.test(args.installed_version))) {
        throw new ToolArgsError(['Pass one observed version line only to the coherence view.'])
      }

      // Arguments belong to one view only; reject a combination before any view returns, so a stray argument
      // is never silently ignored.
      if (args.role !== undefined && args.view !== 'roles') {
        throw new ToolArgsError(['Role applies to the roles view.'])
      }
      if (args.template !== undefined && args.view !== 'templates') {
        throw new ToolArgsError(['Template applies to the templates view.'])
      }
      if (args.section !== undefined && args.view !== 'templates' && args.view !== 'reference') {
        throw new ToolArgsError(['Section applies to the templates or reference view.'])
      }
      if (args.reference !== undefined && args.view !== 'reference') {
        throw new ToolArgsError(['Reference applies to the reference view.'])
      }

      // Views that read packaged data alone run before the Session's working directory is required.
      if (args.view === 'templates') return gameStudioTemplate(assets, args, signal)
      if (args.view === 'reference') return gameStudioReference(assets, args, signal)
      if (args.view === 'parity') return workflowParity()
      if (args.view === 'roles') return rolePermissions(args.role === undefined ? {} : { role: args.role })

      const cwd = await ctx.workingDirectory.ensure(agent, signal)
      const options = { cwd, signal }
      async function localTarget(path: string) {
        signal.throwIfAborted()
        const target = await ctx.fs.resolve(path || '.', options)
        const resolved = ctx.fs.processPath(target)
        const local = path ? workspaceRelativePath(cwd, resolved) === path : resolved === cwd
        if (!local) throw new Error('Linked artifact path.')
        return target
      }

      async function entries(path: string) {
        const target = await localTarget(path)
        if ((await ctx.fs.stat(target, signal))?.type !== 'directory') return []
        return (await ctx.fs.listDir(target, signal)).filter(entry => entry.type !== 'other'
          && workspaceRelativePath(cwd, ctx.fs.processPath(entry.target)) === (path ? `${path}/${entry.name}` : entry.name))
      }

      async function text(path: string, maxBytes: number) {
        const bytes = await ctx.fs.readBytes(await localTarget(path), signal, maxBytes)
        return decoder.decode(bytes)
      }

      const settings = await readProjectSettings(ctx, cwd, signal)
      let result: string
      if (args.view === 'settings') {
        result = formatProjectSettings(settings)
      } else if (args.view === 'qa') {
        result = formatQaPlan(settings)
      } else if (args.view === 'stage') {
        result = await inspectDetectedStage({ entries, text }, settings, signal)
      } else if (args.view === 'gate') {
        result = await inspectPhaseGate({ entries, text }, settings, gateTarget, signal)
      } else if (args.view === 'engine' || args.view === 'coherence') {
        const platform = args.platform ?? (!posix.isAbsolute(cwd) ? 'windows' : process.platform === 'darwin' ? 'macos' : 'linux')
        result = args.view === 'engine'
          ? [formatEngineDetections(await detectEngines({ entries, text })), await inspectEnginePreferences(settings.engine, platform, entries)].join('\n\n')
          : formatEngineCoherence(await inspectEngineCoherence({ entries, text }, {
            platform, ...(args.installed_version !== undefined ? { installedVersion: args.installed_version } : {}),
          }))
      } else if (args.view === 'rules') {
        result = await formatGameRules({ entries, text })
      } else if (args.view === 'registries') {
        const tree = { entries, text }
        const kind = REGISTRY_ID_KINDS.find(item => item === args.next_id)
        result = kind ? await nextRegistryId(tree, kind, args.id_scope, () => existingRequirementIds(tree))
          : await inspectGameRegistries(tree, args.registry_lookup)
      } else if (args.view === 'activity') {
        result = settings.sessionState.value === 'off'
          ? 'Game Studio session activity is off (' + settings.sessionState.source + ').'
          : await inspectSessionActivity({ entries, text }, signal)
      } else if (args.view === 'resume') {
        result = settings.sessionState.value === 'off'
          ? `Game Studio checkpoint recovery is off (${settings.sessionState.source}).`
          : await resumeGameCheckpoint(ctx, cwd, signal)
      } else if (args.view === 'design') {
        const files = await entries('design/gdd')
        result = await inspectDesignCoverage({
          settings, signal, names: files.filter(file => file.type === 'file').map(file => file.name),
          text: (name, maxBytes) => text(`design/gdd/${name}`, maxBytes),
          ...(args.system ? { system: args.system } : {}),
        })
      } else {
        const { scanArtifacts, formatArtifacts } = await import(scanner) as typeof import('../assets/game-studio-review/artifact-scan.mjs')
        const selection = args.path ? { path: args.path }
          : args.phase ? (args.phase === 'all' ? {} : { phase: args.phase })
            : settings.workflow.value === 'minimal' ? { path: 'minimal' }
              : { phase: settings.stage.value.toLowerCase().replaceAll(' ', '-') }
        const report = await scanArtifacts({ entries, text }, selection)
        result = [
          `Workflow ${settings.workflow.value} (${settings.workflow.source}); QA ${settings.qa.value} (${settings.qa.source}).`,
          formatArtifacts(report),
        ].join('\n')
      }

      signal.throwIfAborted()
      if (ctx.workingDirectory.get(agent.session) !== cwd) throw new Error('The Session directory changed. Run the scan again.')
      return result
    },
  }))
}
