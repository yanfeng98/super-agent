# Dream consolidation and older-session reflection — Web visual evidence

These captures come from the real Web application built from this repository and driven in Chromium with Playwright at 1440×900, English UI, light theme.

## Before / After memory page

- **Before — rebased baseline revision `f63932864a` (`agent/dream-consolidation-595c74e9a43b` parent, after facts extraction merged):** `before-memory-page.png` is the baseline Memory page capture from the committed real-Web evidence in `evidence/facts-extraction/after-memory-page.png`. It shows the notes, search, editor, background model status, notice, and the reflection-and-jobs section with reflection and facts extraction rows, without a reflection-session selector or dream consolidation controls.
- **After — this ticket's implementation (the ticket branch commit `1f739b13af` on `agent/dream-consolidation-595c74e9a43b` (evidence refreshed in a following branch commit); baseline parent `f63932864a`):** `after-memory-page.png` shows the same Memory page rendered by the real Web e2e scaffold with the four enabled memory rows. It adds the **Reflection session** selector showing the current session and an older same-workspace session (**Older session: Earlier deployment review**, also visible in the sidebar), the **Dream now** action, and durable job rows that distinguish **Reflection** and **Dream** kinds (alongside the baseline **Facts / Settled turns** row) with **Idle**, **Session close**, and **Manual** triggers, including a visibly parked dream failure with **Retry** and a completed dream result. Note list, search, revision metadata, and editor remain unchanged below.

## Supporting real-Web test

`apps/web/tests/memory-page.e2e.ts` boots the real Web composition with `memory.overlay.yml`, seeds a stored older same-workspace top-level session, selects it as the reflection target, triggers **Reflect now** and **Dream now**, and verifies the rendered job kind/trigger/failure rows, model status, inherited-cost notice, `/memory` commands, memory context/write-reminder blocks, and note curation with optimistic conflicts and deletion.
