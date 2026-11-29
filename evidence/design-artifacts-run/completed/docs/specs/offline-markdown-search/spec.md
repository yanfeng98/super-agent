# Offline Markdown Search

## Problem Statement

The repository keeps its documentation in Markdown: `README.md`, `AGENTS.md`, `GLOSSARY.md`, specifications under
`docs/specs/`, and Agent Notes under `.agents/notes/`. As that set grows, a person who remembers a phrase but not the
file must open documents one by one, and a general-purpose search returns non-Markdown files, ignored build output, and
files outside the set I meant to search. There is no local way to search only the repository's Markdown documents,
and the search must work offline, without a network service and without sending document text off the machine.

## Solution

Add a single command-line search that runs inside the repository work tree and takes one or more keywords. The command
maintains an offline index of the repository's searchable Markdown documents in one SQLite database in a cache
directory outside the repository. Before every search it refreshes the index incrementally from file modification time
and size, creating the index when it is missing.

The searchable set is every Git-tracked `.md` file plus every untracked `.md` file that `.gitignore` does not exclude;
untracked ignored files and directories are skipped. A line matches only when it contains every keyword as a literal,
case-insensitive substring; there is no regular-expression support. Each matching line is printed once as
`path:line:content`, with the path relative to the repository root and results ordered by path and then line number.

The command exits 0 when it prints at least one match, 1 when it prints none, and 2 on error. It runs on Python 3 with
only the standard library, makes no network calls, starts no resident service, and has no graphical or interactive
interface.

## User Stories

1. As a repository author, I want to search every Markdown document in the repository for a keyword, so that I can find
   where a topic is discussed without opening files one by one.
2. As a repository author, I want to search for several keywords at once and see only lines that contain all of them, so
   that a query narrows results instead of widening them.
3. As a repository author, I want matching to ignore letter case, so that I do not have to remember how a phrase was
   capitalized.
4. As a repository author, I want keywords treated as literal text, so that punctuation and regex metacharacters in a
   phrase are searched as written.
5. As a repository author, I want each result printed as `path:line:content`, so that I can open the exact place a match
   occurs.
6. As a repository author, I want paths printed relative to the repository root, so that results stay readable and stable
   across checkouts.
7. As a repository author, I want results ordered by path and line number, so that repeated searches are predictable and
   easy to scan.
8. As a person writing a script, I want a match to exit 0, no match to exit 1, and an error to exit 2, so that my script
   can branch without parsing output.
9. As a person writing a script, I want results on standard output and errors on standard error, so that I can pipe
   matches while still surfacing failures.
10. As a repository author, I want new Markdown files that are not yet committed to be searched, so that drafts are
    findable before they become part of the repository.
11. As a repository author, I want files and directories excluded by `.gitignore` to be skipped, so that generated output
    and temporary files do not pollute results.
12. As a repository author, I want non-Markdown files excluded, so that the search stays limited to the repository's
    documents.
13. As someone opening a fresh checkout, I want the index created automatically on the first search, so that there is no
    setup step before I can search.
14. As a repository author, I want edits to Markdown files reflected on the next search without a manual rebuild, so that
    results match the working tree.
15. As a repository author, I want deleted or renamed Markdown files to disappear from results, so that output never
    points at stale paths.
16. As a repository author, I want the index stored outside the repository, so that it is neither committed nor mixed
    with the documents.
17. As a repository author, I want deleting the index cache to be safe, so that I can reclaim space or recover from a
    stale cache without losing documents.
18. As someone working offline, I want the search to run without a network connection or external service, so that it
    works in restricted or disconnected environments.
19. As someone on a fresh machine, I want the tool to run on a stock Python 3 installation with only the standard
    library, so that there is no package installation step.
20. As a maintainer, I want no resident service or background daemon, so that a search starts from a cold checkout and
    leaves nothing running.
21. As a maintainer, I want the searchable set defined by Git's tracked files plus untracked non-ignored files, so that
    "searchable" matches what the repository considers current.
22. As a repository author, I want the command to work from inside a checkout of the repository, so that I can search in
    the context where I am already working.
23. As a repository author, I want Chinese and English document text to be searchable under the same literal rules, so
    that the repository's bilingual documents are covered by one command.
24. As a maintainer, I want failures reported on standard error with exit code 2, so that an error is distinguishable
    from a successful search that found no matches.
25. As a repository author, I want the index to answer repeated searches instead of rescanning every document, so that
    search stays cheap as the document set grows.

## Implementation Decisions

- **Interface**: one command, `md-search KEYWORD [KEYWORD ...]`. At least one keyword is required. The command runs
  inside a Git work tree and prints paths relative to that work-tree root.
- **Runtime**: one Python 3 program using only the standard library. No third-party dependencies, no build step, and no
  installation beyond a Python 3 interpreter.
- **Query**: keywords are separated by whitespace. A line matches only when every keyword occurs in that line, and the
  comparison is case-insensitive. Each keyword is matched as a literal substring; regular expressions and other query
  syntax are not supported.
- **Searchable set**: `.md` files that Git tracks, plus `.md` files that are untracked but not excluded by `.gitignore`.
  Untracked ignored files and directories are skipped, and files whose names do not end in `.md` are excluded. Git is
  the source of truth for both membership and ignore rules.
- **Index storage**: one SQLite database in a cache directory outside the repository. The index is derived data, is
  never committed, and must remain safe to delete.
- **Index refresh**: before every search, compare each searchable file's modification time and size with the index.
  New or changed files are parsed and replaced, files that left the searchable set are dropped, and the cache directory
  and database are created when missing.
- **Index content**: for each searchable Markdown document, the index records its repository-relative path, modification
  time, size, and its lines with line numbers, so line-level matches can be produced without rereading unchanged
  documents.
- **Output**: one line per matching line, in the form `path:line:content`. The path is relative to the repository root,
  the line number is the 1-based position in the document, and the content is the source line without its trailing
  newline. Results are ordered by path and then by line number. Matches go to standard output; errors go to standard
  error.
- **Exit codes**: 0 when at least one match is printed, 1 when no match is printed, and 2 on any error, such as running
  outside a Git work tree or a failed Git call.
- **Offline and local**: the command makes no network requests, uses no external service, and starts no resident
  process. The index and the document text it contains stay on the machine.
- **No repository-side index**: no index file is written into the work tree or committed. The repository's Markdown
  documents remain the source of truth.
- **No interface beyond the terminal**: the command has no interactive, graphical, or browser surface.

## Testing Decisions

- **Seam**: tests drive the command-line boundary. They run the command as a black box and assert what a user observes:
  standard output, standard error, exit codes, and files visible in the work tree. They do not import or call
  implementation functions, inspect the SQLite schema, or assert on internal data structures.
- **Real documents**: the fixture is a real temporary Git work tree populated with real Markdown documents. It includes
  tracked and untracked-but-not-ignored documents, an ignored directory, a non-Markdown file, and documents that change
  between invocations.
- **Behavior covered**: single-keyword and multi-keyword line-level AND (keywords on different lines do not match),
  case-insensitive matching, literal matching of regex metacharacters, relative paths and ordering, exit codes 0, 1, and
  2, index creation on first use, incremental refresh after adding, editing, and deleting documents, and the absence of
  an index file inside the work tree.
- **Index through behavior**: index and query behavior is verified through search results, never by reading the index
  directly. Deleting the index between runs is a supported test setup, and the next search must still return correct
  results.
- **Prior art**: none in this repository; this feature introduces the first command-level test harness.

## Out of Scope

- Searching PDFs, HTML, web pages, source code, or any file that is not a Markdown document.
- Regular-expression, pattern-based, fuzzy, or relevance-ranked matching.
- A graphical, browser, or interactive user interface.
- A resident indexing service, daemon, or background file watcher.
- Network access, remote indexes, or external search services.
- Committing the index, or storing it anywhere inside the repository work tree.
- Sharing one index across different repositories or machines.

## Further Notes

- The index storage decision and its trade-offs are recorded in
  [the SQLite index Agent Note](../../../.agents/notes/implemented/process/2026-11-29-offline-markdown-search-sqlite-index.md).
- The implementation file's name and location, the exact cache directory path, and the internal index schema are
  implementation details, provided they satisfy the interface, storage, and refresh decisions above.
- The current corpus is the repository's existing Markdown documents; no allowlist or curation of searchable documents
  is required.
- The index is derived data: deleting it is always safe, and the next search rebuilds it from the Markdown documents.
