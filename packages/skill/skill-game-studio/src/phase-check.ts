/** Verify the exact stage transition in a Superagent Ticket's committed tree. */
import type { ArtifactReader } from '../assets/game-studio-review/artifact-scan.mjs'
import { evaluatePhaseGate, PHASE_TARGETS } from './phase-gate.ts'
import type { Phase } from './phase-gate.ts'
import { readStageSnapshot, renderStageYaml } from './phase-state.ts'
import type { StageName } from './phase-state.ts'
import { resolveProjectSettings, STAGES } from './project-settings.ts'
import { openReviewedGameTree, optionalGameText } from './reviewed-game-tree.ts'

/**
 * Check a stage change between the Ticket's base and candidate commits.
 * @param options - Reviewed commit identities and game directory.
 * @returns A check summary. A rejected transition throws with its findings.
 */
export async function checkCommittedGamePhase(options: { cwd: string; base: string; head?: string }): Promise<string> {
  const { before, after } = await openReviewedGameTree(options)
  const prior = await readStageSnapshot(before)
  const candidate = await readStageSnapshot(after)
  if (prior.stage === candidate.stage) return 'GAME_STUDIO_PHASE_UNCHANGED head=' + after.head
  if (!candidate.primary || !candidate.compatibility) throw new Error('Update both stage files in the Ticket commit.')
  const index = STAGES.indexOf(prior.stage)
  const target = PHASE_TARGETS[index]
  if (!target || STAGES[index + 1] !== candidate.stage) throw new Error('A Ticket must advance to the next Studio stage.')

  const report = await verifyAdvanceEvidence(before, after, prior, target, new AbortController().signal)
  return 'GAME_STUDIO_PHASE_OK head=' + after.head + ' from=' + prior.stage + ' to=' + candidate.stage + '\n' + report
}

async function verifyAdvanceEvidence(before: ArtifactReader, evidence: ArtifactReader,
  prior: Awaited<ReturnType<typeof readStageSnapshot>>, target: Phase, signal: AbortSignal) {
  const [legacyReview, technical] = await Promise.all([
    optionalGameText(before, 'production/review-mode.txt'), optionalGameText(before, '.claude/docs/technical-preferences.md'),
  ])
  const settings = resolveProjectSettings({
    shared: prior.shared === undefined ? {} : { value: prior.shared }, local: {},
    review: legacyReview === undefined ? {} : { value: legacyReview }, stage: { value: prior.stage },
    technical: technical === undefined ? {} : { value: technical },
  })
  const report = await evaluatePhaseGate(evidence, settings, target, signal)
  if (!report.canAdvance) throw new Error('Required phase evidence blocks advancement.\n' + report.text)
  const accepted = new Set(report.acceptedRisks ?? [])
  if (accepted.size !== report.concerns.length || report.concerns.some(concern => !accepted.has(concern))) {
    throw new Error('Record exactly these accepted risks for review: ' + (report.concerns.join(', ') || 'none') + '.')
  }
  return report.text
}

/**
 * Plan the next approved advance using worktree evidence and immutable base policy.
 * @param options - Current game directory, policy base, proposed stage and workspace reader.
 * @returns The planned changes and review report without editing the worktree.
 */
export async function prepareGamePhase(options: {
  cwd: string
  base: string
  target: string
  tree: ArtifactReader
  signal: AbortSignal
}): Promise<{
  head: string
  base: string
  from: StageName
  to: StageName
  changes: { path: string; before: string | undefined; after: string }[]
  report: string
}> {
  const { before, after } = await openReviewedGameTree({ cwd: options.cwd, base: options.base })
  const prior = await readStageSnapshot(before)
  const workspace = await readStageSnapshot(options.tree)
  const index = STAGES.indexOf(prior.stage)
  const target = PHASE_TARGETS[index]
  const next = STAGES[index + 1]
  if (!target || !next || ![target, next.toLowerCase()].includes(options.target.trim().toLowerCase())) {
    throw new Error('Use the next stage after ' + prior.stage + (next ? ' (' + next + ').' : '.'))
  }
  if (workspace.stage !== prior.stage && !(workspace.primary === next && workspace.compatibility === next)) {
    throw new Error('The worktree is not at the approved base stage or the prepared target.')
  }
  const report = await verifyAdvanceEvidence(before, options.tree, prior, target, options.signal)
  const newline = workspace.legacy === undefined ? '\n' : workspace.legacy.endsWith('\r\n') ? '\r\n'
    : workspace.legacy.endsWith('\n') ? '\n' : ''
  const changes = [
    { path: 'project.yaml', before: workspace.shared, after: renderStageYaml(workspace.shared, next) },
    { path: 'production/stage.txt', before: workspace.legacy,
      after: workspace.compatibility === next ? workspace.legacy ?? next + newline : next + newline },
  ].filter(change => change.before !== change.after)
  return { head: after.head, base: before.head, from: prior.stage, to: next, changes, report }
}
