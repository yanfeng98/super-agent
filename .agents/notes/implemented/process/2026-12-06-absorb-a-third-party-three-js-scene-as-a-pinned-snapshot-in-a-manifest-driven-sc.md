# Agent Note: Absorb a third-party three.js scene as a pinned snapshot in a manifest-driven scene library

Status: implemented

English | [中文](2026-12-06-absorb-a-third-party-three-js-scene-as-a-pinned-snapshot-in-a-manifest-driven-sc.zh.md)

## Problem

The person wants a procedural three.js world-scene repository to live in this project so it can be reused for later scenes, shown to them as material, and studied for its drawing method — as a built-in component, without cloning the upstream repository — and they require that future scene repositories join the same way. Three shapes were open: an external checkout referenced by skill text, a curated subset packaged once, or a whole snapshot addressed through a packaged manifest that scales to further scenes. A checkout leaves the repository unable to say which upstream text a run followed and unavailable to any session without it; a curated subset breaks the copy's internal consistency, because the scene's own capture-and-compare tooling and working notes are how it is judged.

## Decision

Ship a third-party three.js scene repository as one pinned, read-only, whole-tree snapshot inside a bundled skill, addressed through a packaged scene manifest and surfaced as one catalog entry per scene. The snapshot carries the upstream source tree, its verification tooling, its working notes and status record, its brief, its reference frames and its gate screenshots; installer, CI, release-metadata and sponsor trees are excluded by a recorded rule. Every scene declares its repository, pinned commit, license, entry command, showcase command, toolchain requirements and reference material in the manifest, and a manifest that disagrees with the shipped directories fails at load. Adding a scene is one snapshot directory plus one manifest row; no router text and no new package. Admission requires all four of: the scene reproduces its output from recorded inputs, it ships reference frames its own verification compares against, it carries a license whose notice travels with the copy, and its commit is pinned.

## Alternatives considered

**A git submodule or a package dependency.** Both make the scene reachable without copying it, but neither ships it: a submodule requires a clone of the parent and leaves the content unfetchable in an installed package, and a dependency would mean publishing the scene as a package this repository does not own. Both also change what a session can do offline.

**Skill text plus a link, keeping the checkout external.** This is the state the img2threejs work already rejected: it leaves the repository with no record of which upstream text a run followed and makes the capability unavailable to a session that has no checkout.

**Curating a subset of the upstream tree.** A subset is cheaper to ship but breaks the copy's internal consistency — the scene's own verification tooling and working notes are part of how it is judged — and it forces a per-scene judgement about what matters.

**One package per scene repository.** This isolates each scene's maintenance but multiplies mount rows, build entries and release surface, and makes every new scene a packaging decision rather than a data change.

## Consequences

The repository takes on a growing tree of third-party code it does not test: the scene's own verification battery remains its authority, and this repository's gates cover the copy's integrity (manifest agreement, path contracts, licensing record) rather than its rendering. Upstream changes arrive only by manual re-sync, so a scene can drift from its upstream; the recorded commit is what makes that drift visible. In exchange the capability works with no clone and no install step, a session can read the exact text it follows, and the same mechanism makes every future scene a data addition rather than a design decision. The cost of tightening the bar later is low; the cost of loosening it after several scenes are admitted is a reshaping of every snapshot.
