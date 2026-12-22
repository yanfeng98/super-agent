---
description: "Web memory sidebar page for the current workspace and dedicated Chat rendering for memory baseline, update, write reminder, and recall reminder context."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-memory

English | [中文](README.zh.md)

## Summary

`dsh-client-ui-memory` adds the optional **Memory** sidebar entry and root-scoped main panel for the current workspace's committed memory repository: it lists and searches notes, opens a validated Markdown editor, and saves or deletes with optimistic revision checks as user commits. It shows the effective background model, dedicated or inherited source, availability, one-time memory notices, and durable job controls with session reflection, dream consolidation, and retry. Dedicated Chat blocks render memory baseline/update context, write reminders, and memory recall reminders with source note and disclaimer. Every visible string is localized.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Mount the browser plugin beside the memory Host stack and the Web client shell. The shipped `web-app` bundle carries the full feature as four disabled rows — `memory`, `memory-session`, `memory-automation`, and `ui-memory` — so a profile enables it without changing by default. Open **Settings → Integrated capabilities** and turn on **Cross-session memory**: saving enables those four rows and adds the Memory panel at once, without editing a profile or JSONC file. A profile without the Web application can still add or override those rows with `disabled: false` in a profile patch:

```yaml
- id: memory
  name: '@deepseek-ai/dsh-memory'
  disabled: false
- id: memory-session
  name: '@deepseek-ai/dsh-memory-session'
  disabled: false
- id: memory-automation
  name: '@deepseek-ai/dsh-memory-automation'
  disabled: false
- id: ui-memory
  name: '@deepseek-ai/dsh-client-ui-memory'
  disabled: false
```

The page is scoped to the workspace of the current main-view Session; when no main-view Session names a Workspace it falls back to the first registered Workspace, and when no Workspace is available it shows an explicit no-workspace state instead of a cross-workspace list. It talks to the Host only through the typed `memory` Remote namespace mounted by `dsh-api-remotes` and exposes no filesystem access of its own.

### Managing notes

The list groups committed notes into **System notes** (`system/`) and **Other notes**, with search matching paths and descriptions. Selecting a note opens the editor with the complete stored Markdown text and its loaded revision. **Save** sends the editor revision as `expectedRevision` and commits as a user change; a moved `HEAD` yields a conflict notice with the current revision while preserving the draft, and **Load latest** reloads the note and snapshot. Validation failures — malformed frontmatter, unsafe paths, oversized notes, or recognized credential patterns — display localized guidance without echoing credential text. **Delete** asks for confirmation, commits with the same optimistic check, and reports conflicts without removing the note. A deleted note is cleared from the selection and the list refreshes from committed `HEAD`.

### Model status, notices, and automation

The page header area reports the effective background model as `provider/model`, marks it **Dedicated** or **Inherited**, shows the inherited-cost explanation when inherited, and surfaces a visible degraded reason when the provider or model is unavailable. When the runtime issues a pending one-time memory notice (inherited cost, recall configuration, or recall gate) for the current session, a notice banner appears with a **Dismiss** action that acknowledges it through the memory Remote; the notice is never model context. The **Reflection and jobs** section refreshes the snapshot, lets you choose the current top-level session or an older same-workspace top-level session as the reflection target, triggers **Reflect now** for that target, triggers **Dream now** for workspace consolidation, lists durable reflection, facts extraction, and dream jobs with localized state, kind, trigger (including **Settled turns**, **Idle**, and **Session close**), attempt count, completion result, and failure text, and offers **Retry** for parked or backoff jobs. Session-unavailable (including a missing or unavailable older session), queue-full, model-unavailable, job-not-found, and missing-runtime failures are mapped to localized guidance.

### Memory context blocks

Memory projection and update messages render as a distinct collapsible card in Chat rather than a plain user bubble or generic context row. The header carries the localized **Workspace memory** or **Memory update** label, a **Reference context** marker, an optional **Reset baseline** badge, and a source line with the canonical identity and pinned revisions (`from → to` for updates). Write nudges render as a distinct **Memory write reminder** card with the trailing user-turn count and source identity. Memory recall reminders render as a distinct **Memory reminder** card with the source note path (`Source note: …`), the source identity, and a visible reference-only disclaimer stating that the reminder is not user approval, without the **Reference context** marker. The model-visible text remains available behind the disclosure, bounded for display with a truncation notice, while the label and source stay visible when folded. Other message sources fall through to the existing context injection row.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

`apply` registers the main panel at key `memory`, the matching `sidebar.panellist` entry, the Chat chain entry for `conversation.chat.context`, and the package locale dictionaries. The page derives the current Workspace from the root `useSessions` and `useWorkspaces` hooks, injects callbacks that wrap the generated `ctx.remote.memory` endpoints, and keeps snapshot, note, draft, busy, feedback, and delete-confirmation state local to one Workspace view keyed by Workspace identity. Abort controllers cancel stale snapshot and note reads on Workspace, selection, or reload changes.

The context chain entry selects durable sources with `kind: 'memory'` and `phase: 'baseline' | 'update' | 'nudge' | 'reminder'`, returning the decoded identity, revisions, turn count, or source note path as `matched`; the component renders the shared content owner props with the package locale seat. Every network failure is normalized to a failure code and opaque details, then mapped to localized copy for the known `memory/*` codes.

### Source map

| File | Role |
|---|---|
| [`src/client/index.ts`](src/client/index.ts) | Plugin entry: dictionary, panel, sidebar, and context-chain registrations |
| [`src/client/MemoryPage.tsx`](src/client/MemoryPage.tsx) | Workspace scoping, list/search, editor, conflict handling, delete confirmation, model status, notices, reflection target selection, reflection and dream triggers, job retry |
| [`src/client/MemoryContextBlock.tsx`](src/client/MemoryContextBlock.tsx) | Memory source decoding and collapsible context card |
| [`src/client/api.ts`](src/client/api.ts) | Injected call-result types and failure-field readers |
| [`src/client/locales.ts`](src/client/locales.ts) | Localized dictionaries for every visible string |
| [`src/client/MemoryIcon.tsx`](src/client/MemoryIcon.tsx) | Sidebar panel glyph |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Memory service](../../memory/memory/README.md) — committed-HEAD repository operations and the `memory` Remote endpoints behind this page.
- [Memory session integration](../../memory/memory-session/README.md) — the `memory` tool, `/memory` command, and projection messages this page curates.
- [Client package map](../README.md) — adjacent browser UI packages.

-----

<a id="model-experience"></a>
## Model Experience

None, as this browser package only calls the Host memory service and renders already-logged memory projection messages without contributing model input.

#### KV Cache effect

None; the page does not influence model requests or the preview prefix.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Current workspace only** — there is no cross-workspace memory overview and no editing of another project's repository.
- **Existing committed notes only** — the page views, edits, and deletes committed notes; it does not create a new note path from the empty state.
- **No recall controls** — the page triggers reflection and dream consolidation and retries any automatic job; recall controls belong to later automation surfaces.
- **Older-session reflection requires host availability** — the selector lists older top-level workspace sessions from the current workspace; if the selected session is no longer available or readable on the Host, reflection fails with an explicit localized session-unavailable error.
- **No live push refresh** — the snapshot refreshes after page operations, the explicit Refresh jobs action, retries, conflict reloads, and workspace changes; another client's commit or a background job state change appears after the next refresh or reload.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
