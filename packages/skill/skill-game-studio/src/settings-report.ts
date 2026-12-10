/** Model-visible project settings and migration diagnostics. */
import { LOCAL_SETTING_NAMES } from './project-settings.ts'
import type { ProjectSettings } from './project-settings.ts'

/**
 * Format the settings which influence a Studio workflow in the current workspace.
 * @param settings - Resolved, validated values and where each one came from.
 * @returns A report without arbitrary YAML content or credentials.
 */
export function formatProjectSettings(settings: ProjectSettings): string {
  const scalarText = (value: unknown): string =>
    typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : 'unset'
  const setting = (key: string, input: { value: unknown; source: string }) => {
    const value = Array.isArray(input.value) ? input.value.map(scalarText).join(', ') || 'empty' : scalarText(input.value)
    return `${key} = ${value} (${input.source})`
  }
  const override = [...settings.overrides].slice(0, 32).map(([system, tier]) => `${system}=${tier}`)
  const notes = settings.notes.slice(0, 20)
  return [
    'Game Studio project settings',
    setting('modes.rigor', settings.rigor),
    setting('modes.workflow', settings.workflow),
    setting('project.stage', settings.stage),
    setting('docs.density', settings.density),
    setting('qa.level', settings.qa),
    setting('modes.story_granularity', settings.granularity),
    setting('modes.review_mode', settings.reviewMode),
    setting('team.size', settings.teamSize),
    setting('modes.automation', settings.automation),
    setting('modes.automation_always_ask', settings.alwaysAsk),
    ...Object.entries(settings.testing).map(([type, input]) => setting(`testing.strict.${type}`, input)),
    setting('performance.enforce', settings.performance),
    setting('features.read_guard', settings.readGuard),
    settings.readGuardKb.value === undefined ? 'features.read_guard_kb = unset (bundle read budget)'
      : setting('features.read_guard_kb', settings.readGuardKb),
    setting('features.session_state', settings.sessionState),
    setting('features.token_budget_warn_at', settings.tokenBudget),
    setting('updates.check', settings.updates),
    `workflow_overrides = edge_cases:${settings.edgeCases}, tuning_knobs:${settings.tuningKnobs}, art_bible_strict:${settings.artBibleStrict}`,
    ...(override.length ? [`System tiers from project.yaml: ${override.join(', ')}.`] : []),
    ...(settings.overrides.size > override.length ? [`${settings.overrides.size - override.length} additional tier overrides omitted.`] : []),
    `Local override keys: ${LOCAL_SETTING_NAMES.join(', ')}.`,
    ...notes,
    ...(settings.notes.length > notes.length ? [`${settings.notes.length - notes.length} additional settings diagnostics omitted.`] : []),
  ].join('\n')
}

/**
 * Describe story evidence and failure treatment under the selected QA settings.
 * @param settings - Resolved QA tier and per-type strictness.
 * @returns Evidence requirements for story planning and QA review.
 */
export function formatQaPlan(settings: ProjectSettings): string {
  const qa = settings.qa.value
  const full = qa === 'full'
  const minimal = qa === 'minimal'
  const requirements = {
    logic: minimal ? 'acceptance walk' : full ? 'unit test coverage for every acceptance criterion' : 'unit test',
    integration: minimal ? 'acceptance walk' : full ? 'integration test or playtest plus regression coverage' : 'integration test or playtest record',
    visual: 'screenshots and lead sign-off',
    ui: 'screenshots for each changed screen',
    config: minimal ? 'acceptance walk' : full ? 'smoke check required' : 'smoke check recommended',
  }
  const lines = [`QA evidence at ${qa} (${settings.qa.source})`]
  for (const type of ['logic', 'integration', 'visual', 'ui', 'config'] as const) {
    const strict = settings.testing[type]
    const waived = minimal && type !== 'visual' && type !== 'ui'
    const blocking = strict.value ?? (type !== 'config' || full)
    const failures = waived ? 'automated test evidence optional'
      : `${blocking ? 'blocking' : 'advisory'} evidence failures (${strict.value === undefined ? 'tier default' : strict.source})`
    lines.push(`${type}: ${requirements[type]}; ${failures}.`)
  }
  lines.push(full ? 'Prepare regression coverage by Production.' : minimal
    ? 'A phase build-health smoke check still applies wherever its criteria require one.'
    : 'Prepare a regression suite by Polish.')
  return lines.join('\n')
}
