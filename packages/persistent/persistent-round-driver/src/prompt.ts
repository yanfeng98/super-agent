/**
 * Model-facing text of one automatic persistent continuation.
 *
 * @module @deepseek-ai/dsh-persistent-round-driver/prompt
 */

import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type { PersistentRunView } from '@deepseek-ai/dsh-persistent-mode'

/**
 * Render the continuation prompt for one run round.
 *
 * The run budget, deadline and round counter are the driver's own facts; the
 * persistent-mode policy and the current pause state remain in the mode's
 * prompt sections, so this text only points at them.
 *
 * @param run - the live run this continuation belongs to.
 * @param round - the positive continuation number within the run.
 * @param now - the sampled current time in epoch milliseconds.
 * @returns the user-role text block of one continuation message.
 */
export function renderPersistentRoundPrompt(
  run: PersistentRunView,
  round: number,
  now: number,
): ContentBlock[] {
  const deadline = new Date(run.deadline).toISOString()
  const minutes = Math.max(0, Math.ceil((run.deadline - now) / 60_000))
  const continuation = run.maxContinuations === undefined
    ? String(round)
    : `${String(round)}/${String(run.maxContinuations)}`
  return [{
    type: 'text',
    text: [
      '<persistent_round>',
      `Continuation: ${continuation}`,
      `Time left before the run deadline: ${String(minutes)} minutes (deadline ${deadline}, UTC).`,
      '',
      'This is an automatic continuation of the work you just completed; the person has not sent a new message. Continue directly supporting that work under the persistent-mode policy in your instructions.',
      'Prefer closing known open loops and verifying that reported effects took effect. Do not invent unrelated work, and do not repeat a user-visible message you already sent. Keep unanswered questions pending while independent work continues.',
      'For each follow-up, know its scope, expected outcome, confirming evidence and stopping condition. When you must wait for an external process, call persistent_wait with bounded seconds instead of polling tightly.',
      'When no authorized, useful follow-up remains, call persistent_done. It ends this run without turning the mode off.',
      '</persistent_round>',
    ].join('\n'),
  }]
}
