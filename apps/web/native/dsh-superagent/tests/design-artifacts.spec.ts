/** The host's design writer: complete content at fixed paths, a refused incomplete artifact, and a real commit. */
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { SubprocessRuntime } from '@deepseek-ai/dsh-subprocess'
import { computeTranslationPairingRecord, parseTranslationPairingRecord, translationPairPaths }
  from '../../../../../scripts/translation-pairing-record.ts'
import { appendGlossary, commitDesignFiles, DesignSubmissionError, manifestPath, renderAdr, renderManifest, renderSpec, specPath,
  type DesignAdrDraft, type DesignSpecSections } from '../src/app/design-artifacts.ts'
import { parseHandoffManifest } from '../src/app/handoff.ts'

let dir: string
let repo: string
let config: string
const signal = new AbortController().signal
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'design-artifacts-'))
  repo = join(dir, 'repo')
  mkdirSync(repo)
  config = join(dir, 'gitconfig')
  writeFileSync(config, '[user]\n\tname = Test\n\temail = test@example.com\n')
})
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

/** Minimal SubprocessRuntime backed by child_process.spawn, used by `runAsWorker`. */
const subprocess = (): SubprocessRuntime => ({
  spawn: ({ argv, cwd }: { argv: readonly string[]; cwd: string }) => {
    const child = spawn(argv[0]!, argv.slice(1), { cwd,
      env: { ...process.env, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: '1' } })
    const output = { stdout: '', stderr: '' }
    child.stdout.on('data', chunk => { output.stdout += String(chunk) })
    child.stderr.on('data', chunk => { output.stderr += String(chunk) })
    const reader = (name: 'stdout' | 'stderr') => ({ readFrom: () => ({ text: output[name], nextOffset: 0, lossy: false }) })
    const done = new Promise(resolve => child.on('close', code => resolve({ exitCode: code, signal: null })))
    return { done, collected: { stdout: reader('stdout'), stderr: reader('stderr') } }
  },
}) as unknown as SubprocessRuntime

const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8',
  env: { ...process.env, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: '1' } }).trim()

const SPEC: DesignSpecSections = {
  problem_statement: 'Nothing reports broken relative links.', solution: 'Add a local link checker.',
  user_stories: '- As a contributor I see a broken link.', implementation_decisions: 'Read Git-tracked Markdown only.',
  testing_decisions: 'Black-box command tests.', out_of_scope: 'External links.', further_notes: 'None.',
}

describe('rendering a design submission', () => {
  it('renders the seven spec sections in order and refuses an empty one', () => {
    const spec = renderSpec('Local link check', SPEC)
    expect(spec.split('\n').filter(line => line.startsWith('## '))).toEqual(['## Problem Statement', '## Solution', '## User Stories',
      '## Implementation Decisions', '## Testing Decisions', '## Out of Scope', '## Further Notes'])
    expect(() => renderSpec(undefined, { ...SPEC, further_notes: '  ' })).toThrow('spec.sections.further_notes must not be empty')
  })

  it('appends glossary entries in the file format and refuses a duplicate or a file without Terms', () => {
    const existing = '# Glossary\n\n## Terms\n\n**Note** (笔记):\nA record.\n一条记录。\n'
    const { content, terms } = appendGlossary(existing, [{ term: 'Hit', term_zh: '命中', definition: 'A reported line.',
      definition_zh: '被报告的一行。', avoid: 'match, result' }])
    expect(terms).toEqual(['Hit'])
    expect(content).toContain('**Hit** (命中):\nA reported line.\n被报告的一行。\n_Avoid_: match, result')
    expect(content.startsWith(existing.trimEnd())).toBe(true)
    expect(() => appendGlossary(content, [{ term: 'hit', term_zh: '命中', definition: 'x', definition_zh: 'x' }]))
      .toThrow('already defines "hit"')
    expect(() => appendGlossary('# Glossary\n', [{ term: 'Hit', term_zh: '命中', definition: 'x', definition_zh: 'x' }]))
      .toThrow('no "## Terms" section')
  })

  it('writes an ADR triplet whose pairing record is exactly the repository gate\'s record', () => {
    const adr: DesignAdrDraft = {
      title: 'Match keywords literally', title_zh: '按字面匹配关键词',
      problem: 'A search must be explainable.\n\nA tokenizer hides why a line matched.',
      problem_zh: '搜索必须可解释。\n\n分词器会隐藏某行为何命中。',
      decision: 'Match each keyword as a literal substring.', decision_zh: '把每个关键词按字面子串匹配。',
      alternatives: '**Tokenized search.** It needs a tokenizer and a ranking model.', alternatives_zh: '**分词搜索。** 需要分词器和排序模型。',
      consequences: '- Output is predictable.\n- Chinese and English behave the same.', consequences_zh: '- 输出可预测。\n- 中英文行为一致。',
    }
    const rendered = renderAdr(adr, 'probe-decision', '2026-11-30')
    const paths = translationPairPaths(rendered.source)
    const en = rendered.files.find(file => file.path === paths.source)!.content
    const zh = rendered.files.find(file => file.path === paths.zh)!.content
    const meta = rendered.files.find(file => file.path === paths.meta)!.content
    const context = { repoRoot: join(dir, 'repo'), isTranslationPairSource: (): boolean => true, repositoryFileExists: (): boolean => true }
    const expected = computeTranslationPairingRecord(paths, en, zh, context)
    expect(parseTranslationPairingRecord(meta)).toEqual(expected)
    expect(en).toContain('English | [中文](2026-11-30-probe-decision.zh.md)')
    expect(zh).toContain('[English](2026-11-30-probe-decision.md) | 中文')
    // Bodies whose pairing hash depends on repository layout are refused instead of written with a wrong record.
    expect(() => renderAdr({ ...adr, problem: 'See [the spec](../spec.md).' }, 'probe-decision', '2026-11-30'))
      .toThrow('must not contain relative links')
    expect(() => renderAdr({ ...adr, problem: '## Extra heading' }, 'probe-decision', '2026-11-30')).toThrow('Markdown headings')
    expect(() => renderAdr({ ...adr, consequences: '- one\n\n- two' }, 'probe-decision', '2026-11-30')).toThrow('blank line inside a list')
  })

  it('renders a manifest the importer parses, refusing a bad dependency', () => {
    const source = renderManifest('notes-cli', [{ key: 'parser', title: 'Parse notes', worktree_name: 'notes-parser', depends_on: [],
      acceptance: ['A note parses into fields.'] }, { key: 'cli', title: 'Add the CLI', worktree_name: 'notes-cli',
      depends_on: ['parser'], acceptance: ['The CLI prints a note.'] }])
    expect(parseHandoffManifest(source)).toMatchObject({ feature: 'notes-cli', spec: specPath('notes-cli'),
      tickets: [{ key: 'parser' }, { key: 'cli', dependsOn: ['parser'] }] })
    expect(() => parseHandoffManifest(renderManifest('notes-cli', [{ key: 'cli', title: 'Add the CLI', worktree_name: 'notes-cli',
      depends_on: ['missing'], acceptance: ['x'] }]))).toThrow('not a ticket key')
    expect(manifestPath('notes-cli')).toBe('docs/specs/notes-cli/superagent.yml')
  })
})

describe('committing design files', () => {
  it('writes and commits exactly the submitted files, and keeps the commit when nothing changed', async () => {
    git(repo, 'init', '-q')
    writeFileSync(join(repo, 'README.md'), '# Notes\n')
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'base')
    const files = [{ path: 'docs/specs/notes-cli/spec.md', content: renderSpec('Notes CLI', SPEC) },
      { path: 'GLOSSARY.md', content: '# Glossary\n\n## Terms\n\n**Note** (笔记):\nA record.\n一条记录。\n' }]
    const first = await commitDesignFiles(subprocess(), repo, files, 'docs: specify notes-cli', signal)
    expect(first.commit).toBe(git(repo, 'rev-parse', 'HEAD'))
    expect(git(repo, 'log', '-1', '--format=%s')).toBe('docs: specify notes-cli')
    expect(git(repo, 'show', '--name-only', '--format=', 'HEAD').split('\n').sort())
      .toEqual(['GLOSSARY.md', 'docs/specs/notes-cli/spec.md'])
    expect(readFileSync(join(repo, 'docs/specs/notes-cli/spec.md'), 'utf8')).toContain('## Problem Statement')
    const second = await commitDesignFiles(subprocess(), repo, files, 'docs: specify notes-cli', signal)
    expect(second.commit).toBe(first.commit)
    expect(git(repo, 'rev-list', '--count', 'HEAD')).toBe('2')
  })

  it('restores the previous content when it cannot commit', async () => {
    // A directory that is not a git repository: the write happens, git refuses, and nothing half-written stays.
    mkdirSync(join(repo, 'docs'), { recursive: true })
    writeFileSync(join(repo, 'GLOSSARY.md'), '# Glossary\n\n## Terms\n')
    writeFileSync(join(repo, 'docs', 'kept.md'), 'kept\n')
    await expect(commitDesignFiles(subprocess(), repo, [
      { path: 'GLOSSARY.md', content: 'changed\n' },
      { path: 'docs/specs/new/spec.md', content: 'new\n' },
    ], 'docs: write', signal)).rejects.toThrow(DesignSubmissionError)
    expect(readFileSync(join(repo, 'GLOSSARY.md'), 'utf8')).toBe('# Glossary\n\n## Terms\n')
    expect(existsSync(join(repo, 'docs/specs/new/spec.md'))).toBe(false)
  })
})
