# Agent Note: Per-workspace memory repository in the user's DSH directory

Status: implemented

English | [中文](2026-12-17-per-workspace-memory-repository-in-the-user-s-dsh-directory.zh.md)

## Problem

DSH has session logs and hand-written AGENTS.md but no distilled memory that survives across sessions. Memory needs an owner, a sharing scope, and a storage medium. Putting memory in the project repository would mix personal or automatically inferred experience with versioned team instructions, collide with AGENTS.md, and let one clone's memory leak through code review. One global user memory would conflate unrelated projects and make deletion and privacy hard to reason about. A server or vector database would add an external dependency and make the stored knowledge harder to inspect and move. We need a place that is auditable, user-owned, and scoped to the project it describes.

## Decision

Each workspace identity owns one user-private memory repository stored as Markdown notes under the user's DSH directory, outside the project repository. The identity derives from the project's canonical repository checkout, so linked worktrees share memory, or from the working directory outside a repository. Committed history is the only authoritative memory; each commit records its writer, originating session, and turn. The reserved system namespace holds small always-projected notes, while other notes are listed by path and description and read on demand. AGENTS.md remains a separate, user-maintained instruction source and is never written by memory features. Memory is enabled per profile and starts empty for a workspace; older sessions are not backfilled automatically.

## Alternatives considered

Store memory inside the project repository for team sharing and travel with the clone; use one global user memory across all projects; persist memory in an opaque SQLite or vector database; add a cloud synchronization service in the first release.

## Consequences

Memory does not follow a clone to another machine or another team member, and users must treat the DSH directory as the unit to back up or delete. Worktrees of one checkout share a repository, while separate clones stay isolated. Markdown and Git make every change inspectable, editable, and revertible, but direct filesystem edits do not count until committed. Per-workspace ownership avoids accidental cross-project leakage, and a later explicit export or synchronization feature can build on the committed repository without changing the identity or projection rules.
