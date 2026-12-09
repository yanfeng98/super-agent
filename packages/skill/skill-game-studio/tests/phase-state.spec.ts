/** Verify that preparing a phase edit preserves unrelated configuration. */
import { expect, it } from 'vitest'
import { renderStageYaml } from '../src/phase-state.ts'

it('preserves existing scalar quoting, comments, other fields and CRLF', () => {
  const source = '# game\r\nproject:\r\n  stage: "Pre-Production"  # approved phase\r\n  name: Arena\r\nengine:\r\n  name: Godot\r\n'
  const updated = renderStageYaml(source, 'Production')
  expect(updated).toBe(source.replace('"Pre-Production"', '"Production"'))
  expect(renderStageYaml(updated, 'Production')).toBe(updated)
})

it('creates or inserts missing stage records while preserving surrounding blocks', () => {
  expect(renderStageYaml(undefined, 'Systems Design')).toBe('schema_version: 1\nproject:\n  stage: Systems Design\n')
  const withProject = 'project:\n    # name stays in place\n    name: Arena\nengine: {name: Web}\n'
  expect(renderStageYaml(withProject, 'Systems Design')).toBe(
    withProject.replace('    name: Arena', '    stage: Systems Design\n    name: Arena'),
  )
  const yamlDocument = 'framework: {version: "1"}\n...\n'
  expect(renderStageYaml(yamlDocument, 'Systems Design')).toBe(
    'framework: {version: "1"}\nproject:\n  stage: Systems Design\n...\n',
  )
  expect(() => renderStageYaml('project: Arena\n', 'Systems Design')).toThrow(/project settings map/u)
})
