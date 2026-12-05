# Agent Note: Bundle the img2threejs base pipeline as a pinned skill snapshot, not its domain-plugin layer

Status: implemented

English | [中文](2026-12-04-bundle-the-img2threejs-base-pipeline-as-a-pinned-skill-snapshot-not-its-domain-p.zh.md)

The domain-plugin boundary below is narrowed for the character domain by [Bundle the character plugin with the img2threejs skill](2026-12-05-bundle-the-character-plugin-with-the-img2threejs-skill.md); the CS2, image-to-GLB and environment domains stay external.

## Problem

The img2threejs reconstruction skill is an external checkout: users clone it, an `npx` launcher links it into agent host skill directories, and this project has no record of which text a session followed. Shipping it as a built-in skill removes that dependency, but the upstream project is two layers with different owners. The base pipeline — the router text, the `forge/` standard-library scripts, the in-repo `generic` and `character` profiles, the `grimoire/` and `docs/` reference libraries — is self-contained and runs with nothing installed. The domain-plugin layer is a separate repository per domain (animated character rigging, CS2 weapon skins, image-to-GLB) and is installed on demand by an `img2` harness outside both repositories. A bundled skill must decide where it stops.

The choice is hard to reverse in one direction only: absorbing a plugin later means owning that domain's contracts, reference material and review gates, including a private one whose access this project cannot assume. A future reader will also reasonably ask why a bundled reconstruction skill stops at `character`.

## Decision

Bundle the base pipeline only, as a pinned snapshot of an upstream commit. The packaged skill carries the router text, `forge/`, `grimoire/`, `docs/` and the two in-repo profiles. The domain-plugin layer stays external: animated-character rigging, the CS2 domain and image-to-GLB remain installable only through the upstream `img2` harness, and a run that names one of those profiles without it installed fails loudly rather than degrading to `generic`.

The snapshot is re-synced by hand against a recorded upstream commit; no build step tracks the upstream repository. The upstream installer launcher, its CI and release tooling and its sponsor artwork are not packaged, because this project's skill loading makes them unnecessary and their presence would contradict this project's install story.

Domain knowledge remains where the upstream project puts it: this pipeline names no domain, and a rule that is domain-specific belongs to that domain's plugin. Packaging must not move any such rule into the base.

## Alternatives considered

- **Bundle every public plugin as additional packaged skills.** This would make character rigging and weapon skins work with no setup, but it would put a third-party domain's contracts, fixtures and review gates under this repository's gates, and it would double the cases that must be re-synced by hand. It would also silently answer a question the upstream project deliberately leaves to installation.
- **Bundle nothing and keep pointing at the upstream checkout.** The smallest change, but it leaves the original problem intact: a session still needs a clone and a link before it can reconstruct anything.
- **Rewrite the pipeline inside this repository as native TypeScript.** This would give the gates full control over types and coverage, but it would discard a mature quality-gated pipeline and make every upstream fix a port instead of a copy, which the request did not ask for.
- **Absorb the plugins into the base pipeline.** The upstream project has already measured this: domain logic that lives in the base couples every domain to every release of the base. It also cannot be done for the private environment plugin without access this project cannot assume.

## Consequences

A fresh checkout gets a working image-to-Three.js reconstruction with no clone, link or install step, and the repository owns a small, recorded delta instead of a fork. In exchange the bundled skill is less exact than an installed harness for characters that must animate and for weapon skins: those runs stop and name what to install rather than producing a silently weaker model. Upstream fixes arrive by copying a newer commit and replaying the recorded adaptations, so the snapshot can lag by design. Absorbing a plugin later becomes a deliberate migration — new package identity, new contracts to own, new gates to satisfy — not a mount-row change.
