/**
 * Model-facing and human-facing ultrawork-mode text: the live status section
 * and the status report the bare `/ultrawork` command renders.
 *
 * The bundled directive itself lives in `./directive.ts`, its single canonical
 * source.
 *
 * @module @deepseek-ai/dsh-ultrawork-mode/prompt
 */

/**
 * Render the `ultrawork:status` section.
 *
 * @param entered - whether ultrawork mode has ever been active in this Session.
 * @param active - whether the mode is active now, including a pending switch.
 * @returns the model-facing status text, or an empty string before the first entry.
 */
export function statusText(entered: boolean, active: boolean): string {
  if (!entered && !active) return ''
  return active
    ? 'Ultrawork mode is active. Follow the ultrawork directive.'
    : 'Ultrawork mode is inactive. The ultrawork directive no longer applies.'
}

/**
 * Render the bare `/ultrawork` status report.
 *
 * @param active - the logged mode, including a pending switch.
 * @param pending - whether a switch is waiting for the next accepted step.
 * @returns the direct command output.
 */
export function statusReport(active: boolean, pending: boolean): string {
  const state = active ? 'on' : 'off'
  return pending
    ? `Ultrawork mode: ${state} (switch pending — applies from the next step).`
    : `Ultrawork mode: ${state}.`
}
