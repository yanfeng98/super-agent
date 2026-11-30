# Design phase skills evidence (slice 7)

Run from the ticket branch in an isolated DSH Web instance: a temporary `DSH_HOME`, the `local` Source on with the operator
allowed, and a throwaway git repository seeded from this repository's `AGENTS.md`, `.agents/notes/README.md` and
`docs/i18n/README.md` plus a definition-only `GLOSSARY.md`. The model was the deployment default, `opencode-go` /
`deepseek-v4.1-flash`. No Feishu account, live Superagent state or private content was involved; the isolated home and the
session were removed afterwards.

The branch's built `dsh-superagent` was mounted through `$DSH_HOME/cordis.patch.yml`: that patch disables the three
bundled rows and inserts the same entries from `apps/web/native/dsh-superagent/lib/`. The baseline instance for the panel
comparison started without the patch, so the same seeded Ticket rendered on this repository's `main` code.

## Panel before and after

The only panel-visible change is the design Ticket page's **Loaded design skills** section. Both captures use the same
seeded design Ticket, viewport 1440×900, device scale factor 2, default light theme and top-of-page scroll position.

| Revision | Capture |
| --- | --- |
| Baseline `main` at this Ticket's branch point, no home patch | `evidence/before-design-skills.png` — the page has Request, Mandate details and Assignments, with no loaded-skills section |
| Ticket branch, `dsh-superagent` built from it and mounted by the home patch | `evidence/after-design-skills.png` and the cropped `evidence/after-design-skills-section.png` — the same page shows `Loaded design skills` with the four phase entries and each name's provider, source and upstream |

The seeded Ticket (`design-skills`) records the four loads in `design.skillLoads`; the baseline renders no section because
its client has no such view, while the branch lists them above Request.

## A real design loads and records every phase

Design Ticket `3724d9f6b1fd473ceb1a88d460b50b9f`, title `给这个仓库加一个本地 Markdown 链接检查命令。`, opened by
typing `设计：给这个仓库加一个本地 Markdown 链接检查命令。` in the orchestration Session. The run's questions,
answers, spec, manifest, commits and checkpoints are in `evidence/design-skill-wiring-run/state.json`.

`design.skillLoads` on the ended Ticket, as the panel and the management API read it:

| Phase | Skill | Provider | Source | Upstream | Loaded at |
| --- | --- | --- | --- | --- | --- |
| interview | `eng-grilling` | `dsh-engineering` | `bundled` | `mattpocock/skills` | 2026-11-30T05:26:12Z |
| interview | `eng-domain-modeling` | `dsh-engineering` | `bundled` | `mattpocock/skills` | 2026-11-30T05:26:12Z |
| spec | `eng-to-spec` | `dsh-engineering` | `bundled` | `mattpocock/skills` | 2026-11-30T05:31:10Z |
| slicing | `eng-to-tickets` | `dsh-engineering` | `bundled` | `mattpocock/skills` | 2026-11-30T05:34:23Z |

The same facts appear on the Ticket page (the before/after section) and in the `ticket/<id>/result` report, which prefixes
the report with one line per phase and catalog origin. The design session's own outcomes follow those skills:

- The interview asked one numbered round of three questions with recommendations, the eng-grilling round the skill body
  describes; the person answered once and the spec followed.
- `eng-domain-modeling`'s definition-only glossary rule produced one first-seen term, `Broken link`, appended to
  `GLOSSARY.md`; the person's instruction that no hard-to-reverse decision needed an ADR was followed, and no ADR was
  written.
- `eng-to-spec` produced the seven-section spec at `docs/specs/markdown-link-check/spec.md` (commit subject `docs: specify markdown-link-check`).
- `eng-to-tickets` produced the two vertical slices with a blocking edge, proposal 1 was adjusted once, and only the
  confirmed proposal became `docs/specs/markdown-link-check/superagent.yml` (commit subject `docs: hand off markdown-link-check`). The host derived the
  frontier and committed the ready report; the Ticket ended `completed` at 05:38:39Z.

Artifacts: spec `docs/specs/markdown-link-check/spec.md`, manifest `docs/specs/markdown-link-check/superagent.yml`,
glossary term `Broken link`, PR body `.dsh-superagent/pr/3724d9f6b1fd473ceb1a88d460b50b9f.md`; the design branch
`agent/design-3724d9f6b1fd` was clean.

## When a skill is unavailable

The real run above proves the loaded and recorded path. The failure path is covered by the production code and its tests:

- A missing name, a same-name personal copy that wins the catalog, and an unreadable body each throw with the catalog
  origin and the person's options; the session cannot run that phase. `tests/design-skills.spec.ts` covers all three, and
  `tests/design-handoff.spec.ts` drives a missing `eng-to-spec`, a shadowing `project-agents` copy, and the
  `allow_personal_copy=true` reload a person's decision authorizes.
- The host refuses a phase's output before its skills loaded: a progress question or an artifact submission is refused
  until the interview skills load, a spec until `eng-to-spec` loads, and a manifest until `eng-to-tickets` loads.
  `tests/design-e2e.spec.ts` stage 2b asserts the refusal on a spec before its skill; `tests/design-intake.spec.ts`
  asserts the same gate while a `blocked` report with `human_action` still reaches the person.

## Reproduce

1. Build the package: `apps/web/native/dsh-superagent/node_modules/.bin/tsdown` in the package directory.
2. Create an isolated home and repository as in the run: copy this installation's profiles into the temporary home and
   give that home the model credential from the caller's environment; seed the repository with the files listed above,
   then run `tsx evidence/seed-design-relay.ts <home> <repo> <work>`.
3. Mount the branch's build with a home patch that disables the bundled rows and inserts `file://` entries for
   `apps/web/native/dsh-superagent/lib/{index,feishu-watch,local}.js`.
4. Start `DSH_HOME=<home> node --import tsx/esm apps/cli/src/bin.ts web --no-open --port 0` from this installation's
   checkout, then run `node evidence/design-slicing-qa.mjs <url?token=…> evidence/design-skill-wiring-run
   evidence/design-skill-wiring-run/state.json <work>`.
5. For the panel comparison, seed two homes with `tsx evidence/seed-design-skill-loads.ts` and capture the Ticket page
   with `node evidence/capture-design-skill-loads.mjs <port> <token> evidence <before|after>`; the baseline instance
   starts without the home patch, the branch instance with it.

The temporary home carried a model credential only for the run and was removed with the instance; no credential appears
in this record, the repository or a committed state file.
