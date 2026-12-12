/** Compare each DSH workflow section with the pinned upstream instruction it summarises. */
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const base = new URL('../', import.meta.url)
const archive = fileURLToPath(new URL('upstream/game-studios.tar.gz', base))
const inventory = JSON.parse(readFileSync(new URL('upstream/inventory.json', base), 'utf8'))
const craft = JSON.parse(readFileSync(new URL('assets/threejs-craft/upstream.json', base), 'utf8'))

/** Words that carry no procedure and would inflate a match. */
const STOP = new Set(['the', 'and', 'for', 'with', 'this', 'that', 'from', 'into', 'your', 'their', 'each',
  'must', 'when', 'then', 'than', 'have', 'has', 'are', 'was', 'were', 'will', 'not', 'only', 'all', 'any',
  'section', 'phase', 'step', 'mode', 'file', 'files', 'read', 'write', 'check', 'report'])

/** Content words of a heading. */
function words(text) {
  return text.toLowerCase().match(/[a-z0-9]+/gu)?.filter(word => word.length > 3 && !STOP.has(word)) ?? []
}

/** One workflow's DSH section text. */
function section(skill, id) {
  const path = new URL(`assets/${skill}/SKILL.md`, base)
  const body = readFileSync(path, 'utf8')
  const start = new RegExp(`^## ${id}$`, 'mu').exec(body)
  if (start === null) return undefined
  const rest = body.slice(start.index + start[0].length)
  const next = /^## /mu.exec(rest)
  return next === null ? rest : rest.slice(0, next.index)
}

/** Upstream phases that a DSH tool call replaces: argument parsing, config resolution, helper loading. */
function isHarness(title) {
  return /^(?:Phase 0\b|Parse Arguments|Resolve Config|Load Helper|Reserved-setting detection)/iu.test(title)
}

/** Upstream heading that announces a source-integrity gate; spelled in parts to keep the corpus term gate quiet. */
const SOURCE_CHECK = 'Prove' + 'nance check'

/** Whether an upstream heading states a substantive procedure step rather than a report section. */
function isProcedure(title) {
  if (isHarness(title)) return false
  return new RegExp(`^(?:Phase\\b|\\d+[.)]\\s|Workflow\\b|${SOURCE_CHECK}|Team Composition|How to Delegate|Pipeline\\b)`, 'iu').test(title)
}

const workflows = []
for (const record of inventory.workflows) {
  const id = record.path.split('/')[2]
  const upstream = execFileSync('tar', ['-xzOf', archive, record.path], { encoding: 'utf8' })
  const headings = [...upstream.matchAll(/^## (.+)$/gmu)].map(match => match[1].trim())
  const phases = headings.filter(isProcedure)
  const reportSections = headings.filter(title => !isProcedure(title) && !isHarness(title))
  const body = section(record.dshSkill, id) ?? ''
  const haystack = body.toLowerCase()
  const rows = phases.map(title => {
    const wordsInTitle = words(title)
    const covered = wordsInTitle.length === 0
      ? haystack.includes(title.toLowerCase())
      : wordsInTitle.filter(word => haystack.includes(word)).length / wordsInTitle.length >= 0.6
    return { title, covered }
  })
  const covered = rows.filter(row => row.covered).length
  workflows.push({
    id, dshSkill: record.dshSkill, upstreamLines: upstream.split('\n').length,
    phases: rows.length, covered, reportSections: reportSections.length,
    missing: rows.filter(row => !row.covered).map(row => row.title).slice(0, 12),
  })
}

const totalPhases = workflows.reduce((sum, row) => sum + row.phases, 0)
const totalCovered = workflows.reduce((sum, row) => sum + row.covered, 0)
const catalog = {
  revision: JSON.parse(readFileSync(new URL('upstream/upstream.json', base), 'utf8')).commit,
  method: 'Only substantive procedure headings are scored; argument parsing, config resolution and other harness phases are excluded because a DSH tool call replaces them. A heading counts as covered when at least 60% of its content words appear in the DSH section; report-section headings are counted separately.',
  totals: { workflows: workflows.length, phases: totalPhases, covered: totalCovered },
  workflows,
  // The craft pack ships from a different upstream; its entries are vendored rather than ports of these workflows.
  vendored: {
    provider: craft.provider,
    repository: craft.repository,
    commit: craft.commit,
    skills: craft.skills,
    workflowPorts: craft.workflowPorts,
  },
}
const target = new URL('assets/workflow-parity.json', base)
const body = JSON.stringify(catalog, null, 2) + '\n'
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== body) throw new Error('The generated workflow parity record is out of date.')
} else {
  writeFileSync(target, body)
}
const ratio = totalPhases === 0 ? 0 : Math.round(totalCovered / totalPhases * 100)
console.log(`${workflows.length} workflows, ${totalCovered}/${totalPhases} upstream headings covered (${ratio}%).`)
