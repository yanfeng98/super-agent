import { expect, it } from 'vitest'
import { resolveProjectSettings } from '../src/project-settings.ts'

it('merges repeated YAML maps and records local, shared, legacy, and rigor precedence', () => {
  const result = resolveProjectSettings({
    shared: { value: '\uFEFFmodes:\r\n   rigor: full\r\nmodes:\r\n   workflow: standard\r\n   automation: guided\r\nproject:\r\n   stage: Production\r\ntesting:\r\n   strict: true\r\nteam:\r\n   size: studio\r\nworkflow_overrides:\r\n   system_overrides:\r\n      combat: full\r\n      inventory: minimal\r\n' },
    local: { value: 'modes:\n  rigor: minimal\n  workflow: minimal\n  automation: unknown\n  review_mode: bad\nqa:\n  level: minimal\nteam:\n  size: small\ntesting:\n  strict:\n    integration: false\n' },
    review: { value: 'lean\n' },
    stage: { value: 'Concept\n' },
  })
  expect(result.rigor).toEqual({ value: 'full', source: 'project.yaml' })
  expect(result.workflow).toEqual({ value: 'standard', source: 'project.yaml' })
  expect(result.qa).toEqual({ value: 'full', source: 'rigor:full' })
  expect(result.density).toEqual({ value: 'thorough', source: 'rigor:full' })
  expect(result.granularity).toEqual({ value: 'fine', source: 'rigor:full' })
  expect(result.stage).toEqual({ value: 'Production', source: 'project.yaml' })
  expect(result.reviewMode).toEqual({ value: 'lean', source: 'production/review-mode.txt' })
  expect(result.teamSize).toEqual({ value: 'small', source: 'project.local.yaml' })
  expect(result.automation).toEqual({ value: 'guided', source: 'project.yaml' })
  expect(result.testing.logic).toEqual({ value: true, source: 'project.yaml testing.strict' })
  expect(result.testing.integration).toEqual({ value: false, source: 'project.local.yaml' })
  expect(result.overrides).toEqual(new Map([['combat', 'full'], ['inventory', 'minimal']]))
  expect(result.notes).toEqual(expect.arrayContaining([
    expect.stringContaining('repeated modes'),
    expect.stringContaining('ignored non-local setting modes.workflow'),
    expect.stringContaining('ignored non-local setting qa.level'),
    expect.stringContaining('invalid modes.automation'),
    expect.stringContaining('production/stage.txt disagree'),
  ]))
})

it('keeps legacy values and defaults when YAML is malformed or has invalid enums', () => {
  const settings = resolveProjectSettings({
    shared: { value: 'modes: [\n' },
    local: { value: 'testing:\n  strict:\n    logic: maybe\nfeatures:\n  read_guard: false\n' },
    review: {},
    stage: { value: 'Systems Design' },
  })
  expect(settings.workflow).toEqual({ value: 'minimal', source: 'rigor:minimal' })
  expect(settings.stage).toEqual({ value: 'Systems Design', source: 'production/stage.txt' })
  expect(settings.readGuard).toEqual({ value: false, source: 'project.local.yaml' })
  expect(settings.testing.logic.value).toBeUndefined()
  expect(settings.notes).toEqual(expect.arrayContaining([
    expect.stringContaining('project.yaml could not be read'),
    expect.stringContaining('invalid testing.strict.logic'),
  ]))
})
