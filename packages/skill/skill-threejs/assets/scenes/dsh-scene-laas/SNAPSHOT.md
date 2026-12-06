# dsh-scene-laas snapshot

A pinned copy of the LAAS procedural open-world scene, shipped as read-only resource material for the
`dsh-scene-laas` catalog entry. The scene library manifest row names the same repository, commit and
license; this record states what the copy carries, what is left out, and how it is re-synced.

| Field | Value |
|---|---|
| Upstream repository | `Braffolk/fable5-world-demo` |
| Pinned commit | `fd75fdb718996908aad3d22b59dfa297dc94298d` |
| Commit subject | Gate copy: Chromium siblings 'should work' — only Chrome is actually tested |
| Commit date | 2026-06-12 |
| License | `LICENSE`, MIT, copyright 2026 Remi Sebastian Kits, shipped with the copy |
| Showcase | `npm install` then `npm run dev`, which serves `http://localhost:5173/` |
| Browser | Chromium with WebGPU; the page fails loudly without it and has no WebGL fallback |

Every blob of the pinned commit's tree is copied byte for byte, and this record is the only added file.

## Snapshot tree

| Path | What it carries |
|---|---|
| `src/` | Engine and world sources: `core/`, `gpu/`, `world/`, `vegetation/`, `render/`, `sky/`, `debug/` |
| `tools/` | Headless WebGPU capture and comparison tooling: `shoot.ts`, `compare.ts`, `diff.ts`, `launch.ts` and the one-off probes |
| `STATUS.md` | The working notes and per-phase status record |
| `docs/` | `DELTA.md`, `DEVIATIONS.md`, `THREE-NOTES.md` and `readme-hero.jpg` |
| `PROJECT_LAAS_v2.md` | The brief: visual bar, hard floors and banned outcomes |
| `README.md` | The upstream project readme |
| `reference/` | The reference frames the scene's own verification compares against |
| `shots/` | The gate screenshots, one directory per phase |
| `index.html` | The showcase page the scene boots from |
| `package.json` | The upstream manifest: `three` 0.184.0, `vite`, `playwright`, `tsx`, `sharp`, `typescript` |
| `package-lock.json` | The upstream lockfile for that toolchain |
| `tsconfig.json` | The upstream strict TypeScript configuration |
| `vite.config.ts` | The upstream dev server and build configuration |
| `.gitignore` | The upstream ignore rules, kept for fidelity |

## The exclusion rule

The copy is the pinned commit's tracked tree with this record added: 161 upstream blobs, none of them
edited. A path that exists only for upstream's own machine, distribution or release process stays out
by the rule below; the workspace copy re-creates whatever a run needs by installing and building.
Nothing is curated and nothing is dropped silently.

| Excluded upstream-only path | Why it stays out |
|---|---|
| `node_modules/`, `dist/` | Install and build output, re-created by `npm install` and `npm run build` in the workspace copy; upstream ignores them too |
| `.github/` | CI workflows, which drive upstream's own release process rather than the scene |
| Installer scripts and release metadata | Distribution tooling for publishing the demo, which the workspace copy does not need |
| Sponsor artwork and marketing assets | Distribution material for the upstream project page, not scene content |
| `.vscode/`, `.idea/`, `.claude/` | Editor and agent caches belonging to whoever ran the scene upstream |
| `test-results/`, `.cache/`, `*.log` | Capture and probe scratch output from upstream runs; upstream ignores them and the copy regenerates them |
| `.DS_Store` | Host filesystem metadata |

At the pinned commit none of these paths is tracked, so the copy is the whole tree; the rule is
recorded because a re-sync applies it and because a reader must be able to tell an excluded path from
a missing one. Every directory the commit does track — `src/`, `tools/`, `docs/`, `reference/`,
`shots/` — is present in full.

Two facts about the pinned tree that keep a reader from mistaking the copy for an incomplete one.
Upstream's `.gitignore` leaves `shots/` out of its own tracking except for `shots/phase-*`, and the
commit tracks all seven phase directories. Upstream's `STATUS.md` cites `docs/COLOR-SCRIPT.md`, which
the commit never added; the file is absent upstream, not omitted here.

## Toolchain

The snapshot ships no dependencies. `three` 0.184.0, `vite`, `playwright`, `tsx`, `sharp` and
`typescript` are installed by the consumer into the workspace copy, and the capture tooling drives a
Chromium with a WebGPU adapter. A missing package is a refusal naming the package and its install
command, not a skipped step.

## Re-sync procedure

1. Confirm the new upstream commit still reproduces its output from its own recorded inputs, still
   ships reference frames its verification compares against, and still carries a license whose notice
   travels with the copy. A commit that fails any of the three is not admitted.
2. Replace `src/`, `tools/`, `docs/`, `reference/`, `shots/`, `STATUS.md`, `PROJECT_LAAS_v2.md`,
   `README.md`, `index.html`, `package.json`, `package-lock.json`, `tsconfig.json`, `vite.config.ts`
   and `.gitignore` with that commit's versions, and keep this record.
3. Check the exclusion table against the new tree and add a row for each upstream-only path the
   commit introduced.
4. Update the pinned commit, the commit subject and the commit date here and in `../manifest.json`.
5. Run the package tests: they assert that the row, this record and the shipped tree agree, and that
   every path the scene entry cites resolves inside the package.
