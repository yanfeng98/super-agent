# Agent Note: Index offline Markdown search in a derived SQLite cache

Status: implemented

English | [中文](2026-11-29-offline-markdown-search-derived-sqlite-index.zh.md)

## Problem

`md-search` must answer repeated keyword queries over a repository whose Markdown documents change. Reading and
parsing every in-scope document on every invocation is simple and current, but each search then costs as much as the
whole corpus. Committing a prebuilt index would make searches fast and shareable, but the index would go stale on
every edit, enter every diff, and become a second copy of content the repository already versions. Keeping the index
in memory avoids persistent state, but a one-shot command rebuilds it on every invocation, so it buys nothing over
scanning.

The repository also has to stay clean: the index is derived data, not source, and must not be committed or written
into the worktree.

## Decision

`md-search` keeps one SQLite index file in an operating-system cache directory outside the worktree (under
`$XDG_CACHE_HOME/md-search/`, falling back to `~/.cache/md-search/`), one file per worktree named from a hash of the
worktree's absolute path. The directory and file are created on demand.

The index is derived: deleting it is safe, and the next search rebuilds it from the in-scope documents. It is never
committed and never written into the worktree, and no daemon or background process keeps it current.

Before each search the command reconciles the index with the worktree. It compares each document's modification time
and size with the stored values; unchanged documents keep their indexed lines, new or changed documents are read again
and replace their previous entry, and documents no longer in scope are removed. The comparison and the query use the
index, so an unchanged document is not read again.

Each indexed document records its repository-relative path, modification time, size, and its text lines with their
line numbers. Storing numbered lines is what lets the command print `path:line:content` without reopening documents
and keeps every hit's line number exact.

## Alternatives considered

**Scan the Markdown documents on every search.** This keeps no derived state and cannot go stale, but every
invocation reads and parses the full corpus, so repeated searches pay the first search's cost again. It gives up the
speed and line reuse a persistent index provides.

**Commit a prebuilt index into the repository.** A committed index is fast for every clone and needs no per-machine
build. It loses because the index changes with every document edit: it pollutes diffs, conflicts with concurrent
edits, and reports stale data whenever it is not regenerated in the same change. The repository would also carry a
second copy of content it already versions.

**Keep the index in memory only.** This avoids persistent state and cleanup, but a one-shot command rebuilds the
index from scratch on every invocation, so it provides no benefit over scanning.

**Store the index as a plain text or JSON file.** A single non-database file would be easier to inspect, but
line-level lookup, per-document replacement and atomic updates would have to be written by hand. SQLite is in the
Python standard library and provides a single file, transactions and indexed access without a dependency.

## Consequences

- Repeated searches over an unchanged corpus read lines from the index instead of re-reading and re-parsing documents.
- The index is machine-local and disposable; deleting it is safe, and a search on a new machine pays one full scan.
- The repository stays clean: no index file is committed or written into the worktree.
- Freshness is bounded by the modification-time and size check; a content change that preserves both values is not
  detected until the index is deleted and rebuilt.
- The cache directory is an implementation detail. A cache that cannot be created or written is an error, not a
  silent fallback to scanning.
