# Agent Note: Host both three.js routes in one package with one provider registration per catalog entry

Status: implemented

English | [中文](2026-12-06-host-both-three-js-routes-in-one-package-with-one-provider-registration-per-cata.zh.md)

## Problem

The person corrected the first framing: the procedural world scene and the image-to-3D reconstruction are not parallel skills but two components of one three.js capability. The repository currently ships reconstruction as its own packaged provider with its own assets, mount row and attribution, and a new scene capability has to join it without either losing its identity or turning the pair into two unrelated tools. The open shapes were a sibling package that groups them only in prose, one merged skill entry that routes internally, and one package with one catalog entry per route.

## Decision

The threejs capability is one workspace package, `@deepseek-ai/dsh-skill-threejs`, publishing several catalog entries: a router entry that states when to reuse a scene, how to display one and how to study one; one entry per scene; and the image-to-3D reconstruction entry, whose packaged directory, skill name, pipeline, plugin home, reference libraries, GLB route and standard-library suite move into the package unchanged. The package registers one provider per entry rather than extending the shared bundled-provider helper, because that source carries exactly one upstream attribution and every entry here needs its own — this project for the router, the scene repository for a scene, the reconstruction project for reconstruction. Each registration keeps the shared discovery, load and failure semantics: a missing or malformed file is reported once, omitted from a complete catalog, and removes its entry on load, and a composition without a skill registry leaves the registration idle rather than reporting a pending dependency. One mount row replaces the reconstruction package's row in the Web bundle.

## Alternatives considered

**A sibling package, leaving the reconstruction provider where it is.** Cheapest to land, but it makes one three.js capability two unrelated packages whose shared three.js version, API notes and admission rules have no single home, and the person explicitly rejected treating them as separate things.

**One skill entry that routes internally to both routes.** One catalog entry instead of several, but it costs both upstream attributions: the shared provider source carries exactly one upstream per provider, and a merged body must either drop the scene's attribution or the reconstruction project's, and it would re-introduce one large always-loaded body where loading is a deliberate context decision.

**Moving the reconstruction pipeline into a subdirectory of the scene entry's body.** This nests one capability inside another's resource tree and makes the reconstruction base directory a scene-relative path, which changes the contract its own 1500-test suite and its recorded adaptations depend on.

**Depending on the existing reconstruction package as a workspace dependency.** It keeps a package boundary without merging, but the bundled assets would then cross a package boundary at run time, and the Web bundle would need two mount rows for one capability.

## Consequences

One mount row, one shared toolchain pin, one place that states what a three.js component is, and each route keeps its own name, description, upstream attribution and failure reporting — so a broken scene entry cannot take the reconstruction route down and vice versa. The cost is a package that hosts two independent resource trees and several registrations, and a history-visible move of a shipped package: its mount row, workspace-constraint entry, spec, READMEs and recorded adaptations are all updated in the same change. Anyone reading only the old package name finds a renamed home, so the old name's removal must be explicit rather than silent, and the reconstruction suite's recorded collected floor is the acceptance that the move preserved behaviour.
