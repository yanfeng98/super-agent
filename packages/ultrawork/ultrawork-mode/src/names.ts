/**
 * Stable model-facing names of the ultrawork-mode domain.
 *
 * The value stays in an internal module so the plugin entry exports only what
 * the Cordis Loader reads; same-package tests import it directly.
 *
 * @module @deepseek-ai/dsh-ultrawork-mode/names
 */

/** The model-facing completion action's name. */
export const ULTRAWORK_DONE = 'ultrawork_done'
