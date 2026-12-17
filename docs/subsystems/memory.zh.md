# 工作区记忆

[English](memory.md) | 中文

工作区记忆是可选的用户私有能力，在 DSH 用户目录下为每个工作区身份用一个 Git 仓库存储持久 Markdown 笔记。[记忆包 README](../../packages/memory/memory/README.zh.md) 负责仓库、笔记、凭据与投影预算契约；[记忆会话集成 README](../../packages/memory/memory-session/README.zh.md) 负责 `memory` 工具与顶层投影投递。本页记录服务边界以及本子系统如何融入 Host。

## 身份与权威

Git 检出内的工作目录解析为主检出/公共仓库根目录，因此链接的 worktree 共享一个仓库；在 Git 之外解析为规范化工作目录。记忆仓库及其运行时状态目录在首次写入时惰性创建。只有已提交的 `HEAD` 是权威记忆：工作树修改在提交前对投影、搜索与列表不可见。

## 笔记与提交

有效笔记是仓库相对的 `.md` 路径，其 YAML frontmatter 携带非空 `description`。路径穿越、绝对前缀、反斜杠、`.git` 段、符号链接、过大笔记、损坏 frontmatter 与已识别凭据模式都会以类型化 `MemoryError` 代码拒绝；凭据错误只报告模式类别。提交通过运行时文件锁跨会话与跨进程串行化，并通过 Git 管线原语原子更新 `HEAD`。提交 trailer 记录写入者类别、会话 id 与适用时的回合 id。

## 投影与工具消费

记忆服务从已提交笔记与钉住修订编译有界基线与更新投影。会话集成注册仅 Host 的 `memoryContext` 投影，只在顶层会话的 pre-step 注入基线或更新消息，并通过工具注册表暴露 `memory` 工具。内部写入者与召回 sidecar 之后消费同一服务；它们不改变服务对身份、校验、提交与投影编译的所有权。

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
 * Compile the baseline or update projection for one model step from the
 * committed `HEAD` and the session's pinned revision.
 * @param cwd - session working directory.
 * @param options - pinned revision, forced baseline, and cancellation.
 * @returns the projection plan; `none` when no message should be injected.
 */
async compileProjection( cwd: string, options: CompileProjectionOptions = {}, ): Promise<MemoryProjectionPlan>
```

Types: [CompileProjectionOptions](../../packages/memory/memory/README.zh.md) · [MemoryChange](../../packages/memory/memory/README.zh.md) · [MemoryCommitOptions](../../packages/memory/memory/README.zh.md) · [MemoryCommitResult](../../packages/memory/memory/README.zh.md) · [MemoryDeleteResult](../../packages/memory/memory/README.zh.md) · [MemoryIdentity](../../packages/memory/memory/README.zh.md) · [MemoryListResult](../../packages/memory/memory/README.zh.md) · [MemoryProjectionPlan](../../packages/memory/memory/README.zh.md) · [MemoryReadResult](../../packages/memory/memory/README.zh.md) · [MemorySearchResult](../../packages/memory/memory/README.zh.md) · [MemorySnapshot](../../packages/memory/memory/README.zh.md) · [MemoryWriteResult](../../packages/memory/memory/README.zh.md) · [MemoryWriter](../../packages/memory/memory/README.zh.md)

Source: [`packages/memory/memory/src/index.ts`](../../packages/memory/memory/src/index.ts)
<!-- END GENERATED cordis-surface -->
