# Design phase skills evidence (slice 7)

Run from the ticket branch in an isolated DSH Web instance: a temporary `DSH_HOME`, the `local` Source on with the operator
allowed, and a throwaway git repository seeded from this repository's `AGENTS.md`, `.agents/notes/README.md` and
`docs/i18n/README.md` plus a definition-only `GLOSSARY.md`. The model was the deployment default, `opencode-go` /
`deepseek-v4.1-flash`. No Feishu account, live Superagent state or private content was involved; the isolated home and the
session were removed afterwards.

The branch's built `dsh-superagent` was mounted through `$DSH_HOME/cordis.patch.yml`: that patch disables the three
bundled rows and inserts the same entries from `apps/web/native/dsh-superagent/lib/`. The baseline instance for the panel
comparison started without the patch, from a copy of the run's home, so the same recorded Ticket rendered on this
repository's `main` code.

## Panel before and after

The only panel-visible change is the design Ticket page's **Loaded design skills** section. Both captures read the same
**real** design Ticket's recorded state (the run below), copied into a baseline home; they use viewport 1440×900, device
scale factor 2, default light theme and top-of-page scroll position.

| Revision | Capture |
| --- | --- |
| Baseline `main` at this Ticket's branch point, no home patch, on a copy of the run's home | `evidence/before-design-skills.png` — the page has Request, Mandate details and Assignments, with no loaded-skills section |
| Ticket branch, `dsh-superagent` built from it and mounted by the home patch, on the run's own home | `evidence/after-design-skills.png` — the same Ticket page shows `Loaded design skills` with the four phase entries and each name's provider, source and upstream |

No panel evidence comes from a seeded Ticket: `design.skillLoads` was written by the real design session through
`orchestrator_design_skill`, and the baseline app simply has no view for it.

## A real design loads and records every phase

Design Ticket `f079100a64329cf74f4066bd93d73b10`, title `给这个仓库加一个本地 Markdown 链接检查命令。`, opened by
typing `设计：给这个仓库加一个本地 Markdown 链接检查命令。` in the orchestration Session. The run's questions,
answers, spec, manifest, commits and checkpoints are in `evidence/design-skill-wiring-run/state.json`.

`design.skillLoads` on the ended Ticket, as the panel and the management API read it:

| Phase | Skill | Provider | Source | Upstream | Loaded at |
| --- | --- | --- | --- | --- | --- |
| interview | `eng-grilling` | `dsh-engineering` | `bundled` | `mattpocock/skills` | 2026-11-30T06:23:54Z |
| interview | `eng-domain-modeling` | `dsh-engineering` | `bundled` | `mattpocock/skills` | 2026-11-30T06:23:54Z |
| spec | `eng-to-spec` | `dsh-engineering` | `bundled` | `mattpocock/skills` | 2026-11-30T06:31:39Z |
| slicing | `eng-to-tickets` | `dsh-engineering` | `bundled` | `mattpocock/skills` | 2026-11-30T06:35:21Z |

The same facts appear on the Ticket page (the before/after section) and in the `ticket/<id>/result` report, which prefixes
the report with one line per phase and catalog origin. The design session's own outcomes follow those skills:

- The interview asked one numbered round of four questions with recommendations, the eng-grilling round the skill body
  describes; the person answered once and the spec followed.
- `eng-to-spec` produced the seven-section spec at `docs/specs/markdown-link-check/spec.md` (commit subject
  `docs: specify markdown-link-check`).
- `eng-to-tickets` produced the two vertical slices with a blocking edge; proposal 1 was adjusted once, and only the
  confirmed proposal became `docs/specs/markdown-link-check/superagent.yml` (commit subject
  `docs: hand off markdown-link-check`). The host derived the frontier and committed the ready report; the Ticket ended
  `completed` at 06:40:13Z.

Artifacts: spec `docs/specs/markdown-link-check/spec.md`, manifest `docs/specs/markdown-link-check/superagent.yml`, PR body
`.dsh-superagent/pr/f079100a64329cf74f4066bd93d73b10.md`; the design branch `agent/design-f079100a6432` was clean.

## When a skill is unavailable

The real run above proves the loaded and recorded path. The failure path is covered by the production code and its tests:

- A missing name and an unreadable body each throw with the catalog origin and the person's options, and the session
  cannot run that phase. A shadowing copy throws with the exact question for the design requester; the host records when
  it asked, and the copy loads only after that requester's reply, the Source's text after its mentions, trimmed, equals
  the recorded phrase (mentions need no separating whitespace and the longest key wins). A refusal or a quoted question does not. The session holds no permission flag.
  `tests/design-skills.spec.ts` covers the phrase, exact matching, the question and the gate;
  `tests/design-handoff.spec.ts` drives a missing `eng-to-spec`, a shadowing `project-agents` copy, a plain refusal, a
  negation that contains the phrase, a quoted question, and both a local answer and a Feishu Topic where Bob's identical
  words do not allow the copy but Alice's do.
- The answer route is recorded: a Feishu message is the requester's own Thread input (`requester-channel`); a local
  answer comes through the main Session's `orchestrator_answer`, and the load records `local-relay` because the host
  cannot prove the person typed it. The panel, card and `ticket/<id>/result` show that limitation.
- The host refuses a phase's output before its skills loaded: a progress question needs the interview skills, any
  artifact needs them, a spec needs `eng-to-spec`, and a manifest needs `eng-to-tickets`. `tests/design-e2e.spec.ts`
  stage 2b asserts the refusal on a spec before its skill; `tests/design-intake.spec.ts` asserts the gate while a `blocked`
  report with `human_action` still reaches the person.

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
5. For the panel comparison, copy the run's home before the run ends, remove the home patch from the copy, start the
   baseline instance from it and the branch instance from the run's own home, then capture the same Ticket page with
   `node evidence/capture-design-skill-loads.mjs <port> <token> evidence <before|after> <ticket-id> <title>`; read
   `design.skillLoads` from `state.json`.

The temporary home carried a model credential only for the run and was removed with the instance; no credential appears
in this record, the repository or a committed state file.
