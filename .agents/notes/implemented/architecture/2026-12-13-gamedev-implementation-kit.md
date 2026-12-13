# Agent Note: The Game Studio implementation kit

Status: implemented

English | [中文](2026-12-13-gamedev-implementation-kit.zh.md)

## Problem

Game Studio covered design, production, QA and release, but engine-level implementation detail — scene and node setup, input, physics, save systems, UI, shaders, multiplayer and export — was left to the model or the project. The upstream library that carries that detail publishes 76 skills; wiring them in as a second bundle would add about 28.7k catalog characters and a second router while leaving the content outside engine detection, the packaged checks and the stage evidence.

## Decision

- Vendor the Apache-2.0 library as a third family inside `skill-game-studio` (`assets/implementation-kit/`), with its own provider and attribution, publishing one catalog entry `game-studio-implementation` over 76 topics and 14 family indexes.
- Keep stage, brief, QA evidence, phase gate and release approval with the studio workflows; the kit answers implementation detail and which check proves it.
- Make the engine fingerprint table native in `engine-detection.ts`, shared by the workspace advisory and `view: engine`; detection stays advisory and never overwrites `project.yaml`.
- Expand the configured engine families to ten: tier B engines are recorded by name in `project.yaml` and take their commands from the project and the kit, with no invented defaults or coherence check.
- Port five read-only Python checkers into the engine, design and release skills, and fix the reviewed findings K1-K7 and C1-C4 as kit overrides or checker patches. C5 stays a disclosed drift in `KNOWN-ISSUES.md`.
- Rebuild from the pinned commit with `scripts/sync-implementation-kit.mjs`, which applies `upstream/overrides/` and proves the committed tree with `--check`.

## Alternatives considered

**A second optional bundle.** It would keep the studio untouched, but it adds 77 catalog entries (about 28.7k characters for game sessions), a second routing authority, and no link between the recipes and the studio's checks.

**Publishing the 76 topics as 76 skills inside the studio provider.** The catalog cost is the same as the bundle, and the Apache-2.0 content would inherit the studio's MIT upstream attribution.

**A tool view instead of a skill.** It avoids a catalog entry but adds another tool protocol and leaves the content undiscoverable from the catalog.

## Consequences

- The catalog grows by one description (about 250 characters); the kit's 1.81 MB of guides, references, scripts and assets ship with the package and are read only on demand.
- The studio now detects 12 engine identities (10 profile families) and reports the evidence, tier and version source; tier B commands come from the kit and the project, not from invented profiles.
- Three.js work keeps routing to the existing craft pack; the kit excludes the three upstream three.js skills and never introduces a third pin.
- Every future sync re-applies the overrides; a topic that is corrected upstream must drop its override in the same change.
