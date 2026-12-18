# 工作区记忆

[English](memory.md) | 中文

工作区记忆是可选的用户私有能力，在 DSH 用户目录下为每个工作区身份用一个 Git 仓库存储持久 Markdown 笔记。[记忆包 README](../../packages/memory/memory/README.zh.md) 负责仓库、笔记、凭据、投影预算与 Remote 契约；[记忆会话集成 README](../../packages/memory/memory-session/README.zh.md) 负责 `memory` 工具、`/memory` 命令、写入提醒、settle 通知与顶层投影投递；[记忆自动化 README](../../packages/memory/memory-automation/README.zh.md) 负责持久反思、已结束回合事实抽取与梦境整理任务、只读召回旁路与安全提醒投递、隔离草稿 worker、父进程校验与校验后自动提交；[Web 记忆页面 README](../../packages/client/ui-memory/README.zh.md) 负责侧栏页面、模型/任务控件、编辑器与专用上下文块。本页记录服务边界以及本子系统如何融入 Host。

## 身份与权威

Git 检出内的工作目录解析为主检出/公共仓库根目录，因此链接的 worktree 共享一个仓库；在 Git 之外解析为规范化工作目录。记忆仓库及其运行时状态目录在首次写入时惰性创建。只有已提交的 `HEAD` 是权威记忆：工作树修改在提交前对投影、搜索与列表不可见。

## 笔记与提交

有效笔记是仓库相对的 `.md` 路径，其 YAML frontmatter 携带非空 `description`。路径穿越、绝对前缀、反斜杠、`.git` 段、符号链接、过大笔记、损坏 frontmatter 与已识别凭据模式都会以类型化 `MemoryError` 代码拒绝；凭据错误只报告模式类别。提交通过运行时文件锁跨会话与跨进程串行化，并通过 Git 管线原语原子更新 `HEAD`。提交 trailer 记录写入者类别、会话 id 与适用时的回合 id。

## 投影与工具消费

记忆服务从已提交笔记与钉住修订编译有界基线与更新投影。会话集成注册仅 Host 的 `memoryContext` 投影，只在顶层会话的 pre-step 注入基线或更新消息与按节奏触发的写入提醒，并通过工具注册表暴露 `memory` 工具。组合提供命令注册表时，它还注册 `/memory` 的 `status`、`list`、`search`、`open`、`reflect`、`dream`、`retry` 与 `jobs` 子命令，无需模型回合即可作答，并返回可操作的用法、模型、任务或仓库错误。会话集成把已接受的顶层用户提示与 settle 边界报告给记忆服务；独立自动化运行时消费这些通知，在隔离草稿中由内部模型 worker 执行反思、已结束回合事实抽取与梦境整理，并通过同一服务提交父进程校验后的变更。梦境整理在配置的空闲延迟、顶层会话关闭时自动触发，手动触发也可按需执行；自动触发在每个最小间隔内至多一次；同工作区较旧的已存储顶层会话可用于手动反思，并使用有界遮蔽快照。自动化运行时还为每个活跃顶层会话运行一个只读召回旁路：它捕获有界脱敏事件窗口，从已提交笔记生成确定性词法候选，只在存在新候选且满足冷却与租约限制时唤醒封闭工具判断者，由父进程复核陈述性提醒，并在活跃会话的安全边界投递已记录的带来源提醒消息。成功的一手 `read`、`edit` 与 `write` 调用若触及另一个已有记忆仓库的项目身份，会让该项目成为只读召回来源，最近最多三个已触及项目可用且最多占一次唤醒候选名额的一半；外部 `system/` 笔记不投影，已触及仓库绝不写入，外部路径使用带身份限定的标签，单个外部仓库不可读时会被跳过而不阻塞当前工作区召回。它消费同一服务，但不改变服务对身份、校验、提交与投影编译的所有权。

## 管理 Remote 与 Web 界面

服务暴露类型化的 `memory` Remote 命名空间（`workspaceSnapshot`、`workspaceRead`、`workspaceWrite`、`workspaceDelete`、`workspaceReflect`、`workspaceDream`、`workspaceRetry` 与 `workspaceAcknowledgeNotice`）供 Web 记忆页面使用。快照与读取返回已提交数据、带专用/继承来源与可用性的生效后台模型状态、持久反思、事实抽取与梦境任务视图、任意待处理一次性记忆提示以及可见持久状态降级；写入与删除以 `user` 写入者类型并携带显式 `expectedRevision` 提交，因此移动后的 `HEAD` 会以带当前与预期修订的 `memory/conflict` 失败并保留草稿；反思（支持活跃或较旧已存储的同工作区顶层会话）、梦境与重试通过同一校验提交路径驱动自动化运行时；确认操作清除会话提示而不进入模型上下文。校验失败映射为类型化 `memory/*` Remote 失败，凭据拒绝只报告模式类别，预期失败绝不产生部分提交。Web 页面只作用于当前工作区：列出系统笔记与其他笔记、按路径与描述筛选、打开存储笔记编辑、带 frontmatter 校验与乐观冲突处理保存和删除、显示模型来源与降级状态、忽略待处理的一次性记忆提示、选择当前或同工作区较旧顶层会话进行反思、触发梦境整理、重试停泊任务，并在没有可用工作区时显示明确空状态。Chat 通过 `conversation.chat.context` 链条把记忆基线与更新消息渲染为专用可折叠块，折叠时标签、来源身份与钉住修订仍可见，把写入提醒渲染为独立提醒卡片，并把召回提醒渲染为独立记忆提醒块，显示来源笔记路径与仅供参考免责声明；其他上下文来源保留通用行。

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.zh.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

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

Types: [CompileProjectionOptions](../../packages/memory/memory/README.zh.md) · [MemoryAutomationFace](../../packages/memory/memory/README.zh.md) · [MemoryAutomationStatus](../../packages/memory/memory-automation/README.zh.md) · [MemoryChange](../../packages/memory/memory/README.zh.md) · [MemoryCommitOptions](../../packages/memory/memory/README.zh.md) · [MemoryCommitResult](../../packages/memory/memory/README.zh.md) · [MemoryDeleteResult](../../packages/memory/memory/README.zh.md) · [MemoryIdentity](../../packages/memory/memory/README.zh.md) · [MemoryJobView](../../packages/memory/memory/README.zh.md) · [MemoryListResult](../../packages/memory/memory/README.zh.md) · [MemoryModelStatus](../../packages/memory/memory/README.zh.md) · [MemoryNote](../../packages/memory/memory/README.zh.md) · [MemoryProjectionPlan](../../packages/memory/memory/README.zh.md) · [MemoryReadResult](../../packages/memory/memory/README.zh.md) · [MemoryReflectionTrigger](../../packages/memory/memory/README.zh.md) · [MemorySearchResult](../../packages/memory/memory/README.zh.md) · [MemorySessionCommit](../../packages/memory/memory/README.zh.md) · [MemorySnapshot](../../packages/memory/memory/README.zh.md) · [MemoryWorkspaceDreamRequest](../../packages/memory/memory/README.zh.md) · [MemoryWorkspaceNote](../../packages/memory/memory/README.zh.md) · [MemoryWorkspaceNoteDeleteRequest](../../packages/memory/memory/README.zh.md) · [MemoryWorkspaceNoteDeleteValue](../../packages/memory/memory/README.zh.md) · [MemoryWorkspaceNoteReadRequest](../../packages/memory/memory/README.zh.md) · [MemoryWorkspaceNoteWriteRequest](../../packages/memory/memory/README.zh.md) · [MemoryWorkspaceNoteWriteValue](../../packages/memory/memory/README.zh.md) · [MemoryWorkspaceNoticeAcknowledgeRequest](../../packages/memory/memory/README.zh.md) · [MemoryWorkspaceNoticeAcknowledgeValue](../../packages/memory/memory/README.zh.md) · [MemoryWorkspaceReflectRequest](../../packages/memory/memory/README.zh.md) · [MemoryWorkspaceRetryRequest](../../packages/memory/memory/README.zh.md) · [MemoryWorkspaceSnapshot](../../packages/memory/memory/README.zh.md) · [MemoryWorkspaceSnapshotRequest](../../packages/memory/memory/README.zh.md) · [MemoryWriteResult](../../packages/memory/memory/README.zh.md) · [MemoryWriter](../../packages/memory/memory/README.zh.md)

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

Types: [MemoryAutomationStatus](../../packages/memory/memory-automation/README.zh.md) · [MemoryJobView](../../packages/memory/memory/README.zh.md) · [MemoryReflectionTrigger](../../packages/memory/memory/README.zh.md)

Source: [`packages/memory/memory-automation/src/index.ts`](../../packages/memory/memory-automation/src/index.ts)
<!-- END GENERATED cordis-surface -->
