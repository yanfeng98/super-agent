/**
 * Host-side writing of a design Ticket's documents: validates the structured content a design session submits, renders the
 * files at their fixed repository paths, and commits exactly those files on the Ticket branch. The session never writes a
 * file or runs git, so this module owns every path a design submission can reach.
 */
import { createHash } from 'node:crypto'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import type { SubprocessRuntime } from '@deepseek-ai/dsh-subprocess'
import { runAsWorker } from '../infra/environment.ts'

/** A lowercase kebab-case identifier: a feature slug, a ticket key or a derived filename slug. */
export const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u
/** Where the host writes design documents, relative to the Ticket worktree. */
export const SPEC_DIR = 'docs/specs'
/** The glossary the host appends first-seen terms to. */
export const GLOSSARY_PATH = 'GLOSSARY.md'
/** The Agent Note folder a design ADR goes to. */
export const ADR_DIR = '.agents/notes/implemented/process'
/** The seven spec sections, in the order the eng-to-spec contract requires. */
export const SPEC_SECTIONS = [
  ['problem_statement', 'Problem Statement'], ['solution', 'Solution'], ['user_stories', 'User Stories'],
  ['implementation_decisions', 'Implementation Decisions'], ['testing_decisions', 'Testing Decisions'],
  ['out_of_scope', 'Out of Scope'], ['further_notes', 'Further Notes'],
] as const
/** The length limit of a commit subject, so a title cannot grow the branch's history beyond reason. */
const COMMIT_SUBJECT = 120
const TIMEOUT_MS = 30_000

/** The seven spec sections a design session submits; every one is required and non-empty. */
export interface DesignSpecSections {
  problem_statement: string
  solution: string
  user_stories: string
  implementation_decisions: string
  testing_decisions: string
  out_of_scope: string
  further_notes: string
}

/** One first-seen term, with the definitions the glossary's English/Chinese entry format holds. */
export interface DesignGlossaryEntry {
  term: string
  term_zh: string
  definition: string
  definition_zh: string
  avoid?: string
}

/** One ADR draft, with both language versions' titles and sections. */
export interface DesignAdrDraft {
  title: string
  title_zh: string
  problem: string
  problem_zh: string
  decision: string
  decision_zh: string
  alternatives: string
  alternatives_zh: string
  consequences: string
  consequences_zh: string
}

/** One handoff manifest entry, exactly the fields the manifest contract carries. */
export interface DesignManifestTicketInput {
  key: string
  title: string
  worktree_name: string
  depends_on: string[]
  acceptance: string[]
}

/** The structured content a design session submits, by kind. */
export type DesignSubmission =
  | { kind: 'spec'; feature: string; title?: string; sections: DesignSpecSections }
  | { kind: 'glossary'; entries: DesignGlossaryEntry[] }
  | { kind: 'adr'; adr: DesignAdrDraft }
  | { kind: 'manifest'; feature: string; tickets: DesignManifestTicketInput[] }

/** One file the host is about to write, and its complete content. */
export interface DesignFile { path: string; content: string }

/** Why a design submission was refused, before any file is written. */
export class DesignSubmissionError extends Error {
  constructor(message: string) { super(message); this.name = 'DesignSubmissionError' }
}
/** Refuse a submission with one actionable sentence. */
const refuse = (message: string): never => { throw new DesignSubmissionError(message) }
/** A trimmed string, or a refusal naming the field that is empty. */
const required = (value: string, field: string): string => {
  const text = value.trim()
  return text || refuse(`${field} must not be empty`)
}

/** The slug a title contributes to an ADR filename. */
export function adrSlug(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-|-$/gu, '').slice(0, 80)
}

/**
 * Renders the spec file: the optional title, then the seven sections in contract order.
 * @throws DesignSubmissionError when a section is empty or the title is not one line.
 */
export function renderSpec(title: string | undefined, sections: DesignSpecSections): string {
  const titleText = title?.trim()
  if (titleText && /[\r\n]/u.test(titleText)) refuse('spec.title must be one line')
  const head = titleText ? `# ${titleText}\n\n` : ''
  return `${head}${SPEC_SECTIONS.map(([field, heading]) => `## ${heading}\n\n${required(sections[field], `spec.sections.${field}`)}`)
    .join('\n\n')}\n`
}

/** Whether the glossary already defines `term`, so a submission cannot write a duplicate entry. */
export function glossaryHasTerm(glossary: string, term: string): boolean {
  return glossary.toLowerCase().includes(`**${term.trim().toLowerCase()}**`)
}

/** One glossary entry in the file's existing English/Chinese/`_Avoid_` format. */
function glossaryEntry(entry: DesignGlossaryEntry): string {
  const avoid = entry.avoid?.trim()
  return `**${required(entry.term, 'glossary.term')}** (${required(entry.term_zh, 'glossary.term_zh')}):\n`
    + `${required(entry.definition, 'glossary.definition')}\n${required(entry.definition_zh, 'glossary.definition_zh')}`
    + `${avoid ? `\n_Avoid_: ${avoid}` : ''}`
}

/**
 * Appends `entries` to the glossary's `## Terms` section, refusing a duplicate term or a file without that section.
 * @param existing - The current `GLOSSARY.md` text.
 * @param entries - The first-seen terms of one submission.
 * @returns The complete new glossary text and the canonical terms appended.
 */
export function appendGlossary(existing: string, entries: readonly DesignGlossaryEntry[]): { content: string; terms: string[] } {
  if (!entries.length) refuse('glossary must submit at least one term')
  const heading = /^## Terms\s*$/mu.exec(existing)
  if (!heading) throw new DesignSubmissionError(`${GLOSSARY_PATH} has no "## Terms" section to add terms to`)
  const seen = new Set<string>()
  const terms: string[] = []
  for (const entry of entries) {
    const term = required(entry.term, 'glossary.term')
    const canonical = term.toLowerCase()
    if (seen.has(canonical) || glossaryHasTerm(existing, term)) refuse(`${GLOSSARY_PATH} already defines "${term}"`)
    seen.add(canonical)
    terms.push(term)
  }
  const body = entries.map(glossaryEntry).join('\n\n')
  // Insert at the end of the Terms section, so a section after it keeps its place.
  const start = heading.index + heading[0].length
  const next = /^## /mu.exec(existing.slice(start))
  const insertAt = next ? start + next.index : existing.length
  const head = existing.slice(0, insertAt).replace(/\s+$/u, '')
  const tail = existing.slice(insertAt).replace(/^\s+/u, '')
  return { content: `${head}\n\n${body}${tail ? `\n\n${tail}` : ''}\n`, terms }
}

/** Chinese headings that mirror the English sections of an ADR. */
const ZH_HEADINGS = { problem: '问题', decision: '决策', alternatives: '备选方案', consequences: '后果' } as const
/** A heading line inside an ADR body, which would become a pairing section of its own. */
const BODY_HEADING = /^[ \t]{0,3}#{1,6}[ \t]/mu
/** A fenced code block, whose pairing hash depends on the fence content the host does not normalise. */
const FENCE = /^[ \t]*```/mu
/** A relative Markdown link, whose pairing hash normalises the destination by repository layout. */
const RELATIVE_LINK = /\]\((?!https?:|mailto:|#)[^)]+\)/u
/** A blank line before a list item, which makes one loose list whose pairing hash would not split into two blocks. */
const LOOSE_LIST = /\n[ \t]*\n[ \t]*(?:[-*+]|\d+[.)])/u
/** What an ADR body may not carry, and why. */
function checkAdrBody(text: string, field: string): string {
  const body = required(text, field)
  if (BODY_HEADING.test(body)) refuse(`${field} must not contain Markdown headings; the ADR sections are fixed`)
  if (FENCE.test(body)) refuse(`${field} must not contain fenced code blocks; keep code out of an ADR body`)
  if (RELATIVE_LINK.test(body)) refuse(`${field} must not contain relative links; refer to other documents in prose`)
  if (LOOSE_LIST.test(body)) refuse(`${field} must not put a blank line inside a list; keep each list tight`)
  return body
}
/** The top-level Markdown blocks of one ADR body, in the pairing contract's slice form. */
function bodyBlocks(body: string): string[] {
  return body.split(/\n\s*\n/u).map(block => block.trim()).filter(Boolean)
}
/** The pairing contract's 16-character hash of one section's blocks. */
const sectionHash = (blocks: readonly string[]): string => createHash('sha256').update(blocks.join('\n')).digest('hex').slice(0, 16)
/** One heading's slug, as the pairing record keys it. */
const headingSlug = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-|-$/gu, '') || 'section'
/** The semantic target the pairing contract substitutes for the language-switch link. */
const switchTarget = (sourcePath: string): string => `dsh-translation-target:${sourcePath}`
/** The complete record a pair's two rendered files produce, rendered as the canonical sidecar. */
function pairingRecord(source: string, sections: readonly { key: string; en: string[]; zh: string[] }[]): string {
  const lines = [`# Bilingual-pair consistency record for ${basename(source)} (docs/i18n/README.md): per heading`,
    '# section, a hash of its English and Chinese blocks outside code blocks and generated regions.',
    '# After editing either side, bring the other along and re-record with:',
    `#   pnpm run verify-translation-pairing --write ${source}`]
  for (const section of sections) lines.push(`${section.key}:`, `  en: ${sectionHash(section.en)}`, `  zh: ${sectionHash(section.zh)}`)
  return `${lines.join('\n')}\n`
}
/** The files one ADR draft becomes: the English note, its Chinese counterpart and the pairing record. */
export function renderAdr(adr: DesignAdrDraft, slug: string, date: string): { source: string; files: DesignFile[] } {
  const title = required(adr.title, 'adr.title'), titleZh = required(adr.title_zh, 'adr.title_zh')
  if (/[\r\n]/u.test(title) || /[\r\n]/u.test(titleZh)) refuse('adr.title and adr.title_zh must each be one line')
  const problem = checkAdrBody(adr.problem, 'adr.problem'), problemZh = checkAdrBody(adr.problem_zh, 'adr.problem_zh')
  const decision = checkAdrBody(adr.decision, 'adr.decision'), decisionZh = checkAdrBody(adr.decision_zh, 'adr.decision_zh')
  const alternatives = checkAdrBody(adr.alternatives, 'adr.alternatives'), alternativesZh = checkAdrBody(adr.alternatives_zh, 'adr.alternatives_zh')
  const consequences = checkAdrBody(adr.consequences, 'adr.consequences'), consequencesZh = checkAdrBody(adr.consequences_zh, 'adr.consequences_zh')
  const stem = `${date}-${slug}`
  const source = `${ADR_DIR}/${stem}.md`, sourceZh = `${ADR_DIR}/${stem}.zh.md`, meta = `${ADR_DIR}/${stem}.i18n.yaml`
  const head = (value: string, target: string, switchLine: string) => `# Agent Note: ${value}\n\nStatus: implemented\n\n${switchLine.replace('{target}', target)}\n\n`
  const en = `${head(title, basename(sourceZh), 'English | [中文]({target})')}`
    + `## Problem\n\n${problem}\n\n## Decision\n\n${decision}\n\n## Alternatives considered\n\n${alternatives}\n\n## Consequences\n\n${consequences}\n`
  const zh = `${head(titleZh, basename(source), '[English]({target}) | 中文')}`
    + `## ${ZH_HEADINGS.problem}\n\n${problemZh}\n\n## ${ZH_HEADINGS.decision}\n\n${decisionZh}\n\n## ${ZH_HEADINGS.alternatives}\n\n${alternativesZh}\n\n## ${ZH_HEADINGS.consequences}\n\n${consequencesZh}\n`
  // Both language-switch links normalise to the same semantic target, which is what the pairing record hashes.
  const enSwitch = `English | [中文](${switchTarget(source)})`, zhSwitch = `[English](${switchTarget(source)}) | 中文`
  const sections = [
    { key: `/${headingSlug(`Agent Note: ${title}`)}`, en: [`# Agent Note: ${title}`, 'Status: implemented', enSwitch],
      zh: [`# Agent Note: ${titleZh}`, 'Status: implemented', zhSwitch] },
    { key: `/${headingSlug(`Agent Note: ${title}`)}/problem`, en: ['## Problem', ...bodyBlocks(problem)], zh: [`## ${ZH_HEADINGS.problem}`, ...bodyBlocks(problemZh)] },
    { key: `/${headingSlug(`Agent Note: ${title}`)}/decision`, en: ['## Decision', ...bodyBlocks(decision)], zh: [`## ${ZH_HEADINGS.decision}`, ...bodyBlocks(decisionZh)] },
    { key: `/${headingSlug(`Agent Note: ${title}`)}/alternatives-considered`,
      en: ['## Alternatives considered', ...bodyBlocks(alternatives)], zh: [`## ${ZH_HEADINGS.alternatives}`, ...bodyBlocks(alternativesZh)] },
    { key: `/${headingSlug(`Agent Note: ${title}`)}/consequences`, en: ['## Consequences', ...bodyBlocks(consequences)], zh: [`## ${ZH_HEADINGS.consequences}`, ...bodyBlocks(consequencesZh)] },
  ]
  return { source, files: [{ path: source, content: en }, { path: sourceZh, content: zh },
    { path: meta, content: pairingRecord(source, sections) }] }
}

/** Renders the handoff manifest from validated entries, quoting a value only when plain YAML would read it differently. */
export function renderManifest(feature: string, tickets: readonly DesignManifestTicketInput[]): string {
  const quote = (value: string): string => /^[A-Za-z0-9][A-Za-z0-9 .,:/#'()-]*$/u.test(value) && !/: | #/u.test(value)
    ? value : JSON.stringify(value)
  const lines = [`feature: ${quote(feature)}`, `spec: ${quote(`${SPEC_DIR}/${feature}/spec.md`)}`, 'tickets:']
  for (const entry of tickets) {
    lines.push(`  - key: ${quote(entry.key)}`, `    title: ${quote(entry.title)}`, `    worktree_name: ${quote(entry.worktree_name)}`,
      `    depends_on: [${entry.depends_on.map(quote).join(', ')}]`, '    acceptance:',
      ...entry.acceptance.map(point => `      - ${quote(point)}`))
  }
  return `${lines.join('\n')}\n`
}

/** The repository-relative spec path of one design feature. */
export const specPath = (feature: string): string => `${SPEC_DIR}/${feature}/spec.md`
/** The repository-relative manifest path of one design feature. */
export const manifestPath = (feature: string): string => `${SPEC_DIR}/${feature}/superagent.yml`

/**
 * Writes `files` and commits exactly those paths on the Ticket branch. The complete content is already validated, so this
 * either commits every file or restores what stood there before and reports the failure: a half-written artifact never
 * stays on the branch.
 * @param subprocess - The host's subprocess service.
 * @param directory - The Ticket worktree.
 * @param files - The complete files to write, all under fixed design-document paths.
 * @param message - The commit subject.
 * @param signal - Aborts the git commands when the Ticket stops.
 * @returns The commit that carries the paths, when the branch holds one.
 * @throws when git cannot stage or commit, after restoring the previous files.
 */
export async function commitDesignFiles(subprocess: SubprocessRuntime, directory: string, files: readonly DesignFile[],
  message: string, signal: AbortSignal): Promise<{ commit?: string }> {
  const git = (args: string[]): Promise<string> => runAsWorker(subprocess, ['git', ...args], directory,
    AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]))
  const paths = files.map(file => file.path)
  const previous = new Map<string, Buffer | undefined>()
  try {
    for (const file of files) previous.set(file.path, await readFile(join(directory, file.path)).catch(() => undefined))
    for (const file of files) {
      await mkdir(dirname(join(directory, file.path)), { recursive: true })
      await writeFile(join(directory, file.path), file.content, 'utf8')
    }
    await git(['add', '--force', '--', ...paths])
    const pending = (await git(['status', '--porcelain', '--', ...paths])).trim()
    if (pending) {
      const identity = await git(['var', 'GIT_AUTHOR_IDENT']).then(() => [], () =>
        ['-c', 'user.name=dsh-superagent', '-c', 'user.email=dsh-superagent@localhost'])
      await git([...identity, 'commit', '-m', message.slice(0, COMMIT_SUBJECT), '--', ...paths])
    }
    // A commit that landed must not be rolled back because the follow-up log read failed; the record then has no SHA.
    const commit = await git(['log', '-1', '--format=%H', '--', paths[0]!]).then(output => output.trim()).catch(() => '')
    return commit ? { commit } : {}
  } catch (error) {
    await git(['reset', '--', ...paths]).catch(() => undefined)
    for (const file of files) {
      const before = previous.get(file.path)
      if (before === undefined) await rm(join(directory, file.path), { force: true }).catch(() => undefined)
      else await writeFile(join(directory, file.path), before).catch(() => undefined)
    }
    throw new DesignSubmissionError(`The design document could not be written and committed: `
      + `${error instanceof Error ? error.message : String(error)}`)
  }
}

/** Whether a path exists as a regular file in the Ticket worktree. */
export const designFileExists = (directory: string, path: string): Promise<boolean> =>
  stat(join(directory, path)).then(entry => entry.isFile(), () => false)
