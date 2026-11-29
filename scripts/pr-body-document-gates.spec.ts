/**
 * A Ticket branch that merges its `.dsh-superagent/pr/<ticket-id>.md` body into the target brings an agent-authored
 * Markdown record into the repository. That record must not fail documentation gates: it is not maintained prose, has no
 * bilingual counterpart, and may quote a commit, a historical repository, or a term the prose standard forbids.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isPrBodyPath, PR_BODY_PREFIX } from './repo-files.ts'
import {
  isTranslationPairingManifestExcluded,
  isTranslationScopeFile,
  parseTranslationPairingManifest,
  translationPairSourcePredicate,
} from './translation-pairing.ts'
import { findConcreteTermViolations } from './verify-concrete-terms.ts'
import { findUnavailableRepositoryReferences } from './verify-public-repository-links.ts'
import { findRepositoryReferences } from './verify-repository-references.ts'

const root = resolve(import.meta.dirname, '..')
const bodyPath = `${PR_BODY_PREFIX}ce167bf22b30b653b600c21b4db146c5.md`
const blockedTerm = 'prove' + 'nance'
const unavailableRepository = `${['deepseek', 'ai'].join('-')}/${['deepseek', 'harness', 'sdk'].join('-')}`
const commit = execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
/** Content a real worker can write into an eng-pr body: a commit, a historical link, forbidden prose, a split paragraph, a broken link. */
const body = [
  '## Summary', '',
  `The notes command now uses commit ${commit}.`, '',
  `See https://github.com/${unavailableRepository}/issues/1 for the removed surface.`, '',
  `${blockedTerm} names the old origin field.`, '',
  'A paragraph split across',
  'two physical lines and a [broken link](../../../missing.md).', '',
  '## Evidence', '', '- **Not applicable:** this Ticket changed no UI.',
].join('\n')

describe('merged PR bodies and documentation gates', () => {
  it('recognizes only the per-Ticket body directory, on POSIX and Windows', () => {
    expect(isPrBodyPath(bodyPath)).toBe(true)
    expect(isPrBodyPath(bodyPath.replaceAll('/', '\\'))).toBe(true)
    expect(isPrBodyPath(`${PR_BODY_PREFIX}nested/note.md`)).toBe(true)
    // A lookalike file or directory outside that exact directory stays maintained documentation.
    expect(isPrBodyPath('docs/pr-body.md')).toBe(false)
    expect(isPrBodyPath('.dsh-superagent/pr.md')).toBe(false)
    expect(isPrBodyPath('.dsh-superagent/prx/note.md')).toBe(false)
    expect(isPrBodyPath('docs/.dsh-superagent/pr/note.md')).toBe(false)
  })

  it('keeps the excluded body from tripping repository, link and concrete-term gates while the same text fails in a doc', () => {
    const commits = new Set([commit])
    // The adversarial text is genuinely a violation in maintained documentation.
    expect(findRepositoryReferences('docs/pr-body.md', body, commits)).not.toEqual([])
    expect(findUnavailableRepositoryReferences('docs/pr-body.md', body)).not.toEqual([])
    expect(findConcreteTermViolations('docs/pr-body.md', body)).not.toEqual([])
    // The same bytes on a merged PR body are an agent-authored record, not maintained documentation.
    expect(findRepositoryReferences(bodyPath, body, commits)).toEqual([])
    expect(findUnavailableRepositoryReferences(bodyPath, body)).toEqual([])
    expect(findConcreteTermViolations(bodyPath, body)).toEqual([])
    // The exclusion stays inside that directory: its lookalike sibling is still checked as maintained source.
    expect(findRepositoryReferences('.dsh-superagent/prx/note.md', body, commits)).not.toEqual([])
    expect(findUnavailableRepositoryReferences('.dsh-superagent/prx/note.md', body)).not.toEqual([])
    expect(findConcreteTermViolations('.dsh-superagent/prx/note.md', body)).not.toEqual([])
  })

  it('has no bilingual pairing requirement and no documentation budget', () => {
    const manifest = parseTranslationPairingManifest(readFileSync(resolve(root, 'scripts/translation-pairing.manifest.json'), 'utf8'))
    expect(isTranslationPairingManifestExcluded(bodyPath, manifest)).toBe(true)
    expect(translationPairSourcePredicate(manifest)(bodyPath)).toBe(false)
    expect(isTranslationScopeFile(bodyPath)).toBe(false)
    const budgets = JSON.parse(readFileSync(resolve(root, 'scripts/doc-budgets.manifest.json'), 'utf8')) as Record<string, number>
    expect(Object.keys(budgets).some(path => isPrBodyPath(path))).toBe(false)
  })
})
