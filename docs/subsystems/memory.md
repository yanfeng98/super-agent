# Workspace memory

English | [中文](memory.zh.md)

Workspace memory is an optional, user-private capability that stores durable Markdown notes in one Git repository per workspace identity under the DSH user directory. The [memory package README](../../packages/memory/memory/README.md) owns the repository, note, credential, projection budget, and Remote contracts; the [memory session integration README](../../packages/memory/memory-session/README.md) owns the `memory` tool, `/memory` command, and top-level projection delivery; the [Web memory page README](../../packages/client/ui-memory/README.md) owns the sidebar page, editor, and dedicated context blocks. This page records the service boundary and how the subsystem fits the Host.

## Identity and authority

A session working directory inside a Git checkout resolves to the main checkout/common repository root, so linked worktrees share one repository; outside Git it resolves to the canonical working directory. The memory repository and its runtime state directory are created lazily on the first write. Only committed `HEAD` is authoritative: working-tree edits remain invisible to projection, search, and listing until committed.

## Notes and commits

A valid note is a repository-relative `.md` path with YAML frontmatter carrying a non-empty `description`. Path traversal, absolute prefixes, backslashes, `.git` segments, symlinks, oversized notes, malformed frontmatter, and recognized credential patterns are rejected with typed `MemoryError` codes; credential errors name only their pattern categories. Commits are serialized across sessions and processes by a runtime file lock and update `HEAD` atomically through Git plumbing. Commit trailers record writer kind, session id, and turn id when applicable.

## Projection and tool consumption

The memory service compiles bounded baseline and update projections from committed notes and the pinned revision. The session integration registers the host-only `memoryContext` projection, injects baseline or update messages at pre-step for top-level sessions only, and exposes the `memory` tool through the tool registry. When a command registry is composed, it also registers `/memory` with `status`, `list`, `search`, and `open` subcommands that answer without a model round trip and return actionable usage or repository errors. Internal writers and recall sidecars consume the same service later; they do not change the service's ownership of identity, validation, commits, and projection compilation.

## Management Remote and Web surface

The service exposes a typed `memory` Remote namespace (`workspaceSnapshot`, `workspaceRead`, `workspaceWrite`, and `workspaceDelete`) used by the Web memory page. Snapshot and read return committed data; write and delete commit as writer kind `user` with an explicit `expectedRevision` so a moved `HEAD` fails as `memory/conflict` with current and expected revisions and leaves the draft intact. Validation failures map to typed `memory/*` Remote failures, credential rejections name only pattern categories, and expected failures never create partial commits. The Web page is scoped to the current workspace: it lists system and external notes, filters by path and description, opens a stored note for editing, saves and deletes with frontmatter validation and optimistic conflict handling, and shows an explicit empty state when no workspace is available. Chat renders memory baseline and update messages through the `conversation.chat.context` chain as a dedicated collapsible block with the label, source identity, and pinned revision visible; other context sources keep the generic row.

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

<a id="ctxmemory--memoryservice"></a>

### `ctx.memory` — `MemoryService`

Workspace memory service. It registers no prompt, tool, or model behavior; the memory session integration consumes this service through `ctx.memory`.

```ts cordis-catalog
/**
 * Resolve the workspace memory identity for a session working directory.
 * @param cwd - session working directory.
 * @param signal - optional cancellation.
 * @returns the canonical identity, repository path, and runtime path.
 */
resolveIdentity(cwd: string, signal?: AbortSignal): Promise<MemoryIdentity>

/**
 * Mask recognized credential material in text before model-bound rendering.
 * @param text - text to mask.
 * @returns text with recognized credential spans replaced by `***`.
 */
mask(text: string): string

/**
 * Read the committed snapshot at `HEAD` without creating a repository.
 * Returned notes contain raw stored text; callers rendering toward a model
 * must use the masked list/search/read/compile methods.
 * @param cwd - session working directory.
 * @param signal - optional cancellation.
 * @returns the committed revision and valid notes.
 */
async snapshot(cwd: string, signal?: AbortSignal): Promise<MemorySnapshot>

/**
 * List committed memory notes with credential-masked paths and descriptions.
 * @param cwd - session working directory.
 * @param signal - optional cancellation.
 * @returns the committed revision and note summaries.
 */
async list(cwd: string, signal?: AbortSignal): Promise<MemoryListResult>

/**
 * Search committed memory notes lexically. All query terms must occur in the
 * note's path, description, or body, ignoring case.
 * @param cwd - session working directory.
 * @param query - non-empty search query.
 * @param signal - optional cancellation.
 * @returns matching note summaries with masked excerpts.
 */
async search(cwd: string, query: string, signal?: AbortSignal): Promise<MemorySearchResult>

/**
 * Read one committed note's stored text without masking for a user-facing
 * editor. Model-bound callers must use {@link MemoryService.read}.
 * @param cwd - session working directory.
 * @param path - repository-relative note path.
 * @param signal - optional cancellation.
 * @returns the stored note and its committed revision, or null when no committed note exists.
 */
async readStored( cwd: string, path: string, signal?: AbortSignal, ): Promise<{ readonly revision: string; readonly note: MemoryNote } | null>

/**
 * Read one committed memory note with recognized credential material masked.
 * @param cwd - session working directory.
 * @param path - repository-relative note path.
 * @param signal - optional cancellation.
 * @returns the masked note and its committed revision.
 */
async read(cwd: string, path: string, signal?: AbortSignal): Promise<MemoryReadResult>

/**
 * Commit one or more validated note changes atomically under the repository
 * write lock.
 * @param cwd - session working directory.
 * @param changes - note writes and deletes.
 * @param writer - writer kind, session id, and turn id recorded in trailers.
 * @param options - optimistic revision check and cancellation.
 * @returns the new revision and per-change outcomes.
 */
async commit( cwd: string, changes: readonly MemoryChange[], writer: MemoryWriter, options: MemoryCommitOptions = {}, ): Promise<MemoryCommitResult>

/**
 * Write one validated note, creating or updating it at committed `HEAD`.
 * @param cwd - session working directory.
 * @param input - note path and complete Markdown content with frontmatter.
 * @param writer - writer kind, session id, and turn id recorded in trailers.
 * @param options - optimistic revision check and cancellation.
 * @returns the new revision and change outcome.
 */
async write( cwd: string, input: { readonly path: string; readonly content: string }, writer: MemoryWriter, options: MemoryCommitOptions = {}, ): Promise<MemoryWriteResult>

/**
 * Delete one committed note.
 * @param cwd - session working directory.
 * @param path - repository-relative note path.
 * @param writer - writer kind, session id, and turn id recorded in trailers.
 * @param options - optimistic revision check and cancellation.
 * @returns the new revision and deletion outcome.
 */
async delete( cwd: string, path: string, writer: MemoryWriter, options: MemoryCommitOptions = {}, ): Promise<MemoryDeleteResult>

/**
 * Read the committed snapshot of one workspace's memory for the Web page.
 * @param request - workspace directory path.
 * @param signal - Remote call cancellation signal.
 * @returns identity, repository location, revision, and note summaries.
 */
@Remote('workspaceSnapshot') async workspaceSnapshot( request: MemoryWorkspaceSnapshotRequest, signal: AbortSignal, ): Promise<MemoryWorkspaceSnapshot>

/**
 * Read one committed note's complete stored text for the Web editor.
 * @param request - workspace directory path and note path.
 * @param signal - Remote call cancellation signal.
 * @returns the stored note and committed revision.
 */
@Remote('workspaceRead') async workspaceRead( request: MemoryWorkspaceNoteReadRequest, signal: AbortSignal, ): Promise<MemoryWorkspaceNote>

/**
 * Create or replace one committed note from the Web page as a user change,
 * rejecting a moved `HEAD` against the editor's loaded revision.
 * @param request - workspace path, note path, complete Markdown content, and expected revision.
 * @param signal - Remote call cancellation signal.
 * @returns the new committed revision and change action.
 */
@Remote('workspaceWrite') async workspaceWrite( request: MemoryWorkspaceNoteWriteRequest, signal: AbortSignal, ): Promise<MemoryWorkspaceNoteWriteValue>

/**
 * Delete one committed note from the Web page as a user change, rejecting a
 * moved `HEAD` against the editor's loaded revision.
 * @param request - workspace path, note path, and expected revision.
 * @param signal - Remote call cancellation signal.
 * @returns the new committed revision.
 */
@Remote('workspaceDelete') async workspaceDelete( request: MemoryWorkspaceNoteDeleteRequest, signal: AbortSignal, ): Promise<MemoryWorkspaceNoteDeleteValue>

/**
 * Compile the baseline or update projection for one model step from the
 * committed `HEAD` and the session's pinned revision.
 * @param cwd - session working directory.
 * @param options - pinned revision, forced baseline, and cancellation.
 * @returns the projection plan; `none` when no message should be injected.
 */
async compileProjection( cwd: string, options: CompileProjectionOptions = {}, ): Promise<MemoryProjectionPlan>
```

Types: [CompileProjectionOptions](../../packages/memory/memory/README.md) · [MemoryChange](../../packages/memory/memory/README.md) · [MemoryCommitOptions](../../packages/memory/memory/README.md) · [MemoryCommitResult](../../packages/memory/memory/README.md) · [MemoryDeleteResult](../../packages/memory/memory/README.md) · [MemoryIdentity](../../packages/memory/memory/README.md) · [MemoryListResult](../../packages/memory/memory/README.md) · [MemoryNote](../../packages/memory/memory/README.md) · [MemoryProjectionPlan](../../packages/memory/memory/README.md) · [MemoryReadResult](../../packages/memory/memory/README.md) · [MemorySearchResult](../../packages/memory/memory/README.md) · [MemorySnapshot](../../packages/memory/memory/README.md) · [MemoryWorkspaceNote](../../packages/memory/memory/README.md) · [MemoryWorkspaceNoteDeleteRequest](../../packages/memory/memory/README.md) · [MemoryWorkspaceNoteDeleteValue](../../packages/memory/memory/README.md) · [MemoryWorkspaceNoteReadRequest](../../packages/memory/memory/README.md) · [MemoryWorkspaceNoteWriteRequest](../../packages/memory/memory/README.md) · [MemoryWorkspaceNoteWriteValue](../../packages/memory/memory/README.md) · [MemoryWorkspaceSnapshot](../../packages/memory/memory/README.md) · [MemoryWorkspaceSnapshotRequest](../../packages/memory/memory/README.md) · [MemoryWriteResult](../../packages/memory/memory/README.md) · [MemoryWriter](../../packages/memory/memory/README.md)

Source: [`packages/memory/memory/src/index.ts`](../../packages/memory/memory/src/index.ts)
<!-- END GENERATED cordis-surface -->
