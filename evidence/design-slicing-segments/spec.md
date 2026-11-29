# Markdown link check

## Problem Statement

Repository documentation refers to other Markdown documents and to images with relative links. Renaming or moving a file silently breaks those links, and nothing local detects the breakage. Contributors need a terminal command that checks the repository's tracked Markdown documents and fails when a relative link no longer resolves.

## Solution

Add `md-links`, a single-file Python 3 command at the repository root. `md-links [PATH ...]` defaults to the current directory and checks the relative link targets in Git-tracked Markdown documents under that scope.

The command parses inline links, images, and reference definitions; links inside fenced and indented code blocks, inline code spans, and HTML comments are ignored. Only relative targets that name a Markdown document or an image are checked. A query string or fragment is stripped, the remaining path is resolved from the directory of the Markdown document that contains the link, and a missing target is reported to stdout as `path:line -> target`.

Exit status is 0 when the scope is clean, 1 when broken links are found, and 2 on an operational error. External URLs, `mailto:` links, root-absolute paths, and fragment-only links are not checked. The command uses only the Python 3 standard library and needs no installation, build step, or network access.

## User Stories

- As a documentation maintainer, I run `./md-links` at the repository root and see every broken relative Markdown or image link in the tracked documents.
- As a contributor changing one area, I run `./md-links docs/specs` or name a single Markdown file to check only that scope.
- As a script or CI step, I use exit status 0, 1, or 2 and line-oriented stdout to tell a clean run, broken links, and a failed run apart.
- As a contributor with untracked drafts, I get no noise from Markdown documents that Git does not track.

## Implementation Decisions

### Entry point and process

- The command is a single file named `md-links` at the repository root. It is a Python 3 script with a `#!/usr/bin/env python3` shebang and executable permissions.
- It uses only the Python 3 standard library. There is no third-party dependency, build step, installation step, or network access.
- Usage is `md-links [PATH ...]`; run as `./md-links` from the repository root. There are no options. With no PATH, the scope is the current directory. Each PATH is a file or a directory. A PATH that does not exist is an error.
- The command is read-only: it never modifies the work tree.

### Git scope

- The current directory must be inside a Git work tree. Outside a work tree the command reports an error and exits 2.
- Only Markdown documents tracked in the Git index are checked. Untracked `.md` files are ignored by the default scan. An explicit PATH naming a file that is not a tracked `.md` file is an error and exits 2. An explicit directory PATH checks the tracked `.md` files below it.
- The tracked set is read from `git ls-files` with NUL-separated output so filenames with spaces or Unicode are handled verbatim. Checking the same document through more than one PATH reports it once.
- If no tracked Markdown document falls in the scope, the run is clean and exits 0.

### Markdown parsing

- The command recognizes inline links `[text](target)`, images `![alt](target)`, and reference definitions `[label]: target` with an optional title. A reference definition is checked whether or not a reference link uses it.
- Links inside fenced code blocks (backtick or tilde fences), indented code blocks, inline code spans, and HTML comments are not links and are not checked. Raw HTML elements and autolinks are not parsed.
- A destination may be enclosed in `<...>`; a link title is not part of the destination.
- The parser is a Markdown subset rather than a complete CommonMark implementation, matching the syntax used in this repository.

### Target selection and resolution

- A destination is skipped when it is empty, starts with `#` (fragment only) or `?` (query only), starts with `/` (root-absolute) or `//` (protocol-relative), or starts with a URI scheme such as `http:`, `https:`, or `mailto:`. Other URI schemes are skipped the same way.
- For a remaining destination, the fragment (`#` and everything after it) and then the query (`?` and everything after it) are removed, and the surviving path is percent-decoded.
- Only targets whose decoded path ends in `.md` or a recognized image extension are checked. The recognized image extensions are `.png`, `.jpg`, `.jpeg`, `.gif`, `.svg`, and `.webp`. Targets with any other extension, directory targets, and targets without an eligible suffix are ignored.
- The path is resolved from the directory of the Markdown document that contains the link, and `..` is allowed. The target resolves only when it names an existing regular file with an eligible suffix. A missing file, a directory with an eligible-looking name, or a broken symlink is a broken link.
- The command does not follow link targets beyond checking filesystem existence.

### Reporting and exit status

- Each broken link is printed as one stdout line: `<markdown-path>:<line> -> <target>`.
- `<markdown-path>` is the path of the Markdown document relative to the current working directory, using `/` separators. `<line>` is the 1-based line of the link; for a reference definition it is the definition's line. `<target>` is the destination as written, with angle brackets removed and any fragment or query retained.
- Every occurrence is reported, including repeated identical targets in one document. Lines are ordered by `<markdown-path>`, then by line number, then by source order within a line.
- stdout contains only broken-link lines. A clean run prints nothing.
- Operational errors include: not being inside a Git work tree, a missing PATH, an explicit file that is not a tracked Markdown document, a Git command failure, and a file that cannot be read as UTF-8. Each prints a diagnostic to stderr and exits 2. A run that ends in an operational error prints no broken-link output.
- Exit 0 means no broken links. Exit 1 means at least one broken link and no operational error. Exit 2 means an operational error, regardless of any broken links.

## Testing Decisions

- Tests live in `tests/test_md_links.py` and use the standard-library `unittest` runner. The suite runs with `python3 -m unittest discover -s tests`.
- Every test drives the command through its command-line boundary. Each test builds a real temporary directory with real Markdown and image files, initializes a real Git repository there, stages the files that must count as tracked, runs the command in a subprocess with the temporary directory as its working directory, and asserts stdout, stderr, the exit status, and that the visible file tree is unchanged.
- Tests do not import the command or call its internals, and they use no mocks or network. They require only Python 3 and Git.
- Coverage includes: a clean run; an inline Markdown link; an image; a reference definition; links in fenced code, indented code, and inline code ignored; external, `mailto:`, root-absolute, and fragment-only targets ignored; fragment and query stripping; percent-encoded paths; an ineligible target ignored; an untracked document ignored; an explicit untracked file rejected with exit 2; directory scoping; a non-Git working directory rejected with exit 2; a missing PATH rejected with exit 2; and deterministic multi-file output.

## Out of Scope

- Heading-anchor validation, including `#fragment` existence, duplicate-heading slugs, Unicode normalization, and explicit HTML anchors.
- External URL reachability, `mailto:` handling, and any network access.
- Root-absolute (`/...`) targets.
- Raw HTML links and autolinks.
- Local targets other than Markdown documents and images, such as PDFs, directories, and extensionless files.
- Untracked Markdown documents.
- Reference-link usage resolution: checking that a used `[label]` has a matching definition. Only definition targets are checked.
- Auto-fixing links, watch mode, JSON or other output formats, editor or CI integration, and any interactive, web, or graphical interface.

## Further Notes

- Tying the scope to Git tracking keeps the check aligned with the documents the repository actually carries; untracked drafts and ignored build output never fail a run.
- Because the implementation must stay standard-library-only, the parser is not a complete CommonMark implementation. Unusual Markdown constructs may be ignored rather than reported.
- Operational failures use a separate exit status so callers can distinguish "the check could not run" from "the check found broken links".
