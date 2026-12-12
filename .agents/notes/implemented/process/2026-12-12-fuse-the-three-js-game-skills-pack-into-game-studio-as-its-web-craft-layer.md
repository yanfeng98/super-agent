# Agent Note: Fuse the Three.js game skills pack into Game Studio as its Web craft layer

Status: implemented

English | [中文](2026-12-12-fuse-the-three-js-game-skills-pack-into-game-studio-as-its-web-craft-layer.zh.md)

## Problem

The `majidmanzarpour/threejs-game-skills` pack reaches an agent only through a per-runner install or a checkout. Nothing pins the text a run followed, the user maintains the copy by hand, and an offline machine cannot rely on it. The repository already owns the game-making entry — Game Studio, an optional nineteen-workflow bundle with a project and stage model, gates and roles — but its Web engine carries only a thin three.js starter and no craft guidance. Fusing the pack raises three collisions: the pack's director duplicates Game Studio's routing, its skills address siblings through `../<skill>` and runner install roots, and it targets three.js ^0.184 while the repository pins 0.186.1. The person rejected two parallel game routes and asked for a fusion where the pair does more than either alone; `dsh-threejs` is scene reuse, technique study and reconstruction, not game production.

## Decision

The pack joins `@deepseek-ai/dsh-skill-game-studio` as a pinned, read-only snapshot under a second bundled provider with its own upstream attribution, while the existing provider keeps the studio's upstream. The ten entries keep their published names, and each states that it is the Web craft route inside Game Studio. Game Studio owns the project layer: stage, brief and design documents, production, review, QA plan and stage gate, release, roles, artifact and checkpoint tools, engine settings and the Web starter. The pack owns the Web craft layer: the director as the craft route that is loaded for Web work, the nine specialists, the scaffold, the VFX kit, the canvas inspector and the evidence validator. The director is demoted from total entry to craft route and maps its phases onto studio workflows. The bundle stays optional and off by default.

## Alternatives considered

- **A separate package that Game Studio routes to.** It keeps a package boundary cheaply, but the capability then has two switches and a cross-package routing promise: turning the second row off leaves the studio recommending entries that no longer exist, and the person asked for one fused capability rather than a routed pair.
- **Fuse the pack into `dsh-threejs`.** That capability owns scene reuse, technique study and reconstruction and has no project stages, gates or roles; making it the game-production entry would give the repository two game routes and leave Game Studio's Web engine unaware of its own craft layer.
- **Keep the pack as an external install.** The cheapest change, but nothing pins the followed text, no attribution travels with the run, an offline machine cannot use it, and it repeats the situation this repository already rejected for a scene repository and the image-to-3D pipeline.
- **Merge the ten skills into one router entry.** One catalog entry instead of ten, but it loses each skill's published name and description routing, forces one large always-loaded body where loading is a deliberate context decision, and breaks the pack's own sibling references.

## Consequences

One switch, one catalog, one attribution-correct family, one pinned three.js baseline and one evidence location; a scene, a build and a QA verdict are all addressed from the same enabled bundle, and the studio and the craft layer cannot disagree about the project stage. The cost is that the game studio package now hosts two upstream trees and two providers and carries a vendored pack to re-sync by hand; six recorded adaptations must be replayed on every upstream update; the craft layer is invisible whenever the optional bundle is off; and game work and scene work run different three.js pins, so a person moving between them meets two versions.
