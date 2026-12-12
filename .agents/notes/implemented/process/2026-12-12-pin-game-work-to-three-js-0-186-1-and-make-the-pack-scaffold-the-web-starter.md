# Agent Note: Pin game work to three.js 0.186.1 and make the pack scaffold the Web starter

Status: implemented

English | [中文](2026-12-12-pin-game-work-to-three-js-0-186-1-and-make-the-pack-scaffold-the-web-starter.zh.md)

## Problem

The pack declares `three` ^0.184 and repeats that version in its scaffold, VFX kit and references, while Game Studio pins `three` 0.186.1 and `@types/three` 0.186.0 with an engine note verified against the r177–r186 changes. Fusing the pack adds a second three.js starter unless the pack's scaffold replaces the thin one, and the starter contract already requires committed `package.json`, `npm-shrinkwrap.json` and `src/main.ts` plus build and test commands that a fresh install must pass. The choice is which version a fused Web game runs and which starter a new game begins from.

## Decision

Game work pins three.js `0.186.1` and `@types/three` `0.186.0` exactly, matching the studio's Web engine note and starter. The pack scaffold becomes the Web starter's `three` variant and replaces the thin three template rather than sitting beside it: it carries exact pins and a committed dependency lock, gains the `smoke` script the starter contract requires, and keeps the test hooks, seeded random generator, Playwright capture and bot-playtest templates. The VFX kit and every reference that names a three.js version move to 0.186.1 and are re-checked against the repository's packaged r177–r186 change note. The starter's verification command is unchanged and must pass on the new variant.

## Alternatives considered

- **Keep the pack on ^0.184 and the studio on 0.186.1.** Two baselines inside one capability: copied scaffold and VFX-kit code would target a version the studio's engine note and starter do not run, the engine view would report one version while the game resolves another, and every copied reference would be wrong for the installed library.
- **Downgrade the studio to 0.184.** That re-opens a verified engine note, replaces a starter and lock that were checked against r186, and moves the studio backwards for a pack whose only version-specific claims are ranges and references.
- **Keep the thin starter beside the scaffold.** Two three.js starters means two build and test chains, two places to fix a version, and evidence hooks in only one of them; a person choosing the wrong one gets a game the evidence flow does not cover.
- **Ship the scaffold without a lock or smoke.** It would not satisfy the starter contract the studio already enforces (committed lock, `npm run build`, `npm test`), and the QA gate would lose the command it grades.

## Consequences

One three.js version for game work, one starter, one lock and one evidence path; the studio's verified r177–r186 note becomes the authority for the scaffold and the VFX kit, so copied code, engine view and starter all agree. The cost is a regenerated lock and a re-check of every version-claiming reference and VFX-kit file, a scaffold that must keep the starter's committed-files and script contract while adding a smoke command, and a documented divergence: scene work stays on 0.184 while game work runs 0.186.1.
