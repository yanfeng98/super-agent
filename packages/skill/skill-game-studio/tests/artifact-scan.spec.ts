/** Verify native scanning in DSH and committed-tree checks in a nested game. */
import { spawnSync, execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { expect, it } from 'vitest'
import * as GameStudio from '../src/index.ts'

const command = fileURLToPath(new URL('../assets/game-studio-review/inspect-project.mjs', import.meta.url))

async function put(cwd: string, path: string, contents: string) {
  const target = join(cwd, path)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, contents)
}

it('scans the current DSH game only and returns observations without artifact text', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-artifact-scan-'))
  const first = join(root, 'first')
  const second = join(root, 'second')
  const ctx = new Context()
  try {
    await put(first, 'project.yaml', 'engine:\n  name: "Godot"\n  version: "4.7"\n  language: C#\n  code_root: Source Tree\n  test_root: checks\ncommands:\n  smoke:\n    windows: game.exe --smoke\n    default: node smoke.mjs\nplatform:\n  targets: [PC, Web, Mobile]\n  primary_input: Controller\n  gamepad_support: full\n  touch_support: Partial\nperformance:\n  target_framerate: 60\n  frame_budget_ms: "16.67"\n  draw_call_limit: -1\nmodes:\n  rigor: standard\nproject:\n  stage: Polish\nqa:\n  level: full\nworkflow_overrides:\n  tuning_knobs: true\n  system_overrides:\n    combat: full\n    inventory: minimal\n    abandoned: standard\n')
    await put(first, 'project.local.yaml', 'modes:\n  workflow: minimal\ntesting:\n  strict:\n    visual: false\nperformance:\n  target_framerate: 999\nplatform:\n  primary_input: unexpected-local-input\n')
    await put(first, 'project.godot', '[application]\nconfig/features=PackedStringArray("4.6", "GL Compatibility")\n')
    await put(first, 'go.mod', 'module game\n\nrequire github.com/hajimehoshi/ebiten/v2 v2.10.6\n')
    await put(first, 'Source Tree/game.gd', 'fixture')
    await put(first, 'Checks/example.gd', 'fixture')
    await put(first, 'design/gdd/combat.md', '# Combat\n\n## Overview\n\n## Detailed Design\n\n```md\n## Formulas\n```\n')
    await put(first, 'design/gdd/inventory.md', '# Inventory\n\n## Tuning Knobs\n')
    await put(first, 'design/game-brief.md', '# Secret paragraph\n')
    await put(first, 'docs/architecture/tr-registry.yaml', 'requirements:\n  - id: TR-combat-001\n    status: active\n    gdd: design/gdd/combat.md#overview\n    referenced_by: [production/epics/combat/story-001.md]\n  - id: TR-combat-007\n    status: deprecated\n  - id: TR-combat-ai-011\n    status: active\n')
    await put(first, 'production/epics/combat/story-001.md', '# Attack\nUses TR-combat-001 and TR-combat-404.\n')
    for (const [file, contents] of [
      ['docs/architecture/adr-0004-combat.md', '# ADR'],
      ['production/qa/bugs/BUG-0008-dodge.md', '# Dodge'],
      ['production/sprints/sprint-008.md', '# Sprint'],
      ['production/sprints/sprint-099-retrospective.md', '# Retrospective'],
      ['design/live-ops/seasons/S4_spring.md', '# Spring'],
      ['design/assets/asset-manifest.md', 'ASSET-002'],
      ['design/assets/specs/shield.md', 'ASSET-019 and ASSET-002'],
      ['docs/tech-debt-register.md', 'TD-025'],
    ] as const) await put(first, file, contents)
    await put(first, 'design/registry/entities.yaml', 'entities:\n  - name: Training Dummy\n    status: renamed\n')
    await put(first, 'production/qa/playtests/one.md', '# New player\n')
    await put(second, '.claude/docs/technical-preferences.md', '- **Engine**: Unity 6000.3\n- **Language**: C#\n- **UI Specialist**: unity-ui-specialist\n- **Input Methods**: Touch\n- **Primary Input**: Touchscreen\n- **Target Framerate**: 30\n')
    await put(second, 'Assets/Game.cs', 'fixture')
    await put(second, 'production/qa/playtests/one.md', '# Other game\n')
    if (process.platform !== 'win32') {
      await mkdir(join(second, 'design'))
      await symlink(join(first, 'design/game-brief.md'), join(second, 'design/game-brief.md'))
    }

    await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
    await ctx.plugin(AgentLoop, {})
    const studio = ctx.plugin(GameStudio, {})
    await studio

    async function create(id: string, cwd: string) {
      const { agent } = await ctx.agents.create({ sessionId: brandString<SessionId>(id), meta: { cwd } })
      let sequence = 0
      return async (parameters: object) => {
        const reply = await ctx.tools.execute({
          agent, signal: new AbortController().signal,
          calls: [{
            type: 'tool-call', name: 'game_studio_artifacts', id: brandString<ToolCallId>(`${id}-${++sequence}`),
            arguments: JSON.stringify(parameters),
          }],
        })
        return reply.results[0]?.result
      }
    }
    const scanFirst = await create('first-game-studio', first)
    const scanSecond = await create('second-game-studio', second)
    const engine = (await scanFirst({ view: 'engine', platform: 'windows' }))?.value
    expect(engine).toContain('engine.version: "4.7" (project.yaml)')
    expect(engine).toContain('engine.code_root: "Source Tree" (project.yaml)')
    expect(engine).toContain('engine.test_root: invalid (project.yaml; directory absent, linked, or case differs)')
    expect(engine).toContain('Detected engines:')
    expect(engine).toContain('- Godot: project.godot; tier A; version source:')
    expect(engine).toContain('- Ebitengine: go.mod requires github.com/hajimehoshi/ebiten/v2; tier B; version source:')
    expect(engine).toContain('Multiple engines detected.')
    expect(engine).toContain('commands.smoke: "game.exe --smoke" (project.yaml commands.smoke.windows)')
    expect(engine).toContain('specialists.code: game-studio-godot-csharp-specialist')
    expect(engine).toContain('input_methods: keyboard/mouse, gamepad, touch (project.yaml; primary: Controller)')
    expect(engine).toContain('performance.target_framerate: 60 (project.yaml)')
    expect(engine).toContain('performance.frame_budget_ms: 16.67 (project.yaml)')
    expect(engine).toContain('performance.draw_call_limit: invalid')
    expect(engine).not.toContain('unexpected-local-input')
    expect(engine).not.toContain('999')
    expect((await scanFirst({ view: 'engine', platform: 'linux' }))?.value).toContain('commands.smoke: "node smoke.mjs"')
    const coherence = (await scanFirst({ view: 'coherence', installed_version: '4.7.2.stable.official' }))?.value
    expect(coherence).toContain('[DIFFERS] version.project')
    expect(coherence).toContain('[MATCH] version.installed')
    expect((await scanSecond({ view: 'coherence' }))?.value).toContain('project.yaml is unavailable.')
    const legacyEngine = (await scanSecond({ view: 'engine' }))?.value
    expect(legacyEngine).toContain('engine.name: "Unity" (.claude/docs/technical-preferences.md)')
    expect(legacyEngine).toContain('engine.code_root: "Assets" (engine defaults)')
    expect(legacyEngine).toContain('commands.build: unset')
    expect(legacyEngine).toContain('input_methods: Touch (.claude/docs/technical-preferences.md; primary: Touchscreen)')
    expect(legacyEngine).toContain('performance.target_framerate: unset')
    expect(legacyEngine).toContain('specialists.ui: game-studio-unity-ui-specialist (.claude/docs/technical-preferences.md)')
    await put(second, 'project.yaml', 'engine:\n  code_root: ../game\nspecialists:\n  ui: null\n  shader: unity-shader-specialist\n')
    await put(second, 'project.local.yaml', 'commands:\n  build: unexpected-local-command\n')
    const override = (await scanSecond({ view: 'engine' }))?.value
    expect(override).toContain('engine.code_root: invalid')
    expect(override).not.toContain('engine.code_root: "Assets"')
    expect(override).toContain('specialists.ui: unset (project.yaml)')
    expect(override).toContain('specialists.shader: game-studio-unity-shader-specialist (project.yaml)')
    expect(override).not.toContain('unexpected-local-command')
    const registries = (await scanFirst({ view: 'registries' }))?.value
    expect(registries).toContain('entities[1] "Training Dummy" has an invalid status')
    expect(registries).toContain('production/epics/combat/story-001.md:2 cites unknown technical requirement TR-combat-404')
    const lookup = await scanFirst({ view: 'registries', registry_lookup: 'TR-combat-001' })
    expect(lookup?.value).toContain('gdd design/gdd/combat.md')
    expect(lookup?.value).toContain('cited TR-combat-001 production/epics/combat/story-001.md:2')
    expect((await scanFirst({ view: 'registries', registry_lookup: 'design/gdd/combat.md' }))?.value).toContain('requirements[1] "TR-combat-001"')
    expect((await scanSecond({ view: 'registries' }))?.value).toContain('design/registry/entities.yaml absent')
    for (const [kind, expected, scope] of [
      ['tr', 'TR-combat-008', 'combat'], ['story', 'story-002', 'combat'],
      ['adr', 'ADR-0005'], ['bug', 'BUG-0009'], ['asset', 'ASSET-020'],
      ['td', 'TD-026'], ['sprint', 'sprint-009'], ['season', 'S5'],
    ] as const) {
      const suggestion = await scanFirst({ view: 'registries', next_id: kind, ...(scope ? { id_scope: scope } : {}) })
      expect(suggestion?.value).toContain(`Next ${kind} ID: ${expected}`)
    }
    expect((await scanSecond({ view: 'registries', next_id: 'tr', id_scope: 'combat' }))?.value).toContain('Next tr ID: TR-combat-001')
    expect((await scanFirst({ view: 'registries', next_id: 'story', id_scope: '../combat' }))?.isError).toBe(true)
    for (const stray of [
      { view: 'templates', role: 'game-studio-art-director' },
      { view: 'reference', role: 'game-studio-art-director' },
      { view: 'parity', role: 'game-studio-art-director' },
      { view: 'roles', reference: '.claude/rules/engine-code.md' },
      { view: 'artifacts', template: 'map-systems' },
      { view: 'artifacts', section: 'Overview' },
    ] as const) {
      expect((await scanFirst(stray))?.isError, JSON.stringify(stray)).toBe(true)
    }
    const rulesReport = (await scanFirst({ view: 'rules' }))?.value
    expect(rulesReport).toContain('Game Studio rule checks:')
    const roles = (await scanFirst({ view: 'roles' }))?.value
    expect(roles).toContain('Game Studio roles (49)')
    expect((await scanFirst({ view: 'roles', role: 'game-studio-art-director' }))?.value).toContain('DSH tools withheld: bash')
    expect((await scanFirst({ view: 'artifacts', role: 'game-studio-art-director' }))?.isError).toBe(true)
    const parityReport = (await scanFirst({ view: 'parity' }))?.value
    expect(parityReport).toContain('Workflow parity:')
    expect(parityReport).toContain('Weakest workflows:')
    const referenceIndex = (await scanFirst({ view: 'reference' }))?.value
    expect(referenceIndex).toContain('Workflows (78) by DSH skill:')
    expect((await scanFirst({ view: 'reference', reference: 'workflow:setup-engine' }))?.value)
      .toContain('Sets up and pins the engine version')
    expect((await scanFirst({ view: 'reference', reference: 'workflow:no-such-command' }))?.isError).toBe(true)
    expect((await scanFirst({ view: 'artifacts', reference: 'workflow:setup-engine' }))?.isError).toBe(true)
    const recordedStage = (await scanFirst({ view: 'stage' }))?.value
    expect(recordedStage).toContain('Recorded stage: Polish (project.yaml)')
    expect(recordedStage).toContain('Observed stage: Pre-Production')
    expect(recordedStage).toContain('Source: 1 files under "Source Tree"')
    expect(recordedStage).toContain('Stage confidence: CONCERNS')
    expect(recordedStage).toContain('The recorded phase and the artifact-based stage differ.')
    expect(recordedStage).toContain('Sprint plans: 1')
    for (let index = 0; index < 9; index++) {
      await put(first, `Source Tree/combat/actor-${index}.gd`, 'extends Node')
    }
    expect((await scanFirst({ view: 'stage' }))?.value).toContain('Observed stage: Production')
    const unresolved = (await scanSecond({ view: 'stage' }))?.value
    expect(unresolved).toContain('Stage confidence: NOT ASSESSED')
    expect(unresolved).toContain('Source: not assessed')
    const templates = (await scanFirst({ view: 'templates' }))?.value
    expect(templates).toContain('Game Studio authoring templates (66)')
    expect(templates).toContain('game-brief')
    expect(templates).toContain('test-evidence')
    const outline = (await scanFirst({ view: 'templates', template: 'interaction-pattern-library' }))?.value
    expect(outline).toContain('Select a heading title')
    expect(outline).not.toContain('Game Studio template interaction-pattern-library-guide')
    const gdd = (await scanFirst({ view: 'templates', template: 'game-design-document', section: 'Overview' }))?.value
    expect(gdd).toContain('## Overview')
    expect(gdd).not.toContain('## Player Fantasy')
    expect((await scanSecond({ view: 'templates', template: '../project.yaml' }))?.isError).toBe(true)
    const firstReport = await scanFirst({ path: 'minimal' })
    expect(firstReport?.isError).toBe(false)
    expect(firstReport?.value).toContain('minimal:engine-setup PRESENT')
    expect(firstReport?.value).toContain('minimal:game-brief PRESENT')
    expect(firstReport?.value).toContain('minimal:implement NO_CHECK')
    expect(firstReport?.value).not.toContain('Secret paragraph')

    const secondReport = await scanSecond({ path: 'minimal' })
    expect(secondReport?.value).toContain('minimal:game-brief ABSENT')
    expect((await scanFirst({ phase: 'polish' }))?.value).toContain('polish:playtest-polish SHORT [catalog-required] production/qa/playtests/*.md (1/3)')
    expect((await scanFirst({ path: 'minimal', phase: 'polish' }))?.isError).toBe(true)
    const defaultReport = (await scanFirst({}))?.value
    expect(defaultReport).toContain('Workflow standard (rigor:standard); QA full (project.yaml).')
    expect(defaultReport).toContain('polish:playtest-polish SHORT')
    expect(defaultReport).not.toContain('concept:game-concept')
    expect((await scanSecond({}))?.value).toContain('minimal:game-brief ABSENT')

    const settings = (await scanFirst({ view: 'settings' }))?.value
    expect(settings).toContain('ignored non-local setting modes.workflow')
    expect(settings).toContain('testing.strict.visual = false (project.local.yaml)')
    const design = (await scanFirst({ view: 'design' }))?.value
    expect(design).toContain('combat: full (system override); missing player fantasy, formulas, edge cases, dependencies, tuning knobs, acceptance criteria.')
    expect(design).toContain('inventory: minimal (system override); required headings present.')
    expect(design).toContain('Overrides with no matching design file: abandoned.')
    expect((await scanFirst({ view: 'design', system: 'inventory' }))?.value).not.toContain('combat:')
    const qa = (await scanFirst({ view: 'qa' }))?.value
    expect(qa).toContain('logic: unit test coverage for every acceptance criterion')
    expect(qa).toContain('visual: screenshots and lead sign-off; advisory evidence failures (project.local.yaml).')
    expect((await scanSecond({ view: 'qa' }))?.value).toContain('config: acceptance walk; automated test evidence optional.')

    const technicalGate = (await scanFirst({ view: 'gate', phase: 'technical-setup' }))?.value
    expect(technicalGate).toContain('Phase evidence for systems-design → technical-setup')
    expect(technicalGate).toContain('combat: full (system override); missing')
    await put(first, 'design/gdd/systems-index.md', [
      '# Systems',
      '| # | System Name | Category | Priority | Status | Design Doc | Depends On |',
      '|---|-------------|----------|----------|--------|------------|------------|',
      '| 1 | Combat | Core | MVP | In Review | [Combat](design/gdd/combat.md) | None |',
      '| 2 | Later system | UI | Alpha | Planned | — | None |',
    ].join('\n'))
    await put(first, 'design/gdd/combat.md', '# Combat\n## Overview\nThe attack has an anticipation phase.\n## Detailed Rules\nThe hit happens once.\n')
    const missingMvpSections = (await scanFirst({ view: 'gate', phase: 'technical-setup' }))?.value
    expect(missingMvpSections).toContain('[required, missing] MVP GDD for "Combat"')
    expect(missingMvpSections).toContain('[recommended, concern] System override without matching GDD: abandoned')
    expect(missingMvpSections).not.toContain('MVP GDD for "Later system"')
    const gate = (await scanFirst({ view: 'gate' }))?.value
    expect(gate).toContain('Phase evidence for polish → release')
    expect(gate).toContain('Phase preflight: FAIL')
    await put(second, 'project.yaml', 'engine: { name: Unity }\nproject: { stage: Concept }\nmodes: { workflow: minimal }\n')
    const minimalStage = (await scanSecond({ view: 'stage' }))?.value
    expect(minimalStage).toContain('Observed stage: Pre-Production')
    expect(minimalStage).toContain('Stage confidence: PASS')
    expect(minimalStage).toContain('Minimal workflows can progress without advancing the recorded phase.')
    expect(minimalStage).not.toContain('Sprint plans')

    await put(first, 'production/qa/smoke-2026-12-07.md', '**Argument**: quick\n### Verdict: PASS (quick — coverage skipped)\n')
    expect((await scanFirst({ view: 'gate' }))?.value).toContain('Phase preflight: FAIL')
    await put(first, 'production/qa/smoke-2026-12-08.md', '### Verdict: PASS\n')
    const afterSmoke = (await scanFirst({ view: 'gate' }))?.value
    expect(afterSmoke).toContain('[required, present] Latest dated smoke report "smoke-2026-12-08.md"')
    expect(afterSmoke).toContain('Phase preflight: NOT ASSESSED')
    expect(afterSmoke).toContain('Match the smoke report to the current build')
    const gates = 'production/gates/release.json'
    const required = ['smoke-current', 'release-bugs', 'release-scope', 'release-security',
      'director-technical-director', 'director-producer']
    const row = (id: string, result = 'pass') => ({ id, result, note: 'Reviewed the current fixture build.' })
    const record = async (assessments: ReturnType<typeof row>[]) => {
      await put(first, gates, JSON.stringify({ version: 1, from: 'polish', target: 'release', assessments }))
      return (await scanFirst({ view: 'gate' }))?.value
    }
    expect(afterSmoke).toContain('Director panel: technical-director, producer (2/4)')
    expect(await record(required.map(id => row(id)))).toContain('Phase preflight: PASS')
    const pending = await record([row('director-producer', 'concern')])
    expect(pending).toContain('Phase preflight: CONCERNS')
    expect(pending).toContain('Stage change eligibility: Blocked')
    const withConcern = await record(required.map(id => row(id, id === 'director-producer' ? 'concern' : 'pass')))
    expect(withConcern).toContain('Requires the user to accept every concern and confirm the stage change')
    expect(await record([row('director-producer', 'concern'), row('release-bugs', 'fail')])).toContain('Phase preflight: FAIL')
    expect(await record([row('release-bugs'), row('release-bugs')])).toContain('Could not assess production/gates/release.json')
    expect(await record([...required.map(id => row(id)), row('director-art-director')])).toContain('Phase preflight: NOT ASSESSED')
    expect((await scanSecond({ view: 'gate', phase: 'release' }))?.value).not.toContain('Reviewed the current fixture build.')
    expect((await scanSecond({ view: 'gate', phase: 'technical-setup' }))?.value).toContain('NOT APPLICABLE')
    expect((await scanSecond({ view: 'gate', phase: 'systems-design' }))?.value).toContain('Phase preflight: FAIL')
    if (process.platform !== 'win32') await rm(join(second, 'design/game-brief.md'))
    await put(second, 'design/game-brief.md', '# Brief\n<!-- TODO only -->\n')
    expect((await scanSecond({ view: 'gate', phase: 'systems-design' }))?.value).toContain('Phase preflight: NOT ASSESSED')
    await put(second, 'design/game-brief.md', '# Brief\nA player recovers after one input.\n')
    expect((await scanSecond({ view: 'gate', phase: 'systems-design' }))?.value).toContain('Phase preflight: PASS')
    expect((await scanSecond({ view: 'gate', phase: 'concept' }))?.isError).toBe(true)

    await studio.dispose()
    expect((await scanFirst({ path: 'minimal' }))?.isError).toBe(true)
  } finally {
    await ctx.fiber.dispose()
    await rm(root, { recursive: true, force: true })
  }
})

it('checks selected committed artifacts and keeps manual observations from passing a requirement', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-artifact-commit-'))
  const game = join(root, 'games', 'first')
  const sibling = join(root, 'games', 'second')
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Game Studio', '-c', 'user.email=studio@example.test', ...args],
    { cwd: root, stdio: 'ignore' })
  const inspect = (...args: string[]) => spawnSync(process.execPath, [command, ...args], { cwd: game, encoding: 'utf8' })
  try {
    git('init', '-q')
    await put(game, '.claude/docs/technical-preferences.md', '- **Engine**: [TO BE CONFIGURED]\n')
    await put(game, 'prototypes/early/REPORT.md', '# Gameplay prototype\n')
    await put(sibling, 'design/game-brief.md', '# Sibling brief\n')
    await put(game, 'production/qa/playtests/one.md', '# Evidence 1\n')
    git('add', '.')
    git('commit', '-qm', 'Initial fixture')
    await put(game, 'design/game-brief.md', '# First brief\n')
    await put(game, '.claude/docs/technical-preferences.md', '- **Engine**: Godot 4.7\n')
    await put(game, 'prototypes/early/REPORT.md', '# Concept Prototype Report: test\n')
    await put(game, 'production/qa/playtests/two.md', '# Evidence 2\n')
    await put(game, 'production/qa/playtests/three.md', '# Evidence 3\n')

    expect(inspect('--head', '--path', 'minimal', '--require', 'minimal:game-brief')).toMatchObject({ status: 1 })
    expect(inspect('--head', '--path', 'minimal').stdout).toContain('minimal:engine-setup ABSENT')
    expect(inspect('--path', 'minimal').stdout).toContain('minimal:engine-setup PRESENT')
    expect(inspect('--path', 'minimal', '--require', 'minimal:story-done')).toMatchObject({ status: 1 })
    expect(inspect('--head', '--phase', 'missing')).toMatchObject({ status: 2 })
    expect(inspect('--head', '--phase', 'polish', '--require', 'polish:playtest-polish').stderr).toContain('SHORT')

    git('add', '.')
    git('commit', '-qm', 'Add approved artifacts')
    expect(inspect('--head', '--path', 'minimal', '--require', 'minimal:game-brief')).toMatchObject({ status: 0 })
    expect(inspect('--head', '--phase', 'polish', '--require', 'polish:playtest-polish')).toMatchObject({ status: 0 })

    const head = inspect('--head', '--json')
    expect(head.status).toBe(0)
    const report = JSON.parse(head.stdout) as { routeCount: number; rows: unknown[] }
    expect(report.routeCount).toBe(7)
    expect(report.rows).toContainEqual(expect.objectContaining({ status: 'PRESENT', glob: 'prototypes/*/REPORT.md' }))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
