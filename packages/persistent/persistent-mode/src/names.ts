/**
 * Stable model-facing and configuration names of the persistent-mode domain.
 *
 * These values stay in an internal module so the plugin entry exports only
 * what the Cordis Loader reads; same-package tests import them directly.
 *
 * @module @deepseek-ai/dsh-persistent-mode/names
 */

/** The model-facing bounded wait action's name. */
export const PERSISTENT_WAIT = 'persistent_wait'

/** The model-facing completion action's name. */
export const PERSISTENT_DONE = 'persistent_done'
