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
Chromium with a WebGPU adapter. `npm install` installs the pinned set from `package-lock.json`; on
npm 11 it also reports the `esbuild` and `sharp` install scripts as not covered by `allowScripts`,
and both packages still work: Vite transforms with esbuild and the capture tooling loads sharp.

## Running the showcase

The packaged directory is read-only resource material; copy it into a workspace and run it there.

```sh
cp -R "<scene>" ./laas
cd laas
npm install
npm run dev
```

`<scene>` is the packaged snapshot directory the `dsh-scene-laas` entry reports as its base
directory. `npm run dev` serves `http://localhost:5173/`; the showcase command keeps that port, so a
second copy refuses to start with `Port 5173 is already in use` instead of moving to another port.

Open the address in the right-Sidebar Browser tab of the DeepSeek Harness application, or give it as
a chat link: Chat's In-App Sidebar link preference is the default, a Web profile must enable the
Browser tab's `ui-sidebar-browser` row, and Desktop ships it enabled. The tab renders the page in the
browser that runs the application, so WebGPU is that browser's requirement; the tab cannot add a GPU
the browser lacks.

## What the page shows without WebGPU

The page runs an environment gate before any engine work and replaces the boot screen with a
full-screen notice. There is no WebGL fallback.

| Situation | Notice |
|---|---|
| Phone or tablet | `A computer is required`, recommending a desktop or laptop with Chrome |
| Safari, Firefox or another non-Chromium browser | `Google Chrome is required`, naming Chrome 113 or newer and the Chromium-based browsers |
| Chromium without `navigator.gpu` | `WebGPU is unavailable in this browser`, with the update, hardware-acceleration, `chrome://gpu` and Linux Vulkan checks |
| WebGPU present but `requestAdapter()` returns null | `WebGPU unavailable — LAAS has no fallback by design`, with the adapter diagnostics and the same checks |
| A software adapter only, such as a Linux host with no Vulkan ICD | the page boots and reports progress, then stalls on `terrain: height readback for camera`; the software path cannot carry the 4 km world, which is a host limitation rather than a scene defect |

`?nogate=1` skips the environment gate for capture tooling and debugging.

## Missing toolchain and scripts

Without `node_modules`, `npm run dev` stops at `vite: not found`, and `npm run shoot` stops at its
missing runner or the `playwright` package. Run `npm install` in the copy before either. The capture
scripts also expect the showcase on `:5173`, because the launcher probes
`http://localhost:5173` for a secure-context WebGPU adapter; Playwright's default headless shell
provides no adapter, so the launcher tries full Chromium and caches the working recipe in
`.cache/webgpu-flags.json`.

`npm run battery` names `tools/battery.ts`, which the pinned upstream commit never shipped: the file
is absent from the snapshot, not missing from the install.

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
