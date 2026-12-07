## Summary

Adds a Showcase section to a scene project's page: a one-line localized trigger phrase with the scene id fixed, a Copy control that writes exactly that phrase and shows a copied toast, and the scene library's four display steps as read-only text.

`展示 dsh-scene-laas` is the Chinese phrase and `Show dsh-scene-laas` the English one; the other six shipped UI languages carry translated verbs. The four steps are `SceneProject.displaySteps` verbatim, so the first step already carries the packaged base directory the scene entry renders (`cp -R "<packaged base>" ./laas`). The section starts nothing: Copy is its only control, and the person pastes the phrase into a session to run the existing chain.

### Smallest view

- `packages/client/ui-projects/src/client/ShowcaseSection.tsx` — the phrase, the clipboard write and its toast, and the four read-only steps.
- `packages/client/ui-projects/src/client/ProjectGallery.tsx` — places the section after the gate groups.

### Module responsibilities

| Package | Responsibility | Change in this PR |
|---|---|---|
| `dsh-client-ui-projects` | Projects sidebar entry, scene list, and project page | Adds the Showcase section, eight dictionaries, component and stylesheet tests, bilingual README copy, and evidence |
| `dsh-skill-threejs` | Packaged scene library listing and image endpoint | Unchanged; the existing `displaySteps` are rendered verbatim |
| `dsh-client-ui-primitives` | Shared `Button`, `Toast`, and `writeClipboard` | Unchanged; consumed as shipped |

## Evidence

Real `dsh web` instances booted from built artifacts on the same host: before from the base revision `088fda375d` (this ticket's dependency chain merged), after from the ticket feature revision `4fe35d7172`. Each used a fresh temporary `DSH_HOME`, the startup intro disabled by an overlay, and the welcome notice acknowledged.

Scenario on both revisions: the `dsh-scene-laas` project page opened from the Projects list and scrolled to the region below the folded gate section, where the ticket adds the Showcase section. Desktop 1440×900 at device pixel ratio 2 in the light palette; narrow 390×844; dark 1440×900 via `prefers-color-scheme: dark`.

**Before:** [`before-project.png`](evidence/projects-showcase/before-project.png) — the base page ends after the folded gate section; no Showcase section. Also [`before-project-narrow.png`](evidence/projects-showcase/before-project-narrow.png) and [`before-project-dark.png`](evidence/projects-showcase/before-project-dark.png).

**After:** [`after-project.png`](evidence/projects-showcase/after-project.png) — the same region with the Showcase section. [`after-copied.png`](evidence/projects-showcase/after-copied.png) — the copied toast after pressing Copy; the capture script reads the clipboard back and requires exactly `Show dsh-scene-laas`. [`after-project-zh.png`](evidence/projects-showcase/after-project-zh.png) — `展示 dsh-scene-laas`, `复制`, and the `展示` heading in the Chinese UI. Also [`after-project-narrow.png`](evidence/projects-showcase/after-project-narrow.png) and [`after-project-dark.png`](evidence/projects-showcase/after-project-dark.png).

| Revision | Capture | What it shows |
|---|---|---|
| Base `088fda375d` | `before-project.png` | Project page below the gate section: no Showcase section |
| Ticket `4fe35d7172` | `after-project.png` | The Showcase section: trigger phrase, Copy, four display steps |
| Ticket `4fe35d7172` | `after-copied.png` | The copied toast; clipboard read back as the exact phrase |
| Ticket `4fe35d7172` | `after-project-zh.png` | The localized Chinese section and copy control |
| Base / ticket | `before-project-narrow.png` / `after-project-narrow.png` | 390×844: the base page fits; the ticket capture is scrolled to the Showcase card, whose long path wraps inside it |
| Base / ticket | `before-project-dark.png` / `after-project-dark.png` | The same region in the dark palette |

The first step shows the packaged base directory exactly as the scene entry renders it, and the script asserts the four steps arrive in listing order.

## Testing

| Command | Result |
|---|---|
| `pnpm exec vitest run packages/client/ui-projects/tests --maxWorkers=2` | 6 files, 30 tests passed |
| same run with `--coverage.enabled --coverage.include 'packages/client/ui-projects/src/**'` | 100% statements, branches, functions, and lines on the changed client sources |
| `DSH_GATE_CONCURRENCY=2 pnpm run build:artifacts` | 15/15 gates passed |
| `DSH_GATE_CONCURRENCY=2 pnpm run build:check` | 2/2 aggregate checks passed |
| `DSH_GATE_CONCURRENCY=2 pnpm run typecheck` | 5/5 gates passed |
| `DSH_GATE_CONCURRENCY=2 pnpm run test:gui -- --maxWorkers=2` | 15,542 passed; 71 failed in 11 files, all on the pre-existing `dsh-connect-workbuddy/client` resolution and the host `xdg-open` probe; no `ui-projects` suite failed |
| `verify-client-ui-i18n`, `verify-locale-metadata`, `verify-package-readme-summaries`, `verify-package-readme-model-experience`, `verify-package-readme-limitations`, `verify-export-jsdoc`, `verify-package-dependencies` | passed |
| `verify-translation-pairing packages/client/ui-projects/README.md` | the named pair is consistent |
| `DSH_SNAPSHOT=replay timeout 900 pnpm run test:web:built` | stopped by the 15-minute cap before its summary; the completed tail showed three unrelated `settings-chrome.e2e.ts` failures and no failure in a Projects or scene case |

**Known pre-existing failures at this base.** The corpus-wide `verify-translation-pairing` still lacks Chinese counterparts for `docs/specs/scene-projects-panel/spec.md` and `docs/specs/session-bulk-delete/spec.md`; `verify-repository-references` flags the pre-existing fixture commit strings in the `ui-projects` tests and unrelated logs. The new evidence README names its revisions by role so it adds no commit literal.

## Merge Danger

**Door:** two-way.

**Blast Radius:** browser-only `dsh-client-ui-projects`; the new section consumes the existing `SceneProject.displaySteps` and the shared `writeClipboard` and `Toast` primitives. No Host, Remote, scene library, image endpoint, bundle row, persistence, schema, or dependency changes; existing pages and panels are untouched.
