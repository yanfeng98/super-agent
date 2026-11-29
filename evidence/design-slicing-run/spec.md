# Markdown Link Check

## Problem Statement

This repository keeps its documentation in Markdown documents that link to one another and to images with relative paths. Nothing local verifies that those targets still exist, so renaming, moving, or deleting a file can silently leave broken links until a reader follows one.

Authors need a terminal command that checks these relative targets offline, before commit or review, with only the Python 3 standard library. It must be fast, deterministic, usable from scripts, and must not access the network or require installation.

## Solution

Add the `md-links` command as `scripts/md-links.py`, run with `python3 scripts/md-links.py [PATH ...]`.

The command finds the Git-tracked Markdown documents under each PATH (default: the current directory), parses inline links, images, and reference definitions, and resolves every relative target against the directory of the document that contains it. It prints one line per broken target in the form `path:line -> target`, sorted by repository-root-relative path and then by line number, so broken links are visible before they reach a reader.

Only Markdown documents and image targets are checked. External URLs, `mailto:` links, pure anchors, absolute targets, HTML `<a>` elements, and bare URLs are ignored; fragment and query suffixes are stripped from a target before the file existence check. The command reports only; it never edits files and never accesses the network. Exit status is 0 when no broken link is found, 1 when at least one broken link is found, and 2 for an operational error such as a nonexistent PATH or a PATH outside the repository.

## User Stories

- As a documentation author, I can run the command from the repository root and see every broken relative target in the tracked Markdown documents, sorted by path and line, so I can fix them before committing.
- As an author working in one area, I can pass a file or a directory and check only the Git-tracked Markdown documents under it.
- As a script or reviewer, I can rely on exit status 0, 1, or 2 to distinguish a clean run, broken links, and operational failure, and parse the `path:line -> target` lines from stdout.
- As a contributor, I can run black-box tests against real temporary Git repositories with the standard library only, with no network, installation, or build step.
- As a maintainer, I can trust that remote URLs, anchors, and non-Markdown/non-image targets are out of scope, so the command stays offline and focused.

## Implementation Decisions

- **Command location and runtime**: one file, `scripts/md-links.py`, using only the Python 3 standard library. It is invoked as `python3 scripts/md-links.py [PATH ...]`; there is no package, build, or install step.
- **Repository and tracked set**: the command locates the Git repository that contains the invocation and reads the tracked paths from the Git index. A tracked file that is missing from the working tree is an operational error. Untracked Markdown documents are never checked.
- **PATH arguments**: zero or more paths, defaulting to the current directory. A file contributes itself when it is a tracked `.md` file; a directory contributes every tracked `.md` file below it; a non-`.md` file contributes nothing. Duplicate contributions are de-duplicated. A nonexistent PATH or a PATH outside the repository is an operational error; a valid PATH that contributes no tracked `.md` file is a clean run.
- **Link parsing**: parse inline links, images, and reference definitions; ignore HTML `<a>` elements, bare URLs, inline code, and fenced code blocks. Only relative targets are candidates. Ignore `http://`, `https://`, `mailto:`, protocol-relative targets, and pure `#...` targets; ignore targets that are absolute paths.
- **Target classification**: after stripping the target at the first `#` or `?`, check it only when the remaining path names a Markdown document or an image. Other extensions and extensionless targets are skipped. Image extensions are `.png`, `.jpg`, `.jpeg`, `.gif`, `.svg`, `.webp`, `.avif`, `.bmp`, and `.ico`, compared case-insensitively.
- **Resolution and reporting**: resolve the target path against the directory of the containing document. A target is broken when no file or directory exists at the resolved path. Print each broken occurrence as `repo-relative-path:line -> target`, with the target text as written, including any `#fragment` or `?query`; sort by path, then line, then occurrence order on the same line. Write operational errors to stderr.
- **Exit status**: 0 when the run finds no broken target; 1 when it finds at least one; 2 for any operational error, including an unreadable file or a Git failure. The command never modifies files and is report-only.
- **Tests**: black-box tests live in `tests/test_md_links.py` and run with `python3 -m unittest discover -s tests`. They invoke the script as a subprocess against real temporary Git repositories and assert only stdout, stderr, exit status, and visible files.

## Testing Decisions

The command is tested as a black box through its command-line boundary. Each test creates a real temporary directory with a real Git repository, writes real Markdown documents and image files, stages the files that should be tracked, runs the script as a subprocess, and asserts only stdout, stderr, the exit status, and that the visible files were not modified. Tests never import the script's internals and never mock the filesystem.

The suite covers:

- valid inline links, images, and reference definitions that exit 0 and print nothing;
- missing Markdown and image targets that print `path:line -> target` lines and exit 1;
- ignored `http://`, `https://`, `mailto:`, pure-anchor, absolute, HTML `<a>`, bare-URL, and protocol-relative targets;
- fragment and query suffixes stripped before the existence check;
- non-Markdown, non-image, and extensionless targets skipped;
- untracked Markdown documents and links inside code spans or fenced code blocks ignored;
- PATH as a file, as a directory, and as the default current directory, including de-duplication and repository-relative output paths;
- a nonexistent PATH, a PATH outside the repository, and an unreadable tracked file exiting 2 with an error on stderr;
- a valid PATH with no tracked Markdown documents exiting 0;
- output sorted by repository-relative path, then line, then occurrence order.

The tests use only the Python 3 standard library and `git`, require no network, and isolate their repositories in temporary directories so runs are deterministic. The full suite runs from the repository root with `python3 -m unittest discover -s tests`.

## Out of Scope

- Checking or following external URLs, including any network access.
- Validating anchors or fragments against headings; fragments are stripped, not resolved.
- Checking targets that are neither Markdown documents nor images.
- Checking untracked Markdown documents.
- Absolute links, bare URLs, and HTML `<a>` elements.
- Automatically fixing or rewriting links.
- An interactive interface, web page, or graphical interface.
- Packaging, installation, build steps, and third-party dependencies.
- CI wiring for this command.

## Further Notes

- The command follows the repository rules in `AGENTS.md`: it lives in `scripts/`, uses only the Python 3 standard library, and its tests drive it through the command-line boundary.
- Because only Git-tracked Markdown documents are checked, a new document must be staged before its links are checked.
- The check verifies that a target path exists, not that it is the intended document; a link to an existing but wrong file is not reported.
- No architecture decision record is added: the owner judged the scope reversible and without a decision that carries a meaningful trade-off.
