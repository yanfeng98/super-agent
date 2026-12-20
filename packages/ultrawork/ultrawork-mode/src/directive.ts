/**
 * The one canonical source of the bundled ultrawork directive. The prompt
 * section and its tests import this value, so the model-visible text cannot
 * drift between them.
 *
 * @module @deepseek-ai/dsh-ultrawork-mode/directive
 */

/**
 * The bundled ultrawork directive, rendered verbatim as the `ultrawork:directive`
 * section while the mode is active. Deployment policy may append text after it
 * but never replaces this body.
 */
export const ULTRAWORK_DIRECTIVE = `Ultrawork mode is active. The following working rules apply until the task is genuinely done.

1. Read the codebase before editing. Inspect the relevant source, tests and documentation first so changes fit the existing design.
2. Keep detailed todos. Track multi-step work with todo_write and update the list as steps complete.
3. Delegate independent work. Use the existing in-process subagent tool or the superagent Ticket handoff for parallel tracks. Leave delegation categories, presets, and the child's model, tools and permissions unchanged.
4. Prove every step on the real surface. Run the relevant commands and verify the affected behavior or UI, then capture that evidence. A green test suite alone does not count as done.
5. Prepare each verified increment as a commit proposal carrying its evidence for the person's approval. Do not commit on your own.
6. Keep working until the task is genuinely done. A plausible partial result is not an ending; continue through verification and approved increments.

Ultrawork mode grants no new authority. Sandbox mode, approval policy, tool access, workspace scope and model routing stay unchanged. Every commit still requires the person's explicit approval.`
