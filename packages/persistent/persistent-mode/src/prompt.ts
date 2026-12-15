/**
 * Model-facing persistent-mode text: the deployment policy wrapper, the live
 * status line, the cache-safe run-budget context, and the status report the
 * `/persistent` command renders.
 *
 * @module @deepseek-ai/dsh-persistent-mode/prompt
 */

import type { PersistentPauseReason, PersistentRunView, PersistentStatusView } from './types.ts'

/**
 * Wrap the deployment-owned policy body; the introduction marks its conditional scope.
 *
 * @param section - the configured deployment policy.
 * @returns the model-facing policy text.
 */
export function policyText(section: string): string {
  return `The following instructions apply only while persistent mode is active.\n\n${section}`
}

/** The pause reason as one model-facing clause, or undefined when continuation is live. */
function pauseClause(pause: PersistentPauseReason): string {
  switch (pause) {
    case 'plan-mode':
      return 'plan mode is active'
    case 'goal':
      return 'an active goal owns the next continuation'
    case 'run-ended':
      return 'the current run has ended'
    case 'mode-switch':
      return 'a mode switch is pending'
  }
}

/**
 * Render the `persistent:status` section.
 *
 * @param entered - whether the mode has ever been active in this Session.
 * @param active - whether the mode is active now (including a pending switch).
 * @param pause - why automatic continuation is paused, when it is.
 * @returns the status text, or an empty string before the first entry.
 */
export function statusText(entered: boolean, active: boolean, pause: PersistentPauseReason | undefined): string {
  if (!entered && !active) return ''
  if (!active) return 'Persistent mode is inactive. The persistent-mode instructions no longer apply.'
  if (pause !== undefined) {
    return `Persistent mode is paused: ${pauseClause(pause)}. ${
      pause === 'run-ended'
        ? 'The next human request starts a new run with a fresh budget.'
        : 'Follow the instructions of the mode that owns the work until this pause clears.'
    }`
  }
  return 'Persistent mode is active. Follow the persistent-mode instructions; use persistent_done when no authorized follow-up remains.'
}

/**
 * Render the dynamic run-budget context. It carries only run-anchor facts, so
 * repeated steps render identical text and do not churn the runtime-context
 * snapshot; the time context owns the current clock.
 *
 * @param run - the live run.
 * @returns the model-facing budget paragraph.
 */
export function budgetText(run: PersistentRunView): string {
  const text = 'Persistent run budget: '
    + `the run started at ${new Date(run.startedAt).toISOString()} (UTC), `
    + `its deadline is ${new Date(run.deadline).toISOString()} (UTC), `
    + `and its total budget is ${String(run.budgetSeconds)} seconds`
  if (run.refreshIntervalSeconds > 0 && run.refreshIntervalSeconds < run.budgetSeconds) {
    return text + `; the deadline refreshes every ${String(run.refreshIntervalSeconds)} seconds while the run continues.`
  }
  return text + '.'
}

/**
 * Whole minutes left before the deadline, floored at zero.
 *
 * @param run - the run whose deadline is read.
 * @param now - the sampled current time in epoch milliseconds.
 * @returns ceiling whole minutes, never negative.
 */
export function remainingMinutes(run: PersistentRunView, now: number): number {
  return Math.max(0, Math.ceil((run.deadline - now) / 60_000))
}

/** The pause as human-facing text for the command report. */
function pauseReport(pause: PersistentPauseReason): string {
  switch (pause) {
    case 'plan-mode':
      return 'paused — plan mode is active'
    case 'goal':
      return 'paused — an active goal owns the next continuation'
    case 'run-ended':
      return 'paused — the run ended; the next request starts a new one'
    case 'mode-switch':
      return 'paused — a mode switch is pending'
  }
}

/** Render the optional `/cap` suffix for continuation usage. */
function continuationCap(cap: number | undefined): string {
  return cap === undefined ? '' : `/${String(cap)}`
}

/**
 * Render the `/persistent` status report. It names the mode, run, remaining
 * budget, continuation usage and any pause reason, without ids or revisions.
 *
 * @param status - the folded mode plus the process-local run.
 * @param now - the sampled current time in epoch milliseconds.
 * @returns the direct command output.
 */
export function statusReport(status: PersistentStatusView, now: number): string {
  const lines = [`Persistent mode: ${status.active ? 'on' : 'off'}`]
  const run = status.run
  if (status.active && run === undefined) {
    lines.push('Run: not started — the next request starts one.')
    lines.push('Continuations: 0' + continuationCap(status.maxContinuations))
  } else if (run !== undefined) {
    if (run.ended === undefined) {
      lines.push(`Run: active until ${new Date(run.deadline).toISOString()} (UTC)`)
      lines.push(`Time left: ${String(remainingMinutes(run, now))} minutes`)
    } else {
      lines.push(`Run: ended (${run.ended.reason})`)
    }
    lines.push(`Continuations: ${String(run.continuations)}` + continuationCap(run.maxContinuations))
  }
  if (status.active && run !== undefined) {
    lines.push(`Automatic continuation: ${status.pause === undefined ? 'armed' : pauseReport(status.pause)}`)
  }
  return lines.join('\n')
}
