# Memory model, write nudge, and reflection auto-commit — Web visual evidence

These captures come from the real Web application built from this repository and driven in Chromium with Playwright at 1440×900, English UI, light theme.

## Before / After memory page

- **Before — baseline revision `662616b556820ffbdc82ea7c2f05d044cb6bb31f`:** `before-memory-page.png` is the baseline Memory page from the committed real-Web capture in `evidence/memory-curation-ui/after-memory-page.png` (the best-effort baseline capture available before this ticket; the same Memory page at the baseline revision, showing notes, search, and the editor without any background-model or automation controls).
- **After — this ticket's implementation (commit on `agent/reflection-write-nudge-061a9f46262b` containing this record; baseline parent `662616b556820ffbdc82ea7c2f05d044cb6bb31f`):** `after-memory-page.png` shows the Memory page for the current workspace rendered by the real Web e2e scaffold with the four enabled rows (`memory`, `memory-session`, `memory-automation`, `ui-memory`). It adds the **Background model** row (`deepseek-official/deepseek-v4-flash`, **Inherited** badge, inherited-cost copy), a one-time inherited-cost notice with **Dismiss**, and the **Reflection and jobs** section with **Refresh jobs**, **Reflect now**, a visibly parked job with failure text and **Retry**, and a completed job with its committed revision and note-count result. Note list, search, revision metadata, and editor remain unchanged below.

## After write reminder in Chat

`after-memory-nudge.png` shows a real Chat view from the same e2e run with a memory-sourced write-nudge message: the distinct **Memory write reminder** card shows the correlated user-turn count, the **Reference context** marker is omitted for nudges, and the source identity stays visible while folded.

## Supporting real-Web test

`apps/web/tests/memory-page.e2e.ts` boots the real Web composition with `memory.overlay.yml` and verifies the rendered model source and inherited cost copy, pending notice acknowledgement, parked/completed job rows and failure text, manual reflection and retry actions, the distinct memory context and write-reminder blocks, `/memory` commands, and note curation with optimistic conflicts and deletion.
