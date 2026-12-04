# Agent Note: Ship the reconstruction reference material as the skill's own directory, outside the documentation gates

Status: implemented

English | [中文](2026-12-04-ship-the-reconstruction-reference-material-as-the-skill-s-own-directory-outside-.zh.md)

## Problem

Packaging the reconstruction skill means deciding what the copied tree is: documentation this repository maintains, or runtime material an agent's scripts read. The distinction is not cosmetic. The `forge/` scripts resolve `grimoire/` and `docs/` paths relative to the skill root, one gate deliberately blocks progress until a named contract file has been read, and a material registry and a vocabulary collection are opened as data during a run. If the material is placed as repository documentation, the relative paths break, the bilingual pairing and prose gates apply to upstream wording that must survive verbatim, and the same files acquire two owners. If it is placed as an opaque blob, the package README no longer says where the snapshot came from.

## Decision

Ship the reconstruction assets as the packaged skill's own directory: the router `SKILL.md` at its root, with `forge/`, `grimoire/` and `docs/` beside it, in the layout the scripts already expect. The directory name equals the skill's declared name, because the provider's frontmatter contract treats the directory as the identity; the packaged body keeps its upstream internal wording and its own relative paths.

The asset tree is excluded from this repository's documentation and prose gates by the same exclusion list that already covers the other upstream-derived skill assets, and it is listed in the workspace constraint that names packages publishing an `assets/` directory. Anything that must be authored for this repository — the package README, its locale metadata, the recorded upstream commit and the local adaptation delta — lives outside the skill directory, where those gates do apply.

The scripts are invoked by absolute path under the base directory the loaded text reports, never by relative path from a workspace, and every state file and artifact goes to the workspace. Nothing in the packaged tree is written at run time.

## Alternatives considered

- **Copy `grimoire/` and `docs/` into the repository's documentation tree and reference them as documentation.** This follows this repository's usual documentation layout, but the scripts resolve those paths relative to the skill root, so a copy outside it would need path rewriting in every citing script, and the same material would exist both as documentation to be maintained bilingually and as a runtime input.
- **Ship only the router text and let a run fetch the reference material on demand.** This keeps the package small, but a gate that needs its contract would fail at exactly the moment the run is furthest along, and every step would need network access this project does not assume.
- **Vendor the reference material under the repository's `vendor/` tree with its own manifest and modification log.** That log exists for source copies this repository patches and updates by sync; this tree is neither patched nor compiled, and its content is read by the skill's own scripts, not by anything this repository builds.
- **Ship the scripts and omit the reference libraries.** The scripts would still run, but every rule that names a `grimoire/` or `docs/` file would point at a path that does not exist, and the quality gates that require reading the contract before proceeding would be unfollowable.

## Consequences

The skill directory is one self-contained unit that can be pointed at: the loaded text names its base directory, and every path inside it resolves. The repository's documentation gates (translation pairing, concrete-term and repository-reference checks, documentation budgets) must exclude this upstream tree, exactly as they already exclude the other upstream-derived skill assets, so upstream wording and its own commit references survive verbatim. Normalized copies of one fact now exist in two places — the skill body and this repository's documentation — and only the skill body is authoritative for a run, so a documentation page that restates a pipeline rule can drift from it. Adding a domain plugin later would be a separate decision with its own consequences, not a change to this layout.
