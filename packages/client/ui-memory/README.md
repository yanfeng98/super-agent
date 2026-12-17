---
description: "Web memory sidebar page for the current workspace and dedicated Chat rendering for committed memory baseline and update context."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-memory

English | [中文](README.zh.md)

## Summary

`dsh-client-ui-memory` adds the optional **Memory** sidebar entry and root-scoped main panel. It manages only the current workspace's committed memory repository: it lists system and external notes, filters them by path and description, opens a Markdown editor for a note, validates frontmatter on the Host, saves and deletes with optimistic revision checks, and commits user edits with writer kind `user`. It also registers a dedicated Chat context presentation for memory baseline and update messages, showing a clear label, source identity, and pinned revision while keeping content collapsible. Every visible string is localized in the package dictionaries.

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

Mount the browser plugin beside the memory Host stack and the Web client shell. The shipped `web-app` bundle carries the full feature as three disabled rows — `memory`, `memory-session`, and `ui-memory` — so a profile enables it without changing by default; add or override those rows with `disabled: false` in a profile patch.

```yaml
- id: memory
  name: '@deepseek-ai/dsh-memory'
  disabled: false
- id: memory-session
  name: '@deepseek-ai/dsh-memory-session'
  disabled: false
- id: ui-memory
  name: '@deepseek-ai/dsh-client-ui-memory'
  disabled: false
```

The page is scoped to the workspace of the current main-view Session; when no main-view Session names a Workspace it falls back to the first registered Workspace, and when no Workspace is available it shows an explicit no-workspace state instead of a cross-workspace list. It talks to the Host only through the typed `memory` Remote namespace mounted by `dsh-api-remotes` and exposes no filesystem access of its own.

### Managing notes

The list groups committed notes into **System notes** (`system/`) and **Other notes**, with search matching paths and descriptions. Selecting a note opens the editor with the complete stored Markdown text and its loaded revision. **Save** sends the editor revision as `expectedRevision` and commits as a user change; a moved `HEAD` yields a conflict notice with the current revision while preserving the draft, and **Load latest** reloads the note and snapshot. Validation failures — malformed frontmatter, unsafe paths, oversized notes, or recognized credential patterns — display localized guidance without echoing credential text. **Delete** asks for confirmation, commits with the same optimistic check, and reports conflicts without removing the note. A deleted note is cleared from the selection and the list refreshes from committed `HEAD`.

### Memory context blocks

Memory projection and update messages render as a distinct collapsible card in Chat rather than a plain user bubble or generic context row. The header carries the localized **Workspace memory** or **Memory update** label, a **Reference context** marker, an optional **Reset baseline** badge, and a source line with the canonical identity and pinned revisions (`from → to` for updates). The model-visible text remains available behind the disclosure, bounded for display with a truncation notice, while the label and source stay visible when folded. Other message sources fall through to the existing context injection row.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

`apply` registers the main panel at key `memory`, the matching `sidebar.panellist` entry, the Chat chain entry for `conversation.chat.context`, and the package locale dictionaries. The page derives the current Workspace from the root `useSessions` and `useWorkspaces` hooks, injects callbacks that wrap the generated `ctx.remote.memory` endpoints, and keeps snapshot, note, draft, busy, feedback, and delete-confirmation state local to one Workspace view keyed by Workspace identity. Abort controllers cancel stale snapshot and note reads on Workspace, selection, or reload changes.

The context chain entry selects only durable sources with `kind: 'memory'` and `phase: 'baseline' | 'update'`, returning the decoded identity and revisions as `matched`; the component renders the shared content owner props with the package locale seat. Every network failure is normalized to a failure code and opaque details, then mapped to localized copy for the known `memory/*` codes.

### Source map

| File | Role |
|---|---|
| [`src/client/index.ts`](src/client/index.ts) | Plugin entry: dictionary, panel, sidebar, and context-chain registrations |
| [`src/client/MemoryPage.tsx`](src/client/MemoryPage.tsx) | Workspace scoping, list/search, editor, conflict handling, delete confirmation |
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
- **No automation controls yet** — reflection, dream, job-state, and parked-failure controls belong to the later memory automation surface; this page exposes only note curation, status meta, and the current revision.
- **No live push refresh** — the snapshot refreshes after page operations, retries, conflict reloads, and workspace changes; another client's commit appears after the next refresh or reload.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
