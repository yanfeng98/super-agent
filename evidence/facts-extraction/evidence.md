# Facts extraction from settled turns — Web visual evidence

These captures come from the real Web application built from this repository and driven in Chromium with Playwright at 1440×900, English UI, light theme.

## Before / After memory page

- **Before — the reflection-write-nudge slice (UI unchanged from its committed real-Web capture in `evidence/reflection-write-nudge/after-memory-page.png`):** `before-memory-page.png` shows the baseline Memory page for the current workspace with the **Background model** row, inherited-cost notice, **Reflection and jobs** section containing the parked manual reflection row and the completed compaction reflection row, and the committed note list. The baseline has no facts-extraction job state, so no settled-turns job row exists.
- **After — the facts-extraction slice (based on the reflection-write-nudge baseline):** `after-memory-page.png` is the same real-Web scaffold run with the same workspace notes, model status, notice, viewport, locale, and theme. It adds the completed `facts` job with trigger `turns`, rendered as **Completed · Settled turns · Attempt 1/1** with its committed note count and revision; the earlier parked and completed reflection rows, note list, search, and editor remain unchanged.

## After write reminder in Chat

`after-memory-nudge.png` shows the same real-Web run's Chat write-reminder card, unchanged by this ticket and included as the context-block regression check.

## Supporting real-Web test

`apps/web/tests/memory-page.e2e.ts` boots the real Web composition with `memory.overlay.yml` and verifies the rendered model source and inherited cost copy, pending notice acknowledgement, parked/completed reflection and facts extraction job rows (including the localized **Settled turns** trigger label), manual reflection and retry actions, the distinct memory context and write-reminder blocks, `/memory` commands, and note curation with optimistic conflicts and deletion.
