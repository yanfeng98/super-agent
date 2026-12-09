/** Readiness checks for the six Studio phase transitions. */
import type { ArtifactReader } from '../assets/game-studio-review/artifact-scan.mjs'
import { inspectDesignCoverage, missingDesignSections, requiredDesignSections } from './design-coverage.ts'
import { readPhaseAssessment } from './phase-assessment.ts'
import type { ProjectSettings } from './project-settings.ts'

/** Targets that follow a documented phase transition. */
export const PHASE_TARGETS = ['systems-design', 'technical-setup', 'pre-production', 'production', 'polish', 'release'] as const

/** Stable key used for selecting a phase transition. */
export type Phase = typeof PHASE_TARGETS[number]

interface PhaseGateReport {
  text: string
  canAdvance: boolean
  concerns: readonly string[]
  acceptedRisks?: readonly string[]
}
type Grade = 'present' | 'missing' | 'failed' | 'concern' | 'unverified' | 'manual'
type Level = 'required' | 'recommended'
interface Finding {
  label: string
  level: Level
  grade: Grade
  id?: string
  note?: string
}

const STAGE_KEYS = ['concept', ...PHASE_TARGETS]
const ART_HEADINGS = ['Visual Identity Statement', 'Mood & Atmosphere', 'Shape Language', 'Color System',
  'Character Design Direction', 'Environment Design Language', 'UI/HUD Visual Direction', 'Asset Standards', 'Reference Direction']
const MAX_DOC = 256 * 1024
const ALL_DIRECTORS = ['creative-director', 'technical-director', 'producer', 'art-director']

function markdownLines(text: string) {
  let fence: string | undefined
  return text.split(/\r?\n/u).filter((line) => {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line)
    if (!marker?.[1]) return !fence
    if (!fence) fence = marker[1]
    else if (marker[1].startsWith(fence) && !marker[2]?.trim()) fence = undefined
    return false
  })
}

function meaningful(text: string) {
  return markdownLines(text.replace(/<!--[\s\S]*?-->/gu, '')).some((line) => {
    const body = line.trim().replace(/^[-*+]\s+/u, '')
    return /[\p{L}\p{N}]/u.test(body) && !/^(?:#{1,6}\s|\[[^\]]*\]\s*$|(?:TBD|TODO|TO BE CONFIGURED)\.?$)/iu.test(body)
  })
}

/**
 * Inspect phase-transition evidence in a selected game workspace without changing the stage.
 * @param reader - Contained workspace file access.
 * @param settings - Effective Studio configuration.
 * @param target - Requested target phase. Defaults to the next stage.
 * @param signal - Stops further checks on cancellation.
 * @returns A report that keeps unresolved manual criteria visible.
 */
export async function evaluatePhaseGate(reader: ArtifactReader, settings: ProjectSettings,
  target: Phase | undefined, signal: AbortSignal): Promise<PhaseGateReport> {
  const stage = settings.stage.value.toLowerCase().replaceAll(' ', '-')
  const next = PHASE_TARGETS[STAGE_KEYS.indexOf(stage)]
  const goal = target ?? next
  const from = goal && STAGE_KEYS[PHASE_TARGETS.indexOf(goal)]
  if (!goal || !from) return {
    text: 'Phase preflight: NOT ASSESSED. Release has no next phase in the Studio ladder.',
    canAdvance: false,
    concerns: [],
  }
  const workflow = settings.workflow.value
  const qa = settings.qa.value
  const minimal = workflow === 'minimal'
  const full = workflow === 'full'
  const header = `Phase evidence for ${from} → ${goal}. Workflow ${workflow}; QA ${qa}.`
  if (minimal && goal === 'technical-setup') {
    return { canAdvance: stage === from, concerns: [], text: [
      header,
      'Phase preflight: PASS. The design gate is NOT APPLICABLE on the minimal route.',
      'Director panel skipped for this transition.',
      stage === from ? 'Stage change eligibility: Requires the user to confirm the stage change.'
        : 'Stage change eligibility: Blocked. Confirm the transition source.',
    ].join('\n') }
  }

  const assessment = await readPhaseAssessment(reader, from, goal, signal)
  const findings: Finding[] = []
  const requested = new Set<string>()
  const remote = new Map<string, Promise<Awaited<ReturnType<ArtifactReader['entries']>>>>()
  function list(dir: string) {
    signal.throwIfAborted()
    let pending = remote.get(dir)
    if (!pending) {
      pending = reader.entries(dir)
      remote.set(dir, pending)
    }
    return pending
  }
  function add(label: string, grade: Grade, level: Level = 'required'): void {
    findings.push({ label, grade, level })
  }
  function manual(id: string, label: string, level: Level = 'required') {
    requested.add(id)
    const entry = assessment.entries.get(id)
    const result: Grade = entry?.result === 'pass' ? 'present' : entry?.result === 'fail' ? 'failed'
      : entry?.result === 'concern' ? 'concern' : entry?.result === 'not-assessed' ? 'unverified' : 'manual'
    findings.push({ id, label, level, grade: result, ...(entry ? { note: entry.note } : {}) })
  }

  async function document(path: string, label: string, level: Level = 'required',
    content: (text: string) => boolean = meaningful): Promise<void> {
    try {
      const slash = path.lastIndexOf('/')
      if (!(await list(path.slice(0, slash))).some(file => file.type === 'file' && file.name === path.slice(slash + 1))) {
        add(label, 'missing', level)
      } else {
        const input = await reader.text(path, MAX_DOC)
        add(label, !meaningful(input) ? 'unverified' : content(input) ? 'present' : 'missing', level)
      }
    } catch {
      signal.throwIfAborted()
      add(label, 'unverified', level)
    }
  }

  async function count(dir: string, pattern: RegExp, min: number, label: string, level: Level = 'required'): Promise<void> {
    try {
      const files = (await list(dir)).filter(entry => entry.type === 'file' && pattern.test(entry.name))
      add(`${label} (${files.length}/${min})`, files.length >= min ? 'present' : 'missing', level)
    } catch {
      signal.throwIfAborted()
      add(label, 'unverified', level)
    }
  }

  async function epicDocuments(pattern: RegExp, label: string): Promise<void> {
    try {
      const dirs = (await list('production/epics')).filter(entry => entry.type === 'directory' && !entry.name.startsWith('.'))
      for (const dir of dirs.slice(0, 64)) {
        const files = await list(`production/epics/${dir.name}`)
        if (files.some(entry => entry.type === 'file' && pattern.test(entry.name))) {
          add(label, 'present')
          return
        }
      }
      add(label, dirs.length > 64 ? 'unverified' : 'missing')
    } catch {
      signal.throwIfAborted()
      add(label, 'unverified')
    }
  }

  async function smoke(): Promise<void> {
    try {
      const reports = (await list('production/qa')).filter(file =>
        file.type === 'file' && /^smoke-\d{4}-\d{2}-\d{2}[^/]*\.md$/u.test(file.name))
        .map(file => file.name).sort().reverse()
      const latest = reports[0]
      if (!latest) {
        add('Full smoke report in production/qa/', 'missing')
        return
      }
      const rendered = await reader.text(`production/qa/${latest}`, MAX_DOC)
      const lines = markdownLines(rendered).map(line => line.replace(/\*\*/gu, '').trim())
      const quick = lines.some(line => /\(quick\b|^(?:mode|scope|argument):\s*quick\b/iu.test(line))
      const verdict = lines.find(line => /^(?:#{1,6}\s+)?(?:overall\s+)?verdict:/iu.test(line))
        ?.split(':').slice(1).join(':').trim().toUpperCase()
      const grade = quick || verdict === 'FAIL' || (goal === 'release' && verdict === 'PASS WITH WARNINGS') ? 'missing'
        : verdict === 'PASS' || verdict === 'PASS WITH WARNINGS' ? 'present' : 'unverified'
      add(`Latest dated smoke report ${JSON.stringify(latest)}${quick ? ' (quick run)' : ''}`, grade)
      manual('smoke-current', 'Match the smoke report to the current build and replay its critical path.')
    } catch {
      signal.throwIfAborted()
      add('Full smoke report in production/qa/', 'unverified')
    }
  }

  async function artBible(min: number, level?: Level): Promise<void> {
    await document('design/art/art-bible.md', `Art bible with the first ${min} canonical sections`, level,
      (text) => {
        const topics = new Set(markdownLines(text).flatMap((line) => {
          const heading = /^ {0,3}#{1,6}\s+(?:\d+\.\s+)?(.+?)\s*#*\s*$/u.exec(line)?.[1]?.toLowerCase()
          return heading ? [heading] : []
        }))
        return ART_HEADINGS.slice(0, min).every(topic => topics.has(topic.toLowerCase())) && meaningful(text)
      })
  }

  async function mvpDesigns() {
    const index = 'design/gdd/systems-index.md'
    const files = await list('design/gdd')
    const available = new Set(files.filter(file => file.type === 'file').map(file => file.name))
    if (!available.has('systems-index.md')) {
      add('MVP systems index', 'missing')
      return
    }
    const body = await reader.text(index, MAX_DOC)
    const names = markdownLines(body.replace(/<!--[\s\S]*?-->/gu, '')).flatMap((line) => {
      const cells = line.trim().replace(/^\||\|$/gu, '').split('|').map(cell => cell.trim())
      if (cells.length < 6 || !/^\d+$/u.test(cells[0] ?? '') || !/^(?:\*\*)?MVP(?:\*\*)?$/iu.test(cells[3] ?? '')) return []
      const name = cells[1] ?? ''
      if (!name || name.startsWith('[') || /^e\.g\./iu.test(name)) return []
      const stem = /(?:^|[ (])design\/gdd\/([\w-]{1,80})\.md(?:[ )]|$)/u.exec((cells[5] ?? '').replaceAll('`', ''))?.[1]
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-|-$/gu, '')
      return [{ name, stem, slug }]
    })
    add('MVP systems enumerated in systems index', names.length ? 'present' : 'unverified')
    for (const { name, stem, slug } of names.slice(0, 32)) {
      const required = requiredDesignSections(settings, stem ?? slug)
      const label = 'MVP GDD for ' + JSON.stringify(name.slice(0, 100))
      if (!required.size) add(label + ' (brief-first override)', 'present')
      else if (!stem || !available.has(stem + '.md')) add(label, 'missing')
      else await document('design/gdd/' + stem + '.md', label, 'required',
        text => missingDesignSections(text, required).length === 0)
    }
    if (names.length > 32) add('MVP design rows beyond scan limit', 'unverified')
    for (const stem of settings.overrides.keys()) {
      if (!available.has(stem + '.md')) add('System override without matching GDD: ' + stem, 'concern', 'recommended')
    }
  }

  if (goal === 'systems-design') {
    if (minimal) {
      await document('design/game-brief.md', 'Game brief with content')
    } else {
      await document('design/gdd/game-concept.md', 'Game concept with content')
      manual('visual-identity', 'Review game pillars and the Visual Identity Anchor.', full ? 'required' : 'recommended')
      manual('concept-review', 'Review the core loop, target audience and concept review outcome.')
    }
  } else if (goal === 'technical-setup') {
    await count('design/gdd', /^gdd-cross-review-.*\.md$/u, 1, 'Cross-GDD review report', full ? 'required' : 'recommended')
    manual('mvp-design-reviews', 'Check MVP design sections against effective system tiers and verify design review outcomes.')
    manual('cross-design-review', 'Confirm dependency mappings and the scope and verdict of the cross-GDD review.', full ? 'required' : 'recommended')
  } else if (goal === 'pre-production') {
    add('Configured engine', settings.engine.name ? 'present' : 'missing')
    if (settings.artBibleStrict || full) await artBible(settings.artBibleStrict ? 9 : 4)
    else if (!minimal) manual('art-bible-needed', 'Check the art bible requirement against visual-asset stories.')
    if (!minimal) {
      await document('docs/architecture/architecture.md', 'Master architecture document')
      if (full) await count('docs/architecture', /^adr-.*\.md$/u, 3, 'Architecture decisions')
      manual('architecture-review', 'Confirm foundation ADR scope, engine references and the architecture review.')
      if (qa !== 'minimal') manual('test-setup', 'Verify the test runner, example test and CI configuration.')
      await document('design/accessibility-requirements.md', 'Accessibility requirements', full ? 'required' : 'recommended')
    }
  } else if (goal === 'production') {
    if (minimal) {
      await document('design/game-brief.md', 'Game brief with content')
      await epicDocuments(/^story-.*\.md$/u, 'Stories under production/epics/')
      manual('brief-build-order', 'Confirm brief build order and compare the current build with the approved story scope.')
      manual('brief-core-loop', 'Verify one complete start → challenge → resolution cycle in the current build.')
      manual('brief-core-fun', 'Record whether a human playtest found the current core loop fun.')
    } else {
      await count('production/sprints', /^sprint-.*\.md$/u, 1, 'Sprint plan')
      await epicDocuments(/^EPIC\.md$/u, 'Epic documents under production/epics/')
      await document('docs/architecture/architecture.md', 'Master architecture document', full ? 'required' : 'recommended')
      await document('docs/architecture/control-manifest.md', 'Control manifest', full ? 'required' : 'recommended')
      manual('production-readiness', 'Verify the MVP GDDs, governing ADR approvals and Foundation/Core epic coverage.')
      manual('slice-playtest', 'Review the vertical slice and its playtest.', 'recommended')
    }
    if (settings.artBibleStrict || full) await artBible(9)
  } else if (goal === 'polish') {
    await smoke()
    manual('core-build-health', 'Play through the core path and confirm there are no open critical bugs.')
    if (!minimal) {
      await count('production/qa/playtests', /\.md$/u, full ? 3 : 1, 'Playtest reports')
      if (qa !== 'minimal') manual('story-tests', 'Check current Logic and Integration test results and story coverage.', full ? 'required' : 'recommended')
      manual('qa-signoff', 'Confirm QA sign-off and assess the fun hypothesis.', full ? 'required' : 'recommended')
    }
  } else {
    await smoke()
    manual('release-bugs', 'Confirm open bug severity against the release tier.')
    if (!minimal) {
      manual('release-scope', 'Verify implementation against the approved milestone and review the launch checklist.')
      manual('release-content', 'Review content completeness, localization and QA sign-off.', full ? 'required' : 'recommended')
      // Restrict security review to recording and checking defensive assessments and unresolved findings.
      manual('release-security', 'Review the defensive security report and open high-severity findings.')
    }
  }
  if (settings.performance.value !== 'off' && (goal === 'polish' || goal === 'release' || settings.performance.value === 'block')) {
    manual('performance-budget', 'Verify the approved performance budget against the current build.',
      settings.performance.value === 'block' ? 'required' : 'recommended')
  }

  const directors = settings.reviewMode.value === 'solo' ? [] : minimal ? ['producer']
    : full ? ALL_DIRECTORS : ['technical-director', 'producer']
  for (const director of directors) manual('director-' + director, 'Readiness assessment from ' + director + '.')
  if (assessment.warning) add(assessment.warning, 'unverified')
  const extra = [...assessment.entries.keys()].filter(id => !requested.has(id))
  if (extra.length) add('Assessment IDs outside this gate: ' + extra.join(', '), 'unverified')

  let design: string | undefined
  if (!minimal && (goal === 'technical-setup' || goal === 'production')) {
    try {
      await mvpDesigns()
      design = await inspectDesignCoverage({
        settings, signal,
        names: (await list('design/gdd')).filter(file => file.type === 'file').map(file => file.name),
        text: (name, maxBytes) => reader.text(`design/gdd/${name}`, maxBytes),
      })
    } catch {
      signal.throwIfAborted()
      add('MVP design coverage could not be inspected.', 'unverified')
    }
  }

  const required = findings.filter(item => item.level === 'required')
  const unresolved = required.filter(item => item.grade === 'manual' || item.grade === 'unverified')
  const blockers = required.filter(item => item.grade === 'missing' || item.grade === 'failed')
  const concerns = findings.filter(item => item.grade === 'concern' ||
    (item.level === 'recommended' && (item.grade === 'missing' || item.grade === 'failed')))
  const verdict = blockers.length ? 'FAIL' : concerns.length ? 'CONCERNS'
    : !required.length || unresolved.length ? 'NOT ASSESSED' : 'PASS'
  const canAdvance = stage === from && !blockers.length && !unresolved.length && required.length > 0
  const eligibility = !canAdvance
    ? 'Blocked. Resolve required findings and confirm the transition source.'
    : verdict === 'CONCERNS' ? 'Requires the user to accept every concern and confirm the stage change.'
      : 'Requires the user to confirm the stage change.'
  const text = [
    header,
    ...(stage !== from ? [`Recorded stage is ${settings.stage.value}. Use this report for planning until it matches the transition source.`] : []),
    `Phase preflight: ${verdict}.`,
    `Stage change eligibility: ${eligibility}`,
    directors.length ? `Director panel: ${directors.join(', ')} (${directors.length}/4).` : 'Director panel skipped in solo mode.',
    ...(directors.length && directors.length !== ALL_DIRECTORS.length
      ? ['Outside this panel at workflow ' + workflow + ': ' + ALL_DIRECTORS.filter(role => !directors.includes(role)).join(', ') + '.']
      : []),
    ...findings.map(({ level, grade, label, id, note }) =>
      `[${level}, ${grade}] ${id ? '[' + id + '] ' : ''}${label}${note ? ' Recorded evidence: ' + JSON.stringify(note) : ''}`),
    ...(design ? ['', design] : []),
    'Review the evidence in the current Superagent Ticket and record the user’s decision before updating the stage.',
  ].join('\n')
  return {
    text, canAdvance, concerns: concerns.map(finding => finding.id ?? finding.label),
    ...(assessment.acceptedRisks ? { acceptedRisks: assessment.acceptedRisks } : {}),
  }
}

/**
 * Render the phase-transition evidence for the current DSH Session.
 * @param reader - Scoped reader for the active game directory.
 * @param settings - Effective Studio configuration for this game.
 * @param target - Named transition target, or undefined for the next phase.
 * @param signal - Stop reading when the tool call is cancelled.
 * @returns The preflight report text.
 */
export async function inspectPhaseGate(reader: ArtifactReader, settings: ProjectSettings,
  target: Phase | undefined, signal: AbortSignal): Promise<string> {
  return (await evaluatePhaseGate(reader, settings, target, signal)).text
}
