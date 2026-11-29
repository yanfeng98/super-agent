# Offline Markdown search

## Problem Statement

This repository keeps its knowledge in Markdown documents: the README, the GLOSSARY, the notes under
`.agents/notes/`, and the specifications under `docs/specs/`. As the corpus grows, finding every place a word or a
sentence appears means opening documents one by one, and using an online search service is not always possible or
acceptable.

The request is an offline search that covers this repository's Markdown documents only. It has to run on the local
machine with no network access, no external service, and no interactive or graphical interface. Content that is not a
Markdown document is outside the search scope.

## Solution

`md-search` is a terminal command that runs inside a Git worktree. Its usage is `md-search KEYWORD [KEYWORD ...]`, and
it prints one line per hit as `path:line:content`. A line is a hit only when it contains every keyword, matched as a
case-insensitive literal string.

The command keeps a derived SQLite search index in an operating-system cache directory outside the worktree. Before
each search it reconciles the index with the worktree, then answers the query from the index. The index is disposable
and rebuilds from the documents on the next search. Search output, ordering, the stdout/stderr split and exit codes
form a fixed contract, so the command can be called from scripts.

## User Stories

- As a repository maintainer, I want to find every Markdown line that contains all my keywords, so that I can locate a
  topic without reading documents one by one.
- As a contributor working offline, I want the search to run without network access or an external service.
- As a user, I want hits as `path:line:content` with repository-relative paths, so that I can jump to the exact place.
- As a user, I want to run the command while inside a Git worktree, so that it fits the shell I am already using.
- As a user, I want new, changed and deleted Markdown documents to be reflected on the next search without a manual
  rebuild step.
- As a user, I want untracked Markdown documents that are not ignored to be searchable, and ignored or non-Markdown
  files to stay out of the hits.
- As a user, I want predictable ordering and exit codes, so that I can script the command.
- As a user, I want to delete the index at any time and still get correct hits afterwards.
- As a reader of both Chinese and English documents, I want the same matching rules for both.

## Implementation Decisions

### Command shape

- `md-search` is a single executable Python 3 file at the repository root, run directly (for example
  `./md-search KEYWORD`). It requires Python 3 and `git`; there is no build step, no installation step, and no
  third-party dependency.
- Usage is `md-search KEYWORD [KEYWORD ...]`. At least one keyword is required; an invocation without one is an error
  (exit 2) reported on stderr.
- The command locates the Git worktree root from the current directory and searches that whole worktree. It refuses to
  run outside a Git worktree (exit 2).

### Document scope

- In scope: every `.md` file that Git tracks, plus every `.md` file that is untracked and not excluded by
  `.gitignore`.
- Out of scope: files Git ignores and files whose name does not end in `.md`.
- Discovery is relative to the worktree root. Tracked documents come from `git ls-files`; untracked documents come
  from `git ls-files --others --exclude-standard`. A tracked document stays in scope even if a `.gitignore` pattern
  would match it.
- A name ends in `.md` when the suffix is exactly `.md`; `.MD` and other extensions are not in scope.

### Query matching

- Keywords are separated by whitespace, and at least one keyword is required.
- A line is a hit only when it contains every keyword.
- Matching is literal and case-insensitive: a keyword matches when it occurs as a substring of the line, compared
  under Unicode case folding.
- Query syntax is limited to the keyword list: regular expressions and other query syntax are not supported.
- There is no tokenization, stemming, fuzzy matching, word-boundary matching, or relevance scoring.

### Search index

- The index is one SQLite file under an operating-system cache directory outside the worktree — by default
  `$XDG_CACHE_HOME/md-search/` or, when `XDG_CACHE_HOME` is unset, `~/.cache/md-search/`. The file is per worktree,
  named from a hash of the worktree's absolute path, and the directory and file are created on demand.
- The index is derived data: it is never committed, never written into the worktree, and safe to delete. The next
  search rebuilds whatever is missing.
- No background process or service maintains the index; the command refreshes it at the start of each search.
- For each in-scope document the index stores the repository-relative path, modification time, size, and the
  document's text lines with their 1-based line numbers.
- Refresh compares modification time and size with the stored values. Unchanged documents keep their indexed lines;
  new or changed documents are read again and replace their previous entry; documents no longer in scope, including
  deleted and renamed documents, are removed.

### Output contract

- Each hit is one line: `path:line:content`. `path` is relative to the worktree root, `line` is the 1-based line
  number, and `content` is the line text with its line ending removed and other characters preserved.
- Hits are ordered by path and then by line number.
- Hits go to stdout. Errors and usage messages go to stderr. Nothing else is written to stdout.
- Exit status is 0 when there is at least one hit, 1 when there are no hits, and 2 on any error, such as running
  outside a Git worktree, a failed Git invocation, an unreadable document, or an index read/write failure.

## Testing Decisions

- Tests are black box at the command-line boundary. They invoke the command in a real temporary Git worktree with real
  Markdown documents and assert only on stdout, stderr, exit status, and files visible in the worktree.
- Tests do not import or call the command's internal functions and do not inspect the SQLite schema.
- The suite covers tracked documents, untracked documents that are not ignored, ignored documents and directories,
  non-Markdown files, and additions, modifications and deletions between searches. It also covers the output order
  and the three exit statuses.
- Deleting the index and searching again must produce the same hits, proving the index is disposable and rebuilt.
- Tests point the cache directory at a temporary location through `XDG_CACHE_HOME` so they never touch the user's real
  cache. The suite uses Python 3's standard-library test runner; the repository has no earlier test suite to extend.

## Out of Scope

- Interactive, terminal-UI, web or graphical interfaces.
- Searching PDFs, web pages, source code, or any file that is not a Markdown document.
- Network access, external search services, and shared or committed indexes.
- A background daemon or service that keeps the index warm.
- Regular expressions, other query syntax, tokenization, stemming, fuzzy matching, word-boundary matching, and
  relevance ranking.
- Searching outside the current Git worktree or across multiple repositories.

## Further Notes

- The modification-time and size check is the whole freshness rule. A content change that preserves both values is
  not picked up until the index is deleted and rebuilt; content hashing is deliberately not part of the refresh.
- Because every text line is indexed, headings, prose, lists and fenced code blocks are all searchable.
- The search reads only Markdown documents, so the command itself and the repository's other files never appear in
  hits.
- Chinese text has no case and no word boundaries; literal substring matching treats it the same as English text.
- The index lives on the machine that runs the command. Another worktree builds its own index.
