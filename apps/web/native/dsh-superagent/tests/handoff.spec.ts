import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { HandoffManifestError, parseHandoffManifest, type HandoffProblem } from '../src/app/handoff.ts'

const sample = fileURLToPath(new URL('./fixtures/handoff/checkout.yml', import.meta.url))

/** Parses `source` and returns the problems it was rejected with. */
function rejection(source: string): HandoffManifestError {
  try {
    parseHandoffManifest(source)
  } catch (error) {
    if (error instanceof HandoffManifestError) return error
    throw error
  }
  throw new Error('Expected the handoff manifest to be rejected')
}

/** The problems of a rejected manifest. */
const problems = (source: string): readonly HandoffProblem[] => rejection(source).problems

/** One ticket entry in a manifest that is otherwise valid. */
function withTickets(entries: string): string {
  return `feature: sample\nspec: docs/specs/sample/spec.md\ntickets:\n${entries}`
}

describe('parseHandoffManifest', () => {
  it('parses a confirmed manifest into its ticket creation plan', async () => {
    expect(parseHandoffManifest(await readFile(sample, 'utf8'))).toEqual({
      feature: 'checkout-redesign',
      spec: 'docs/specs/checkout-redesign/spec.md',
      source: 'spec',
      tickets: [
        {
          key: 'schema',
          title: 'Add the checkout schema',
          worktreeName: 'checkout-schema',
          dependsOn: [],
          acceptance: ['The migration applies to an existing database.', 'Saving and reloading an order preserves every field.'],
        },
        {
          key: 'api',
          title: 'Expose checkout through the API',
          worktreeName: 'checkout-api',
          dependsOn: ['schema'],
          acceptance: ['A client can create and fetch an order.'],
        },
      ],
    })
  })

  it('marks a retrospective manifest as retro and parses its entries', () => {
    const plan = parseHandoffManifest([
      'feature: retro-2026-11-28', 'spec: docs/specs/retro-2026-11-28/retro.md', 'source: retro', 'tickets:',
      '  - key: checkbox', '    title: Check the shipped handoff example', '    worktree_name: retro-example-check',
      '    depends_on: []', '    acceptance: [The example parses.]',
    ].join('\n'))
    expect(plan.source).toBe('retro')
    expect(plan.tickets.map(ticket => ticket.key)).toEqual(['checkbox'])
  })

  it('rejects a source the contract does not name', () => {
    expect(problems(withTickets('  - key: one\n    title: One\n    worktree_name: one\n    depends_on: []\n    acceptance: [ok]\n')
      .replace('feature: sample', 'feature: sample\nsource: incident')))
      .toContainEqual(expect.objectContaining({ code: 'invalid-source', path: '$.source' }))
  })

  it('rejects a source that is not a string', () => {
    expect(problems(withTickets('  - key: one\n    title: One\n    worktree_name: one\n    depends_on: []\n    acceptance: [ok]\n')
      .replace('feature: sample', 'feature: sample\nsource: true')))
      .toContainEqual(expect.objectContaining({ code: 'wrong-type', path: '$.source' }))
  })

  it('keeps manifest order and resolves dependency keys, not the order the dependencies would suggest', () => {
    const plan = parseHandoffManifest(withTickets([
      '  - key: ui',
      '    title: Build the checkout page',
      '    worktree_name: checkout-ui',
      '    depends_on: [api]',
      '    acceptance: [The page renders the order form.]',
      '  - key: api',
      '    title: Expose checkout through the API',
      '    worktree_name: checkout-api',
      '    depends_on: []',
      '    acceptance: [A client can create an order.]',
    ].join('\n')))
    expect(plan.tickets.map(ticket => ticket.key)).toEqual(['ui', 'api'])
    expect(plan.tickets[0]!.dependsOn).toEqual(['api'])
    expect(plan.tickets[1]!.dependsOn).toEqual([])
  })

  it('reports every bad field across entries instead of stopping at the first', () => {
    const error = rejection(withTickets([
      '  - key: schema',
      '    title: Add the checkout schema',
      '    depends_on: []',
      '    acceptance: [The migration applies.]',
      '  - key: api',
      '    title: Expose checkout through the API',
      '    worktree_name: Bad_Name',
      '    depends_on: []',
      '    acceptance: [A client can create an order.]',
    ].join('\n')))
    expect(error.problems).toEqual([
      expect.objectContaining({ code: 'missing-field', path: '$.tickets[0].worktree_name' }),
      expect.objectContaining({ code: 'invalid-worktree-name', path: '$.tickets[1].worktree_name' }),
    ])
    for (const problem of error.problems) expect(error.message).toContain(problem.message)
  })

  it('reports every relation problem it finds', () => {
    const error = rejection(withTickets([
      '  - key: schema',
      '    title: Add the checkout schema',
      '    worktree_name: checkout',
      '    depends_on: [api]',
      '    acceptance: [The migration applies.]',
      '  - key: api',
      '    title: Expose checkout through the API',
      '    worktree_name: checkout',
      '    depends_on: [schema, missing]',
      '    acceptance: [A client can create an order.]',
    ].join('\n')))
    expect(error.problems).toEqual([
      expect.objectContaining({ code: 'duplicate-worktree-name', path: '$.tickets[1].worktree_name' }),
      expect.objectContaining({ code: 'unknown-dependency', path: '$.tickets[1].depends_on[1]' }),
      expect.objectContaining({ code: 'dependency-cycle' }),
    ])
  })

  it('rejects a duplicate ticket key', () => {
    const [reported] = problems(withTickets([
      '  - key: schema',
      '    title: Add the checkout schema',
      '    worktree_name: checkout-schema',
      '    depends_on: []',
      '    acceptance: [The migration applies.]',
      '  - key: schema',
      '    title: Expose checkout through the API',
      '    worktree_name: checkout-api',
      '    depends_on: []',
      '    acceptance: [A client can create an order.]',
    ].join('\n')))
    expect(reported).toMatchObject({ code: 'duplicate-key', path: '$.tickets[1].key' })
    expect(reported!.message).toContain('"schema"')
  })

  it('rejects a duplicate worktree name', () => {
    const [reported] = problems(withTickets([
      '  - key: schema',
      '    title: Add the checkout schema',
      '    worktree_name: checkout',
      '    depends_on: []',
      '    acceptance: [The migration applies.]',
      '  - key: api',
      '    title: Expose checkout through the API',
      '    worktree_name: checkout',
      '    depends_on: []',
      '    acceptance: [A client can create an order.]',
    ].join('\n')))
    expect(reported).toMatchObject({ code: 'duplicate-worktree-name', path: '$.tickets[1].worktree_name' })
  })

  it('rejects a dependency that is not a ticket key', () => {
    const [reported] = problems(withTickets([
      '  - key: api',
      '    title: Expose checkout through the API',
      '    worktree_name: checkout-api',
      '    depends_on: [schema]',
      '    acceptance: [A client can create an order.]',
    ].join('\n')))
    expect(reported).toMatchObject({ code: 'unknown-dependency', path: '$.tickets[0].depends_on[0]' })
    expect(reported!.message).toContain('"schema"')
  })

  it('rejects a ticket that depends on itself', () => {
    const [reported] = problems(withTickets([
      '  - key: schema',
      '    title: Add the checkout schema',
      '    worktree_name: checkout-schema',
      '    depends_on: [schema]',
      '    acceptance: [The migration applies.]',
    ].join('\n')))
    expect(reported).toMatchObject({ code: 'self-dependency', path: '$.tickets[0].depends_on[0]' })
  })

  it('rejects a dependency cycle and names the keys along it', () => {
    const [reported] = problems(withTickets([
      '  - key: schema',
      '    title: Add the checkout schema',
      '    worktree_name: checkout-schema',
      '    depends_on: [api]',
      '    acceptance: [The migration applies.]',
      '  - key: api',
      '    title: Expose checkout through the API',
      '    worktree_name: checkout-api',
      '    depends_on: [ui]',
      '    acceptance: [A client can create an order.]',
      '  - key: ui',
      '    title: Build the checkout page',
      '    worktree_name: checkout-ui',
      '    depends_on: [schema]',
      '    acceptance: [The page renders the order form.]',
    ].join('\n')))
    expect(reported).toMatchObject({ code: 'dependency-cycle' })
    expect(reported!.message).toContain('api -> ui -> schema -> api')
  })

  it('reports each dependency cycle it reaches', () => {
    const found = problems(withTickets([
      '  - key: schema',
      '    title: Add the checkout schema',
      '    worktree_name: checkout-schema',
      '    depends_on: [api]',
      '    acceptance: [The migration applies.]',
      '  - key: api',
      '    title: Expose checkout through the API',
      '    worktree_name: checkout-api',
      '    depends_on: [schema]',
      '    acceptance: [A client can create an order.]',
      '  - key: page',
      '    title: Build the checkout page',
      '    worktree_name: checkout-page',
      '    depends_on: [jobs]',
      '    acceptance: [The page renders the order form.]',
      '  - key: jobs',
      '    title: Run checkout jobs',
      '    worktree_name: checkout-jobs',
      '    depends_on: [page]',
      '    acceptance: [A job records the order.]',
    ].join('\n'))).filter(problem => problem.code === 'dependency-cycle')
    expect(found).toHaveLength(2)
  })

  it('reports a duplicate key without deriving a cycle from the ambiguous graph', () => {
    const error = rejection(withTickets([
      '  - key: schema',
      '    title: Add the checkout schema',
      '    worktree_name: checkout-schema',
      '    depends_on: [api]',
      '    acceptance: [The migration applies.]',
      '  - key: api',
      '    title: Expose checkout through the API',
      '    worktree_name: checkout-api',
      '    depends_on: [schema]',
      '    acceptance: [A client can create an order.]',
      '  - key: schema',
      '    title: Add the checkout schema again',
      '    worktree_name: checkout-schema-again',
      '    depends_on: []',
      '    acceptance: [The migration applies again.]',
    ].join('\n')))
    expect(error.problems.map(problem => problem.code)).toEqual(['duplicate-key'])
  })

  it('rejects a manifest whose root is not a mapping', () => {
    expect(problems('- feature\n- spec\n')).toEqual([
      { code: 'not-mapping', path: '$', message: 'The handoff manifest must be a YAML mapping' },
    ])
  })

  it('rejects malformed YAML with the parser detail', () => {
    const [reported] = problems('feature: [checkout\n')
    expect(reported).toMatchObject({ code: 'invalid-yaml', path: '$' })
    expect(reported!.message).toContain('not valid YAML')
  })

  it.each([
    ['feature', 'spec: docs/specs/sample/spec.md\ntickets: []\n', '$.feature'],
    ['spec', 'feature: sample\ntickets: []\n', '$.spec'],
    ['tickets', 'feature: sample\nspec: docs/specs/sample/spec.md\n', '$.tickets'],
    ['key', withTickets('  - title: One\n    worktree_name: one\n    depends_on: []\n    acceptance: [ok]\n'), '$.tickets[0].key'],
    ['title', withTickets('  - key: one\n    worktree_name: one\n    depends_on: []\n    acceptance: [ok]\n'), '$.tickets[0].title'],
    ['worktree_name', withTickets('  - key: one\n    title: One\n    depends_on: []\n    acceptance: [ok]\n'), '$.tickets[0].worktree_name'],
    ['depends_on', withTickets('  - key: one\n    title: One\n    worktree_name: one\n    acceptance: [ok]\n'), '$.tickets[0].depends_on'],
    ['acceptance', withTickets('  - key: one\n    title: One\n    worktree_name: one\n    depends_on: []\n'), '$.tickets[0].acceptance'],
  ])('rejects a manifest missing %s', (_field, source, path) => {
    expect(problems(source)).toContainEqual(expect.objectContaining({ code: 'missing-field', path }))
  })

  it.each([
    ['an uppercase feature slug', 'feature: Checkout\nspec: docs/specs/checkout/spec.md\ntickets: []\n', 'invalid-feature', '$.feature'],
    ['an uppercase ticket key', withTickets('  - key: Schema\n    title: One\n    worktree_name: one\n    depends_on: []\n    acceptance: [ok]\n'),
      'invalid-key', '$.tickets[0].key'],
    ['a non-kebab worktree name',
      withTickets('  - key: one\n    title: One\n    worktree_name: checkout_schema\n    depends_on: []\n    acceptance: [ok]\n'),
      'invalid-worktree-name', '$.tickets[0].worktree_name'],
    ['a worktree name over four words',
      withTickets('  - key: one\n    title: One\n    worktree_name: one-two-three-four-five\n    depends_on: []\n    acceptance: [ok]\n'),
      'invalid-worktree-name', '$.tickets[0].worktree_name'],
    ['a worktree name over 32 characters',
      withTickets(`  - key: one\n    title: One\n    worktree_name: ${'a'.repeat(33)}\n    depends_on: []\n    acceptance: [ok]\n`),
      'invalid-worktree-name', '$.tickets[0].worktree_name'],
    ['an empty title', withTickets('  - key: one\n    title: "  "\n    worktree_name: one\n    depends_on: []\n    acceptance: [ok]\n'),
      'empty-field', '$.tickets[0].title'],
    ['an empty acceptance criterion',
      withTickets('  - key: one\n    title: One\n    worktree_name: one\n    depends_on: []\n    acceptance: [""]\n'),
      'empty-field', '$.tickets[0].acceptance[0]'],
  ])('rejects %s', (_name, source, code, path) => {
    expect(problems(source)).toContainEqual(expect.objectContaining({ code, path }))
  })

  it.each([
    ['at the manifest root', withTickets('  - key: one\n    title: One\n    worktree_name: one\n    depends_on: []\n    acceptance: [ok]\n')
      .replace('feature: sample', 'feature: sample\nowner: someone'), '$.owner'],
    ['on a ticket',
      withTickets('  - key: one\n    title: One\n    worktree_name: one\n    depends_on: []\n    acceptance: [ok]\n    priority: high\n'),
      '$.tickets[0].priority'],
  ])('rejects an unknown field %s instead of dropping it', (_place, source, path) => {
    expect(problems(source)).toContainEqual(expect.objectContaining({ code: 'unknown-field', path }))
  })

  it.each([
    ['a tickets value that is not a list', withTickets('key: one\n'), '$.tickets'],
    ['a depends_on value that is not a list',
      withTickets('  - key: one\n    title: One\n    worktree_name: one\n    depends_on: schema\n    acceptance: [ok]\n'),
      '$.tickets[0].depends_on'],
    ['an acceptance value that is not a list',
      withTickets('  - key: one\n    title: One\n    worktree_name: one\n    depends_on: []\n    acceptance: ok\n'),
      '$.tickets[0].acceptance'],
  ])('rejects %s', (_name, source, path) => {
    expect(problems(source)).toContainEqual(expect.objectContaining({ code: 'wrong-type', path }))
  })

  it('rejects a ticket entry that is not a mapping', () => {
    expect(problems(withTickets('  - one\n'))).toContainEqual(expect.objectContaining({ code: 'not-mapping', path: '$.tickets[0]' }))
  })
})
