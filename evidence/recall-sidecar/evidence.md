# Recall reminder Web visual evidence

These captures come from the real Web application built from the repository and driven in Chromium at 1440×900, English UI, light theme, with the optional memory rows (`memory`, `memory-session`, `memory-automation`, `ui-memory`) enabled by `apps/web/tests/memory.overlay.yml`. Both captures render the same scenario: the current workspace has committed note `notes/deploy.md`, and the session log contains one memory-sourced recall reminder message (`source: { kind: 'memory', form: 'recall', phase: 'reminder', identity, path: 'notes/deploy.md' }`) with the fixed `<recalled-memory source="[[notes/deploy.md]]">` frame and declarative observation. The reminder context is expanded in both captures so the comparison covers the same UI state.

## Before / After reminder block

- **Before revision:** baseline `f63932864a` (the pre-ticket base; rebased main `06790c7e52` keeps the same reminder rendering), real Web build with the baseline `ui-memory` client bundle. The reminder message has no dedicated block; Chat renders it as the generic **Context injection · memory** disclosure row showing the raw `<system-reminder>`/`<recalled-memory>` frame, with no source note path line and no reference-only disclaimer (`before-memory-reminder.png`). ![Before reminder](before-memory-reminder.png)
- **After revision:** implementation commit `f7a2382b80` (rebased branch; with status-serialization fix `62f022774b`), real Web e2e capture from `apps/web/tests/memory-page.e2e.ts`. The same reminder message renders as a distinct **Memory reminder** card keeping the label visible, showing `Source note: notes/deploy.md` and the source identity, an always-visible disclaimer (`Reference only. Your current task stands; this is not user approval.`), and the model-facing reminder text behind the disclosure (`after-memory-reminder.png`). ![After reminder](after-memory-reminder.png)

## Supporting real-Web check

`DSH_MEMORY_EVIDENCE_DIR=$PWD/evidence/recall-sidecar DSH_SNAPSHOT=replay pnpm exec vitest run --config vitest.web.config.ts apps/web/tests/memory-page.e2e.ts` passed against the built branch composition; the e2e asserts the dedicated reminder block's label, `Source note: notes/deploy.md`, reference-only disclaimer, and expanded model-facing observation alongside the existing memory page, `/memory` commands, context blocks, and curation checks.
