/**
 * Scene library registration: one catalog entry per manifest row.
 *
 * Every row carries its own upstream attribution, and the shared bundled-provider
 * helper declares exactly one attribution per provider, so each scene registers as
 * its own provider. The rows were validated against the shipped directories while
 * the plugin applied, so listing reads no files and loading serves the body this
 * module renders from the row.
 *
 * @module @deepseek-ai/dsh-skill-threejs/src/scene-library
 */

import { join, sep } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { BUNDLED_SKILL_RANK, type SkillCandidate, type SkillDefinition } from '@deepseek-ai/dsh-skill'
import type { SceneRow } from './scene-manifest.ts'

/**
 * Render the instruction body a scene entry loads.
 * @param scene - validated manifest row for this scene.
 * @param directory - absolute scene directory, the entry's loaded base directory.
 * @returns the Markdown body.
 */
export function renderSceneBody(scene: SceneRow, directory: string): string {
  const base = directory.split(sep).join('/')
  const toolchain = Object.entries(scene.toolchain)
    .map(([name, version]) => `- \`${name}\` ${version}`)
    .join('\n')
  const material = scene.referenceMaterial.map(path => `- \`${base}/${path}\``).join('\n')
  return [
    `# ${scene.id}`,
    '',
    'One scene snapshot in the bundled three.js scene library. The catalog entry names its base directory;',
    'every path this body shows resolves under it, and the snapshot is read-only resource material.',
    '',
    `Upstream: \`${scene.upstream}\` at commit \`${scene.commit}\`. License: \`${scene.license}\` in the snapshot.`,
    '',
    '## What this scene is for',
    '',
    '- Reuse it: copy the snapshot into the current workspace and build on that copy.',
    '- Show it: run its showcase and open the loopback address it prints.',
    '- Study it: read its passes, phase order and verification battery, then apply the method to your own subject.',
    '',
    '## Run it in the workspace',
    '',
    'Never run or edit the snapshot in place. Copy it into the current workspace, install the toolchain there,',
    'and keep installed dependencies, build output, captures and generated state in that copy.',
    '',
    'The consumer provides this toolchain; this harness ships none of it:',
    '',
    toolchain,
    '',
    'Then start the showcase from the workspace copy:',
    '',
    '```sh',
    scene.entryCommand,
    scene.showcaseCommand,
    '```',
    '',
    'A missing package is a refusal naming the missing package and its install command, not a skipped step.',
    'The showcase needs a Chromium browser with WebGPU; there is no WebGL fallback, so an unsupported browser',
    'is a stated refusal instead of a black frame.',
    '',
    '## Inspect it without running anything',
    '',
    'These shipped paths are the material page:',
    '',
    material,
  ].join('\n')
}

/**
 * Register one provider per scene row, in manifest order.
 *
 * The rows were validated while the plugin applied, so this registration reports
 * no discovery failures: a scene whose directory, license or pinned commit was
 * missing refused the load before any provider existed.
 * @param ctx - Context whose skill registry receives the providers once the service is available.
 * @param scenes - validated manifest rows, in registration order.
 * @param root - absolute scene library directory holding one directory per scene.
 */
export function registerSceneProviders(ctx: Context, scenes: readonly SceneRow[], root: string): void {
  for (const scene of scenes) {
    const directory = join(root, scene.id)
    const candidate: SkillCandidate = {
      name: scene.id,
      description: scene.description,
      invocation: { modelInvocable: true, userInvocable: true },
      provider: scene.id,
      source: 'bundled',
      upstream: scene.upstream,
      rank: BUNDLED_SKILL_RANK,
      resourceBase: { kind: 'directory', path: directory.split(sep).join('/') },
      locator: scene.id,
    }
    // A composition that removes the skill registry keeps this row idle instead of reporting a pending injection.
    ctx.inject(['skills'], (scope) => {
      scope.skills.registerProvider(() => ({
        name: scene.id,
        shipped: true,
        list() {
          return Promise.resolve([candidate])
        },
        get(_listable) {
          const { rank: _rank, locator: _locator, ...summary } = candidate
          const definition: SkillDefinition = { ...summary, content: renderSceneBody(scene, directory) }
          return Promise.resolve(definition)
        },
      }))
    })
  }
}
