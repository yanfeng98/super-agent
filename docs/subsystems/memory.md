# Workspace memory

English | [中文](memory.zh.md)

Workspace memory is an optional, user-private capability that stores durable Markdown notes in one Git repository per workspace identity under the DSH user directory. The [memory package README](../../packages/memory/memory/README.md) owns the repository, note, credential, projection budget, and Remote contracts; the [memory session integration README](../../packages/memory/memory-session/README.md) owns the `memory` tool, `/memory` commands, write nudge, settle notifications, and top-level projection delivery; the [memory automation README](../../packages/memory/memory-automation/README.md) owns durable reflection, settled-turn facts extraction, and dream consolidation jobs, the read-only recall sidecar and safe reminder delivery, isolated draft workers, parent validation, and validated auto-commit; the [Web memory page README](../../packages/client/ui-memory/README.md) owns the sidebar page, model/job controls, editor, and dedicated context blocks. This page records the service boundary and how the subsystem fits the Host.

## Identity and authority

A session working directory inside a Git checkout resolves to the main checkout/common repository root, so linked worktrees share one repository; outside Git it resolves to the canonical working directory. The memory repository and its runtime state directory are created lazily on the first write. Only committed `HEAD` is authoritative: working-tree edits remain invisible to projection, search, and listing until committed.

## Notes and commits

A valid note is a repository-relative `.md` path with YAML frontmatter carrying a non-empty `description`. Path traversal, absolute prefixes, backslashes, `.git` segments, symlinks, oversized notes, malformed frontmatter, and recognized credential patterns are rejected with typed `MemoryError` codes; credential errors name only their pattern categories. Commits are serialized across sessions and processes by a runtime file lock and update `HEAD` atomically through Git plumbing. Commit trailers record writer kind, session id, and turn id when applicable.

## Projection and tool consumption

The memory service compiles bounded baseline and update projections from committed notes and the pinned revision. The session integration registers the host-only `memoryContext` projection, injects baseline or update messages and the cadence-based write nudge at pre-step for top-level sessions only, and exposes the `memory` tool through the tool registry. When a command registry is composed, it also registers `/memory` with `status`, `list`, `search`, `open`, `reflect`, `dream`, `retry`, and `jobs` subcommands that answer without a model round trip and return actionable usage, model, job, and repository errors. The session integration reports accepted top-level user prompts and settle boundaries to the memory service; the separate automation runtime consumes them, runs reflection, settled-turn facts extraction, and dream consolidation in isolated drafts through internal model workers, and commits parent-validated changes through the same service. Dream consolidation runs after the configured idle delay, on top-level session close, or manually at most once per minimum interval for automatic triggers; stored older top-level sessions of the same workspace are available for manual reflection with bounded masked snapshots. The automation runtime also runs one read-only recall sidecar per active top-level session: it captures a bounded redacted event window, generates deterministic lexical candidates from committed notes, wakes a closed-tool judge only for fresh candidates within cooldown and lease bounds, revalidates the declarative reminder in the parent, and delivers a logged sourced reminder message at a safe active boundary. Successful first-party `read`, `edit`, and `write` calls touching another project identity with an existing memory repository make that project eligible as a read-only recall source up to the three most recent touched projects and at most half of a wake's candidate allowance; external system notes are not projected and touched repositories are never written, external paths use identity-qualified labels, and an unreadable external repository is skipped without blocking current-workspace recall. It consumes the same service without changing the service's ownership of identity, validation, commits, and projection compilation.

## Management Remote and Web surface

The service exposes a typed `memory` Remote namespace (`workspaceSnapshot`, `workspaceRead`, `workspaceWrite`, `workspaceDelete`, `workspaceReflect`, `workspaceDream`, `workspaceRetry`, and `workspaceAcknowledgeNotice`) used by the Web memory page. Snapshot and read return committed data, effective background model status with dedicated/inherited source and availability, durable reflection, facts extraction, and dream job views, any pending one-time inherited-cost notice, and visible durable-state degradation; write and delete commit as writer kind `user` with an explicit `expectedRevision` so a moved `HEAD` fails as `memory/conflict` with current and expected revisions and leaves the draft intact; reflect (for a live or older stored top-level session of the workspace), dream, and retry drive the automation runtime through the same validated commit path; acknowledgement clears the session notice without entering model context. Validation failures map to typed `memory/*` Remote failures, credential rejections name only pattern categories, and expected failures never create partial commits. The Web page is scoped to the current workspace: it lists system and external notes, filters by path and description, opens a stored note for editing, saves and deletes with frontmatter validation and optimistic conflict handling, shows model source and degraded state, dismisses the one-time inherited-cost notice, selects the current or an older same-workspace top-level session for reflection, triggers dream consolidation, retries parked jobs, and shows an explicit empty state when no workspace is available. Chat renders memory baseline and update messages through the `conversation.chat.context` chain as a dedicated collapsible block with the label, source identity, and pinned revision visible, renders write nudges as a distinct write-reminder card, and renders recall reminders as a distinct memory-reminder block with the source note path and reference-only disclaimer visible; other context sources keep the generic row.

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
 * Resolve the memory identity of another project that contains a successfully
 * touched local file path, without creating its memory repository. Only an
 * identity whose repository already exists is returned.
 * @param filePath - touched local file or directory path.
 * @param signal - optional cancellation.
 * @returns the containing project identity with an existing repository, or null.
 */
async resolveTouchedProject(filePath: string, signal?: AbortSignal): Promise<MemoryIdentity | null>

/**
 * Mask recognized credential material in text before model-bound rendering.
 * @param text - text to mask.
 * @returns text with recognized credential spans replaced by `***`.
 */
mask(text: string): string

/**
 * Attach the optional automatic memory runtime that supplies model, job, and
 * reflection status. Only one runtime may be attached at a time.
 * @param face - automatic memory runtime implementation.
 * @returns disposer detaching this exact runtime.
 */
attachAutomation(face: MemoryAutomationFace): () => void

/**
 * Validate one complete note text against the configured format, byte limit,
 * and credential screening rules.
 * @param content - untrusted complete Markdown note text.
 * @returns the same validated content.
 */
validateNoteContent(content: string): string

/**
 * Validate one untrusted repository-relative note path, including credential
 * screening and traversal rules.
 * @param path - untrusted note path.
 * @returns the validated path.
 */
validateNotePath(path: string): string

/**
 * Check whether a provider/model selection can currently be prepared.
 * @param provider - provider route.
 * @param model - model id.
 * @param reasoningEffort - optional explicit reasoning effort.
 * @param signal - cancellation.
 * @returns null when available, or a safe actionable reason.
 */
async checkModelAvailable( provider: string, model: string, reasoningEffort: string | undefined, signal?: AbortSignal, ): Promise<string | null>

/**
 * Read the effective background memory model for one workspace/session.
 * @param sessionId - current top-level session, when known.
 * @param signal - cancellation.
 * @returns effective source, provider/model selection, and availability.
 */
async modelStatus(sessionId?: string, signal?: AbortSignal): Promise<MemoryModelStatus>

/**
 * Read automation status for one workspace: effective model, jobs, notice, and
 * durable-state health.
 * @param cwd - workspace working directory.
 * @param sessionId - current top-level session, when known.
 * @param signal - cancellation.
 * @returns automation status; empty jobs and base model status without a runtime.
 */
async automationStatus( cwd: string, sessionId: string | undefined, signal?: AbortSignal, ): Promise<MemoryAutomationStatus>

/**
 * Notify the automatic runtime that a top-level session accepted a user prompt.
 * @param input - workspace directory and session identity.
 */
async notifyPromptAccepted(input: { readonly cwd: string; readonly sessionId: string }): Promise<void>

/**
 * Evaluate automatic reflection triggers at a session settle boundary.
 * @param input - workspace directory, session identity, trigger, and turn.
 */
async evaluateReflection(input: { readonly cwd: string readonly sessionId: string readonly trigger: Exclude<MemoryReflectionTrigger, 'manual'> readonly turnId?: string }): Promise<void>

/**
 * Record one settled top-level turn delta and enqueue facts extraction once
 * the configured debounce count is reached.
 * @param input - workspace directory, session identity, and settled turn.
 */
async evaluateFacts(input: { readonly cwd: string readonly sessionId: string readonly turnId?: string }): Promise<void>

/**
 * Enqueue one manual reflection for a workspace session.
 * @param cwd - workspace working directory.
 * @param sessionId - top-level workspace session to reflect on, live or stored.
 * @param turnId - originating turn, when the request came from a turn.
 * @returns the created or coalesced job view.
 */
async requestReflection(cwd: string, sessionId: string, turnId?: string): Promise<MemoryJobView>

/**
 * Enqueue one manual dream consolidation for a workspace.
 * @param cwd - workspace working directory.
 * @param sessionId - current top-level session used for inherited model selection, when available.
 * @returns the created or coalesced job view.
 */
async requestDream(cwd: string, sessionId?: string): Promise<MemoryJobView>

/**
 * Schedule the idle dream check for one top-level workspace session.
 * @param input - workspace directory and session identity.
 */
async scheduleIdleDream(input: { readonly cwd: string; readonly sessionId: string }): Promise<void>

/**
 * Cancel a pending idle dream check for one session.
 * @param sessionId - top-level session identity.
 */
cancelIdleDream(sessionId: string): void

/**
 * Notify the automatic runtime that one top-level session closed.
 * @param input - workspace directory and session identity.
 */
async notifySessionClosed(input: { readonly cwd: string; readonly sessionId: string }): Promise<void>

/**
 * Retry a parked or backed-off memory job.
 * @param cwd - workspace working directory.
 * @param jobId - exact job identity, or omitted for the latest parked job.
 * @returns the retried job view.
 */
async retryMemoryJob(cwd: string, jobId?: string): Promise<MemoryJobView>

/**
 * Acknowledge one pending one-time memory notice for a session.
 * @param cwd - workspace working directory.
 * @param sessionId - session that received the notice.
 * @param noticeId - notice identity from the snapshot.
 */
async acknowledgeMemoryNotice(cwd: string, sessionId: string, noticeId: string): Promise<void>

/**
 * Read the latest commit attributed to one session through its commit trailers.
 * @param cwd - session working directory.
 * @param sessionId - originating top-level session identity.
 * @param signal - optional cancellation.
 * @returns the latest attributed revision and time, or null when none exists.
 */
async lastCommitForSession( cwd: string, sessionId: string, signal?: AbortSignal, ): Promise<MemorySessionCommit | null>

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
 * Read the committed snapshot at `HEAD` for a previously resolved known
 * identity without creating or writing anything. Used for read-only
 * cross-project recall.
 * @param identityId - known workspace memory identity id.
 * @param signal - optional cancellation.
 * @returns the committed revision and valid notes.
 */
async snapshotByIdentity(identityId: string, signal?: AbortSignal): Promise<MemorySnapshot>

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
 * Search committed notes of a previously resolved known identity without
 * creating or writing anything. Used by read-only cross-project recall.
 * @param identityId - known workspace memory identity id.
 * @param query - non-empty search query.
 * @param signal - optional cancellation.
 * @returns matching note summaries with masked excerpts.
 */
async searchByIdentity(identityId: string, query: string, signal?: AbortSignal): Promise<MemorySearchResult>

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
 * Read one committed note of a previously resolved known identity with
 * recognized credential material masked. Read-only and never writes or
 * creates the repository; used by cross-project recall.
 * @param identityId - known workspace memory identity id.
 * @param path - repository-relative note path inside that identity.
 * @param signal - optional cancellation.
 * @returns the masked note and its committed revision.
 */
async readByIdentity(identityId: string, path: string, signal?: AbortSignal): Promise<MemoryReadResult>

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
 * Enqueue a manual reflection for one workspace session from the Web page.
 * @param request - workspace path and top-level session identity.
 * @param signal - Remote call cancellation signal.
 * @returns the created or coalesced reflection job view.
 */
@Remote('workspaceReflect') async workspaceReflect( request: MemoryWorkspaceReflectRequest, signal: AbortSignal, ): Promise<MemoryJobView>

/**
 * Enqueue a manual dream consolidation for one workspace from the Web page.
 * @param request - workspace path and optional current session identity.
 * @param signal - Remote call cancellation signal.
 * @returns the created or coalesced dream job view.
 */
@Remote('workspaceDream') async workspaceDream( request: MemoryWorkspaceDreamRequest, signal: AbortSignal, ): Promise<MemoryJobView>

/**
 * Retry a parked or backed-off memory job from the Web page.
 * @param request - workspace path and optional exact job identity.
 * @param signal - Remote call cancellation signal.
 * @returns the retried job view.
 */
@Remote('workspaceRetry') async workspaceRetry( request: MemoryWorkspaceRetryRequest, signal: AbortSignal, ): Promise<MemoryJobView>

/**
 * Acknowledge one one-time memory notice for a session from the Web page.
 * @param request - workspace path, session identity, and notice identity.
 * @param signal - Remote call cancellation signal.
 * @returns acknowledgement result.
 */
@Remote('workspaceAcknowledgeNotice') async workspaceAcknowledgeNotice( request: MemoryWorkspaceNoticeAcknowledgeRequest, signal: AbortSignal, ): Promise<MemoryWorkspaceNoticeAcknowledgeValue>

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

Types: [CompileProjectionOptions](../../packages/memory/memory/README.md) · [MemoryAutomationFace](../../packages/memory/memory/README.md) · [MemoryAutomationStatus](../../packages/memory/memory-automation/README.md) · [MemoryChange](../../packages/memory/memory/README.md) · [MemoryCommitOptions](../../packages/memory/memory/README.md) · [MemoryCommitResult](../../packages/memory/memory/README.md) · [MemoryDeleteResult](../../packages/memory/memory/README.md) · [MemoryIdentity](../../packages/memory/memory/README.md) · [MemoryJobView](../../packages/memory/memory/README.md) · [MemoryListResult](../../packages/memory/memory/README.md) · [MemoryModelStatus](../../packages/memory/memory/README.md) · [MemoryNote](../../packages/memory/memory/README.md) · [MemoryProjectionPlan](../../packages/memory/memory/README.md) · [MemoryReadResult](../../packages/memory/memory/README.md) · [MemoryReflectionTrigger](../../packages/memory/memory/README.md) · [MemorySearchResult](../../packages/memory/memory/README.md) · [MemorySessionCommit](../../packages/memory/memory/README.md) · [MemorySnapshot](../../packages/memory/memory/README.md) · [MemoryWorkspaceDreamRequest](../../packages/memory/memory/README.md) · [MemoryWorkspaceNote](../../packages/memory/memory/README.md) · [MemoryWorkspaceNoteDeleteRequest](../../packages/memory/memory/README.md) · [MemoryWorkspaceNoteDeleteValue](../../packages/memory/memory/README.md) · [MemoryWorkspaceNoteReadRequest](../../packages/memory/memory/README.md) · [MemoryWorkspaceNoteWriteRequest](../../packages/memory/memory/README.md) · [MemoryWorkspaceNoteWriteValue](../../packages/memory/memory/README.md) · [MemoryWorkspaceNoticeAcknowledgeRequest](../../packages/memory/memory/README.md) · [MemoryWorkspaceNoticeAcknowledgeValue](../../packages/memory/memory/README.md) · [MemoryWorkspaceReflectRequest](../../packages/memory/memory/README.md) · [MemoryWorkspaceRetryRequest](../../packages/memory/memory/README.md) · [MemoryWorkspaceSnapshot](../../packages/memory/memory/README.md) · [MemoryWorkspaceSnapshotRequest](../../packages/memory/memory/README.md) · [MemoryWriteResult](../../packages/memory/memory/README.md) · [MemoryWriter](../../packages/memory/memory/README.md)

Source: [`packages/memory/memory/src/index.ts`](../../packages/memory/memory/src/index.ts)

<a id="ctxmemoryautomation--memoryautomation"></a>

### `ctx.memoryAutomation` — `MemoryAutomation`

Durable automatic memory runtime. It attaches itself to `ctx.memory` and runs internal model workers only after a trigger or accepted prompt, never as Agent sessions.

```ts cordis-catalog
/**
 * Read automation status for one workspace.
 * @param cwd - workspace working directory.
 * @param sessionId - current top-level session, when known.
 * @param signal - cancellation.
 * @returns effective model, jobs, notice, and health.
 */
async status(cwd: string, sessionId: string | undefined, signal: AbortSignal): Promise<MemoryAutomationStatus>

/**
 * Acknowledge one pending one-time notice.
 * @param input - workspace directory, session identity, and notice identity.
 */
async acknowledgeNotice(input: { readonly cwd: string readonly sessionId: string readonly noticeId: string }): Promise<void>

/**
 * Release startup-gated automatic work after an accepted top-level user prompt.
 * @param input - workspace directory and session identity.
 */
async notifyPromptAccepted(input: { readonly cwd: string; readonly sessionId: string }): Promise<void>

/**
 * Evaluate automatic reflection triggers at a settle boundary.
 * @param input - workspace directory, session identity, trigger, and turn.
 */
async evaluateReflection(input: { readonly cwd: string readonly sessionId: string readonly trigger: Exclude<MemoryReflectionTrigger, 'manual'> readonly turnId?: string }): Promise<void>

/**
 * Record one settled top-level turn delta and enqueue facts extraction once
 * the configured debounce count is reached.
 * @param input - workspace directory, session identity, and settled turn.
 */
async evaluateFacts(input: { readonly cwd: string readonly sessionId: string readonly turnId?: string }): Promise<void>

/**
 * Enqueue a manual reflection for one workspace session, live or stored in
 * this workspace.
 * @param input - workspace directory, session identity, and optional turn.
 * @returns the created or coalesced job view.
 */
async reflect(input: { readonly cwd: string readonly sessionId: string readonly turnId?: string }): Promise<MemoryJobView>

/**
 * Enqueue a manual dream consolidation for one workspace. Manual requests
 * bypass the automatic minimum interval and coalesce with active or queued
 * dream jobs.
 * @param input - workspace directory and optional current session identity.
 * @returns the created or coalesced job view.
 */
async dream(input: { readonly cwd: string; readonly sessionId?: string }): Promise<MemoryJobView>

/**
 * Schedule the idle dream check for one top-level workspace session.
 * @param input - workspace directory and session identity.
 * @returns after the timer is scheduled.
 */
scheduleIdleDream(input: { readonly cwd: string; readonly sessionId: string }): Promise<void>

/**
 * Cancel a pending idle dream check for one session.
 * @param sessionId - top-level session identity.
 */
cancelIdleDream(sessionId: string): void

/**
 * Observe that a top-level workspace session closed and evaluate a close-triggered dream.
 * @param input - workspace directory and session identity.
 */
async notifySessionClosed(input: { readonly cwd: string; readonly sessionId: string }): Promise<void>

/**
 * Retry a parked or backed-off job, preserving its captured input.
 * @param input - workspace directory and optional exact job identity.
 * @returns the retried job view.
 */
async retry(input: { readonly cwd: string; readonly jobId?: string }): Promise<MemoryJobView>
```

Types: [MemoryAutomationStatus](../../packages/memory/memory-automation/README.md) · [MemoryJobView](../../packages/memory/memory/README.md) · [MemoryReflectionTrigger](../../packages/memory/memory/README.md)

Source: [`packages/memory/memory-automation/src/index.ts`](../../packages/memory/memory-automation/src/index.ts)
<!-- END GENERATED cordis-surface -->
