/** Definition validation: duplicate ids, unknown categories, dangling edges, cycles, and idempotent keys. */
import { describe, expect, it } from 'vitest'
import { ToolArgsError } from '@deepseek-ai/dsh-tools'
import {
  definitionFingerprint,
  initialNodeStates,
  validateDefinition,
} from '../src/definition.ts'

const node = (id: string, dependsOn?: string[]) => ({
  id,
  prompt: `Do ${id}`,
  ...dependsOn === undefined ? {} : { dependsOn },
})

const valid = () => ({
  key: 'review-batch',
  name: 'Review the batch',
  nodes: [node('a'), node('b', ['a'])],
})

function violation(input: unknown): string {
  try {
    validateDefinition(input)
  } catch (error) {
    expect(error).toBeInstanceOf(ToolArgsError)
    expect((error as ToolArgsError).code).toBe('INVALID_ARGS')
    return (error as ToolArgsError).message
  }
  throw new Error('expected validateDefinition to reject the input')
}

describe('validateDefinition', () => {
  it('accepts a valid definition and normalizes optional fields', () => {
    expect(validateDefinition(valid())).toEqual({
      key: 'review-batch',
      name: 'Review the batch',
      nodes: [
        { id: 'a', prompt: 'Do a' },
        { id: 'b', prompt: 'Do b', dependsOn: ['a'] },
      ],
    })
  })

  it('rejects a duplicate node id before start', () => {
    expect(violation({ ...valid(), nodes: [node('a'), node('a')] })).toContain('duplicate node id "a"')
  })

  it('rejects an unknown category before start with the allowed ids', () => {
    const message = violation({
      ...valid(),
      nodes: [{ ...node('a'), category: 'not-a-category' }],
    })
    expect(message).toContain('definition.nodes[0].category')
    expect(message).toContain('system-design')
    expect(message).toContain('writing')
  })

  it('accepts every canonical delegation category', () => {
    const categories = [
      'system-design', 'creative', 'deep-analysis', 'quick-task', 'hard-reasoning',
      'general-complex', 'general-simple', 'ui-design', 'writing',
    ]
    const definition = validateDefinition({
      ...valid(),
      nodes: categories.map((category, index) => ({ ...node(`n${index}`), category })),
    })
    expect(definition.nodes.map(entry => entry.category)).toEqual(categories)
  })

  it('rejects a dangling dependsOn reference before start', () => {
    expect(violation({ ...valid(), nodes: [node('a'), node('b', ['missing'])] }))
      .toContain('depends on unknown node "missing"')
  })

  it('rejects a dependency cycle and a self-dependency before start', () => {
    expect(violation({ ...valid(), nodes: [node('a', ['b']), node('b', ['a'])] }))
      .toContain('dependency cycle')
    expect(violation({ ...valid(), nodes: [node('a', ['a'])] }))
      .toContain('dependency cycle')
  })

  it('rejects missing keys, names, prompts, and non-array nodes', () => {
    expect(violation({ ...valid(), key: '' })).toContain('definition.key')
    expect(violation({ ...valid(), name: '' })).toContain('definition.name')
    expect(violation({ ...valid(), nodes: [] })).toContain('non-empty array')
    expect(violation({ ...valid(), nodes: [{ id: 'a' }] })).toContain('definition.nodes[0].prompt')
    expect(violation({ ...valid(), nodes: 'a' })).toContain('definition.nodes')
  })

  it('rejects malformed decisions before a run starts', () => {
    expect(violation({ ...valid(), decisions: [{ id: 'scope' }] })).toContain('decisions[0].question')
    expect(violation({ ...valid(), decisions: [{ id: 'scope', question: 'q' }, { id: 'scope', question: 'q2' }] }))
      .toContain('duplicate id "scope"')
  })

  it('accepts decisions with options and a header', () => {
    const definition = validateDefinition({
      ...valid(),
      decisions: [{
        id: 'scope',
        question: 'Approve this scope?',
        header: 'Confirm',
        options: [{ label: 'Proceed', description: 'Run the nodes' }],
      }],
    })
    expect(definition.decisions?.[0]?.options?.[0]?.label).toBe('Proceed')
  })
})

describe('definition helpers', () => {
  it('builds pending node states with definition metadata', () => {
    const definition = validateDefinition({
      ...valid(),
      nodes: [{ ...node('a'), category: 'quick-task', label: 'First' }],
    })
    expect(initialNodeStates(definition)).toEqual([{
      id: 'a',
      status: 'pending',
      dependsOn: [],
      category: 'quick-task',
      label: 'First',
    }])
  })

  it('computes a stable fingerprint independent of dependsOn order', () => {
    const base = validateDefinition(valid())
    const reordered = validateDefinition({
      ...valid(),
      nodes: [node('a', ['b', 'c']), node('b'), node('c')],
    })
    const reorderedAgain = validateDefinition({
      ...valid(),
      nodes: [node('a', ['c', 'b']), node('b'), node('c')],
    })
    expect(definitionFingerprint(reordered)).toBe(definitionFingerprint(reorderedAgain))
    expect(definitionFingerprint(base)).not.toBe(definitionFingerprint(reordered))
  })

  it('normalizes load_skills but excludes it from the fingerprint', () => {
    const base = validateDefinition({ ...valid(), nodes: [node('a')] })
    const withSkills = validateDefinition({
      ...valid(),
      nodes: [{ ...node('a'), load_skills: ['migration-review'] }],
    })
    expect(withSkills.nodes[0]?.loadSkills).toEqual(['migration-review'])
    expect(definitionFingerprint(withSkills)).toBe(definitionFingerprint(base))
  })
})
