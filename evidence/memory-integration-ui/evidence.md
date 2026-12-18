# Workspace memory recall notice and job list — Web visual evidence

These captures come from the real Web application built from the repository and driven in Chromium with Playwright at 1440×1300, English UI (`en-US`), light theme, with the four optional memory rows (`memory`, `memory-session`, `memory-automation`, `ui-memory`) enabled by `apps/web/tests/memory.overlay.yml`. Both captures render the same seeded state: the current workspace has committed note `system/style.md`, the session log has a recall-config notice and twelve durable jobs (ten completed reflection jobs, one completed facts job, and one old parked reflection job sorted last).

## Before / After memory notice and job list

- **Before — main baseline before this audit (`docs(superagent): record the PR body for Cross-project read-only recall`):** `before/memory-notice-jobs.png` shows the baseline `ui-memory` client bundle. The recall-config notice is displayed with the inherited-cost banner copy ("Background memory calls now use the inherited session model…"), the completed facts job is labeled **Reflection** instead of **Facts**, and the job list stops after ten rows, hiding the parked job and its **Retry** action. ![Before memory notice and jobs](before/memory-notice-jobs.png)
- **After — this audit's fix commit on branch `agent/audit-kibitzer-integration-8e7d9b45fb7f`:** `after/memory-notice-jobs.png` shows the same seeded state. The notice banner displays the stored recall-config repair text with `data-memory-notice-kind="recall-config"`, the completed facts job is labeled **Facts**, all twelve job rows render, and the parked job at the bottom shows its failure text and **Retry** action in the theme error color. ![After memory notice and jobs](after/memory-notice-jobs.png)

## Reproduction

Run `DSH_MEMORY_EVIDENCE_DIR=$PWD/evidence/memory-integration-ui/after DSH_SNAPSHOT=replay pnpm exec vitest run --config vitest.web.config.ts apps/web/tests/memory-jobs-notice.e2e.ts` against a build of the branch; the test asserts the recall notice copy, the `Facts` job kind label, and the presence and retry action of the parked job beyond the tenth row. Run the same test against the baseline build to reproduce the before capture; its post-capture assertions fail on the baseline because the notice kind attribute is absent and the parked row is truncated.
