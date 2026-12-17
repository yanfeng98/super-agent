# Workspace memory Web visual evidence

These captures come from the real Web application built from the repository and driven in Chromium with Playwright (1440×900 web sidebar screenshots; the context capture uses the shared Web e2e scaffold viewport 1680×1000, light theme, `en-US`). Temporary test workspaces and memory notes are seeded only for the captures.

## Before / After sidebar

- **Before revision:** baseline `10b80818eb` (the merged workspace-memory foundation, before this ticket's UI package). Captured from a fresh temporary `DSH_HOME` with the shipped Web composition and only the boot animation disabled for a stable frame; the sidebar has no Memory entry (`before-sidebar.png`).
- **After revision:** this ticket's commit with the three optional rows `memory`, `memory-session`, and `ui-memory` enabled by `apps/web/tests/memory.overlay.yml`. The same fresh Web state now shows the **Memory** sidebar entry between **IM bots** and **Projects** (`after-sidebar.png`).

## After memory page

`after-memory-page.png` shows the Memory main panel for the current workspace with seeded committed notes: grouped **System notes** and **Other notes**, revision/count metadata, local search, the projected-note badge, and the editor opened on `system/style.md` with its frontmatter and body, revision badge, Save, and Delete actions.

## After memory context block

`after-memory-context.png` shows the real Chat rendering of a memory-sourced projection message after a user prompt. The distinct card keeps the **Workspace memory** label, **Reference context** marker, pinned revision, and canonical source identity visible, and its disclosure exposes the model-facing memory text.

## Supporting real-Web test

`apps/web/tests/memory-page.e2e.ts` boots the real Web composition with `memory.overlay.yml` and verifies the rendered sidebar entry, page list/search/editor, user commit trailer, optimistic conflict and reload, confirmed deletion, `/memory list|search|status|open` without a model turn, and the dedicated context block.
