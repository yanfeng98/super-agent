# Markdown Link Check

## Problem Statement

The repository's Markdown documents link to one another and to images with relative paths. When a target is renamed, moved, or deleted, the link silently rots: nothing local notices, and the failure only appears when a reader clicks it or an external, network-dependent checker runs. Contributors need a fast, offline check they can run in the terminal before they commit.

## Solution

Add `md-links`, a single-file Python 3 command at the repository root. `md-links [PATH ...]` defaults to the current directory, discovers the Git-tracked Markdown documents under each path, and checks their inline relative links and image targets. Every target is resolved against the directory of the Markdown document that contains it. Each broken target is printed as `path:line -> target`; a clean run exits 0, broken links exit 1, and operational errors exit 2. The command uses only the Python standard library, makes no network requests, and does not modify files.

## User Stories

- As a contributor, I can run `md-links` in the repository root before committing, so a stale relative Markdown or image link is reported before review.
- As a documentation author, I can scope a run to a file or directory with `PATH`, so I only see the links in the documents I changed.
- As a reviewer, I get `path:line -> target` for every broken link, so I can jump straight to the offending line.
- As a script or CI author, I can branch on the exit code: 0 for clean, 1 for broken links, 2 for a failed run.
- As an offline user, I can trust the command not to contact external sites or fail because an external URL is unreachable.

## Implementation Decisions

### Command

- The command is one executable Python 3 file, `md-links`, at the repository root, with a `#!/usr/bin/env python3` shebang. It uses only the standard library and needs no installation, build step, or third-party dependency.
- Synopsis: `md-links [PATH ...]`. Zero paths means the current directory. Paths may be files or directories and may be given in any order.
- The command is terminal-only: it reads arguments, prints to stdout and stderr, and returns an exit code. It has no interactive, web, or graphical interface.

### Discovery

- The command operates inside a Git worktree. It locates the worktree root with `git rev-parse --show-toplevel`; not being in a worktree is an error.
- For each path, it lists the files tracked by Git under that path (`git ls-files`) and keeps only Markdown documents (names ending in `.md`). A path that is itself a tracked Markdown document is checked; a path that is a directory contributes every tracked Markdown document below it. Untracked Markdown documents, and tracked files that are not Markdown, are not checked.
- Overlapping paths are deduplicated, so a document is never checked twice in one run.
- A path that does not exist, or that lies outside the worktree, is an error.

### Scanning

- The scanner reads tracked Markdown documents as UTF-8 and checks inline Markdown links `[label](target)` and images `![alt](target)`. An optional angle-bracket wrapper and an optional link title are not part of the target.
- Text inside fenced code blocks, inline code spans, and HTML comments is not scanned as Markdown links.
- Only targets that are relative filesystem paths are checked. A target is ignored when it is empty, starts with `#` (a pure anchor), has a URI scheme (`http://`, `https://`, `mailto:`, and any other `scheme:` form), is protocol-relative (`//...`), is an absolute filesystem path, or starts with `~`.
- For a checked target, the `#fragment` and `?query` parts are removed before resolving the path; neither part is validated.
- Only targets that end in `.md` or in a common image extension (`.png`, `.jpg`, `.jpeg`, `.gif`, `.svg`, `.webp`) are checked. Other targets, directory targets, and extensionless targets are ignored.
- The resolved path is the target's path joined to the directory of the Markdown document; normalization (`..`, `.`) is applied. Existence is checked on the filesystem; no network access occurs.

### Reporting

- Each broken target produces one line on stdout: `<path>:<line> -> <target>`, where `<path>` is the Markdown document's path relative to the current directory, `<line>` is the 1-based line of the link, and `<target>` is the destination exactly as written (including any fragment or query).
- Lines are ordered by document path, then by source position, so output is deterministic. Duplicate occurrences each get a line.
- A clean run prints nothing on stdout and exits 0. A run with one or more broken targets exits 1.
- Errors are printed to stderr, not stdout. An error exits 2 even when broken links were also found; in that case the exit code 2 takes precedence.

### Errors

- Errors include: not being inside a Git worktree, a failed Git invocation, a path that does not exist or is outside the worktree, and a Markdown document that cannot be read or decoded as UTF-8. Each error names the offending path or operation on stderr.
- The command never edits, creates, or deletes files.

## Testing Decisions

- Tests are black-box: they create real temporary directories, initialize a real Git repository, write real Markdown and image files, run the command as a subprocess through its command-line boundary, and assert only stdout, stderr, the exit code, and the files visible before and after the run. They never import the command's internals.
- The test suite uses `unittest` and the Python standard library only, and runs with `python3 -m unittest discover -s tests`.
- The suite covers at least:
  - a clean tracked Markdown document with an existing relative Markdown target: empty stdout, exit 0;
  - one broken relative Markdown target: the exact `path:line -> target` line on stdout, exit 1;
  - external schemes, `mailto:`, and pure `#` targets: no output, exit 0;
  - fragment/query stripping on existing and missing targets;
  - untracked Markdown documents ignored;
  - non-Markdown, non-image targets ignored;
  - missing and existing image targets;
  - a file path, a directory path, multiple paths, and the default current directory;
  - a non-existent path, a directory outside the worktree, a non-Git directory, and an unreadable or non-UTF-8 Markdown document: stderr and exit 2;
  - Markdown links inside fenced code blocks and inline code ignored;
  - deterministic ordering and no files changed by the run.
- Each test builds its own repository in a temporary directory and cleans up afterwards.

## Out of Scope

- Checking external URLs over the network, or validating that an external URL is reachable.
- Validating `#fragment` anchors against headings; fragments are stripped and ignored.
- Reference-style links (`[text][ref]`, `[ref]: target`), autolinks, and HTML `<a>`/`<img>` links.
- Changing, fixing, or generating links.
- Links in untracked Markdown documents, non-Markdown files, or HTML files.
- Links to non-Markdown, non-image targets, directories, or extensionless files.
- Absolute paths, home-relative `~` paths, root-relative `/...` URLs, and protocol-relative URLs.
- CI, pre-commit, or editor integration; packaging or installation; interactive, web, or GUI interfaces.
- Baselines, allowlists, or suppressions for pre-existing broken links; repairing the repository's existing broken links.

## Further Notes

- The repository's current tracked documents already contain broken relative Markdown and image links. The first full run over the repository will report them and exit 1; repairing those links is separate work, not part of this feature.
- The command lives at the repository root rather than under `scripts/`, following the interview's explicit single-file-at-root decision. The repository's `AGENTS.md` convention for new commands is therefore intentionally overridden for this feature.
- By explicit interview decision, this feature has no ADR and this spec has no Chinese `.zh.md` counterpart or `.i18n.yaml` record.
- The feature is offline and deterministic: no network, no auto-fix, and no output when clean.
