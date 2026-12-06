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
import type { SceneDisplaySteps } from './types.ts'

/** One scene entry as rendered once from its validated manifest row. */
export interface RenderedSceneEntry {
  /** Instruction body the scene's catalog entry loads. */
  readonly body: string
  /** The same four display steps the body states, for surfaces that show them alone. */
  readonly displaySteps: SceneDisplaySteps
}

/**
 * Render the instruction body a scene entry loads and the display steps it states.
 *
 * The material page comes first so a reader can judge the scene before installing anything, then
 * the manifest's own copy, install, serve and open commands as one numbered chain. The entry
 * command's `<scene>` token is replaced with the loaded base directory, so every rendered command
 * runs exactly as shown. The body and the steps are projections of this one render, so a step a
 * listing surfaces is the command the entry documents.
 * @param scene - validated manifest row for this scene.
 * @param directory - absolute scene directory, the entry's loaded base directory.
 * @returns the Markdown body and the four display steps it states.
 */
export function renderSceneEntry(scene: SceneRow, directory: string): RenderedSceneEntry {
  const base = directory.split(sep).join('/')
  const displaySteps: SceneDisplaySteps = {
    copy: scene.entryCommand.replaceAll('<scene>', base),
    install: scene.installCommand,
    showcase: scene.showcaseCommand,
    open: scene.showcaseUrl,
  }
  const toolchain = Object.entries(scene.toolchain)
    .map(([name, version]) => `   - \`${name}\` ${version} — \`${scene.installCommand} "${name}@${version}"\``)
    .join('\n')
  const material = scene.referenceMaterial.map(path => `- \`${base}/${path}\``).join('\n')
  const body = [
    `# ${scene.id}`,
    '',
    'One scene snapshot in the bundled three.js scene library. The catalog entry names its base directory;',
    'every path this body shows resolves under it, and the snapshot is read-only resource material.',
    '',
    `Upstream: \`${scene.upstream}\` at commit \`${scene.commit}\`. License notice: \`${base}/${scene.license}\`.`,
    '',
    '## Inspect it without running anything',
    '',
    'The reference frames and gate screenshots ship inside the snapshot: they are this scene\'s material',
    'page, readable with nothing installed and no server running, so judge the scene before any download.',
    'Open them from these paths, or give them as file references to the user; the same paths carry its',
    'working notes, brief, status record, packaging record and run record — the copy, install, serve and',
    'open steps below, and what its page shows when a requirement is missing:',
    '',
    material,
    '',
    '## Display it in the workspace',
    '',
    'The package directory is read-only. Do every step in the current workspace and never in the package',
    'directory: installed dependencies, build output, captures and generated state all belong to the',
    'workspace copy.',
    '',
    '1. Copy the snapshot into the workspace. From the workspace root:',
    '',
    '   ```sh',
    `   ${displaySteps.copy}`,
    '   ```',
    '',
    '2. Install the toolchain in that copy:',
    '',
    '   ```sh',
    '   cd laas',
    `   ${displaySteps.install}`,
    '   ```',
    '',
    '   This harness ships none of it. Each requirement and its exact install command:',
    '',
    toolchain,
    '',
    '3. Start the showcase from the copy:',
    '',
    '   ```sh',
    `   ${displaySteps.showcase}`,
    '   ```',
    '',
    `   It serves ${displaySteps.open}.`,
    '',
    `4. Open ${displaySteps.open} in the right-Sidebar Browser tab. Give it as a link if that is easier:`,
    '   Chat opens HTTP(S) links in the right-Sidebar Browser by default. On a Web profile with that tab',
    '   disabled, the `ui-sidebar-browser` row must be enabled before this step works; Desktop ships it enabled.',
    '   The tab renders the page in the browser that runs this application, so a GPU requirement is the',
    '   browser\'s own; the tab cannot add one.',
    '',
    '## If a toolchain package is missing',
    '',
    'Refuse the run; never skip a step, install beside the snapshot, or substitute a version. Without the',
    'install, the showcase stops at its missing command or package before serving, and a capture script',
    'stops at its missing runner or browser-automation package. Name the missing package, run its exact',
    'install command from step 2 in the workspace copy, then retry.',
    '',
    '## The browser requirement',
    '',
    'Chromium with WebGPU. The scene has no WebGL fallback: its environment gate replaces the boot screen',
    'with a full-screen notice naming the unsupported setup — a phone or tablet, a non-Chromium browser, a',
    'browser without `navigator.gpu`, or a missing adapter — and the checks that fix it. A software adapter',
    'may start the page but cannot carry a large world. State the requirement before starting, quote the',
    'notice the page shows instead of debugging a blank page, and report a software-only adapter as a host',
    'limitation.',
    '',
    '## Study its drawing method',
    '',
    'Read its passes, then its phase order, then its measured floors, then its verification battery. The',
    'method transfers even when the code does not. `STATUS.md` is its working record; in its `docs/` notes,',
    '`THREE-NOTES.md` holds the pinned-version notes; `DEVIATIONS.md` and `DELTA.md` record what its gates',
    'accept.',
  ].join('\n')
  return { body, displaySteps }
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
          const definition: SkillDefinition = { ...summary, content: renderSceneEntry(scene, directory).body }
          return Promise.resolve(definition)
        },
      }))
    })
  }
}
