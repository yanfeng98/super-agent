/** Register the game-development workflows shipped with this bundle. */
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { registerArtifactTool } from './artifact-tool.ts'
import { registerAssetWritePolicy } from './asset-write.ts'
import { registerDesignReadPolicy } from './design-read.ts'
import { registerRegistryWritePolicy } from './registry-write.ts'
import { registerSessionArchive } from './session-archive.ts'
import { registerCheckpointTool } from './session-state.ts'
import { registerWorkspaceContext } from './workspace-context.ts'
import { bundledAssetRoot, registerBundledSkillProvider, strictSkillParser } from '@deepseek-ai/dsh-skill/bundled-provider'

/** Cordis plugin name. */
export const name = 'skill-game-studio'

/** Game Studio policy configuration. */
export interface Config {
  /** Maximum UTF-8 byte count for default model reads of game design documents. */
  designReadMaxBytes?: number
  /** Maximum bytes to reopen when validating an edited JSON game asset. */
  assetJsonMaxBytes?: number
}

/** Validated configuration for the design read policy. */
export const Config: z<Config> = z.object({
  designReadMaxBytes: z.number().min(1).default(40_000),
  assetJsonMaxBytes: z.number().step(1).min(1).default(1_048_576),
})

/**
 * Make the studio entry and the packages its workflows read available in profiles that mount this plugin.
 * @param ctx - Context whose skill registry receives the bundled bodies.
 * @param config - Configuration for the design-document and asset checks.
 */
export function apply(ctx: Context, config: Config): void {
  const assets = new URL('../assets/', import.meta.url)
  const craft = new URL('threejs-craft/skills/', assets)
  ctx.inject(['fs', 'workingDirectory'], (child) => { registerDesignReadPolicy(child, config.designReadMaxBytes ?? 40_000) })
  ctx.inject(['fs', 'workingDirectory'], (child) => { registerAssetWritePolicy(child, config.assetJsonMaxBytes ?? 1_048_576) })
  ctx.inject(['workingDirectory', 'tools'], registerRegistryWritePolicy)
  ctx.inject(['fs', 'workingDirectory', 'tools'], (child) => {
    registerArtifactTool(child, assets)
    registerCheckpointTool(child)
  })
  ctx.inject(['fs', 'workingDirectory', 'systemPrompt'], registerWorkspaceContext)
  ctx.inject(['fs', 'workingDirectory', 'tools', 'agents', 'subprocess'], registerSessionArchive)
  // `game-studio` is the bundle's only command: every procedure body declares
  // `user-invocable: false` and `disable-model-invocation: true`, and the entry reads it as a file.
  registerBundledSkillProvider(ctx, {
    providerName: 'dsh-game-studio',
    logPrefix: name,
    upstream: 'Donchitos/Claude-Code-Game-Studios',
    skillNames: [
      'game-studio',
      'game-studio-combat',
      'game-studio-content',
      'game-studio-cut',
      'game-studio-design',
      'game-studio-engine',
      'game-studio-grow',
      'game-studio-handoff',
      'game-studio-maintain',
      'game-studio-polish',
      'game-studio-production',
      'game-studio-prototype',
      'game-studio-release',
      'game-studio-review',
      'game-studio-settings',
      'game-studio-start',
      'game-studio-story',
      'game-studio-team',
      'game-studio-verify',
    ],
    parse: strictSkillParser(name),
  }, bundledAssetRoot(undefined, assets, name))
  // The pack ships its own upstream and license, so it keeps its own provider and attribution,
  // with the craft bodies published as references rather than as commands.
  registerBundledSkillProvider(ctx, {
    providerName: 'dsh-game-studio-craft',
    logPrefix: `${name}-craft`,
    upstream: 'majidmanzarpour/threejs-game-skills',
    skillNames: [
      'threejs-game-director',
      'threejs-gameplay-systems',
      'threejs-aaa-graphics-builder',
      'threejs-aaa-vfx-builder',
      'threejs-game-ui-designer',
      'threejs-debug-profiler',
      'threejs-qa-release',
      'threejs-3d-generator',
      'threejs-image-generator',
      'threejs-audio-generator',
    ],
    parse: strictSkillParser(`${name}-craft`),
  }, bundledAssetRoot(undefined, craft, `${name}-craft`))
  // The implementation kit vendors a second, Apache-2.0 upstream, so it keeps its own provider,
  // attribution and base directory; it publishes one reference body rather than one per topic.
  registerBundledSkillProvider(ctx, {
    providerName: 'dsh-game-studio-implementation',
    logPrefix: `${name}-implementation`,
    upstream: 'gamedev-skills/awesome-gamedev-agent-skills',
    skillNames: ['game-studio-implementation'],
    parse: strictSkillParser(`${name}-implementation`),
  }, bundledAssetRoot(undefined, new URL('implementation-kit/skills/', assets), `${name}-implementation`))
}
