# Design slicing evidence (slice 4)

Run from the ticket branch in an isolated DSH Web instance: a temporary `DSH_HOME`, the `local` Source on with the
operator allowed, and a throwaway git repository seeded with `AGENTS.md`, a definition-only `GLOSSARY.md`, this
repository's `.agents/notes/README.md` and `docs/i18n/README.md`. The model was the deployment default, `opencode-go` /
`deepseek-v4.1-flash`. No Feishu account, live Superagent state or private content was involved. The instance and the state
directory were supplied from outside; the scripts carry no credential.

## Panel before and after

The panel-visible change is the text of the Design session's built-in prompt, shown by **Settings → Prompts → Full
prompt → Design session (Executor)**. Both captures use the same prompt panel, viewport 1440×900, default light theme
and scroll position at the `Design session work` section.

| Revision | Capture |
| --- | --- |
| Ticket base (`main` after slice 3, rebuilt in a detached worktree) | `evidence/before-design-slicing-design-work.png` — the old design work text stops at the confirmed spec and says slicing "is not this Ticket's work" |
| Ticket branch head carrying this change | `evidence/after-design-slicing-design-work.png` — the design work text says the slices are proposed to the person, a proposal too long for one question is shown in labeled parts, no part's answer is the whole confirmation, a separate final round confirms the proposal, and only then is `superagent.yml` written |

## A real flow: proposal, adjustment, manifest

Design Ticket `fea66e8692cc1ec6a972646735718bbf`, title `给这个仓库加一个本地 Markdown 链接检查命令。`, opened by typing
`设计：给这个仓库加一个本地 Markdown 链接检查命令。` in the orchestration Session. Two interview rounds ran in the same
design session (`evidence/design-slicing-run/after-design-slicing-round1.png` and
`after-design-slicing-round2.png`), and the design session committed the English spec and glossary terms as `3a27e9d`
(`docs/specs/markdown-link-check/spec.md`).

After the spec it proposed two slices. The proposal is the `human_action` question the host posted in the orchestration
Session; `evidence/design-slicing-run/after-design-slicing-adjustment.png` shows it and the person's answer.

- First proposal (`state.json` `proposals[0]`, 18:13:22 UTC): `md-links-core` (no blocker) and `md-links-images`
  (blocked by `md-links-core`).
- The person asked for different granularity: "粒度过细：请合并成两片——第一片做链接解析与缺失检测，第二片做命令行
  入口、输出与退出码，第二片依赖第一片；其余按原建议。改完把修改后的完整建议再给我确认，确认前不要写清单。"
- Revised proposal (`state.json` `proposals[1]`, 18:14:56 UTC): `md-links-parsing` (no blocker) and `md-links-cli`
  (blocked by `md-links-parsing`), with the first slice's minimal explicit-file entry point named so it stays
  independently verifiable.
- The person confirmed that revised proposal; the design session committed the manifest as `a727ef1`, then reported
  `ready`. The Ticket ended `completed` at 18:16:29 UTC on branch `agent/design-fea66e8692cc`; the review head is the
  PR-body commit `738011f`.

### No manifest before the confirmation

`state.json` `manifestChecks` records the worktree at each checkpoint, and every entry is empty:

| Checkpoint | Manifest files |
| --- | --- |
| At the first proposal, before the person confirms (18:13:22 UTC) | none |
| After the person asked to change the granularity (18:13:37 UTC) | none |
| At the revised proposal, before the person confirms (18:14:56 UTC) | none |

The checkpoint at the revised proposal carries the driver's static label "at the first slice proposal"; the recorded
proposal order and timestamps identify it. The branch's first manifest commit is `a727ef1`, after the confirmation.

### The manifest matches the confirmed proposal

`state.json` `confirmedProposal` is the revised proposal text, and
`evidence/design-slicing-run/superagent.yml` is the committed manifest:

| Confirmed slice | Manifest entry |
| --- | --- |
| `md-links-parsing`, "Markdown link parsing and missing-target detection", worktree `md-links-parsing`, no blocker | `key: md-links-parsing`, `depends_on: []`, meaning the same acceptance: inline links, images and reference definitions; missing relative Markdown/image targets reported; `#fragment`/`?query` stripped; external/mailto/pure-anchor/absolute/HTML/bare URLs/non-target suffixes/code content ignored; black-box tests; Git discovery and CLI reporting deferred |
| `md-links-cli`, "md-links command-line entry, reporting, and exit status", worktree `md-links-cli`, blocked by the first slice | `key: md-links-cli`, `depends_on: [md-links-parsing]`, meaning the same acceptance: PATH defaults and Git-tracked discovery, sorted `path:line -> target` output, stderr, 0/1/2 exit status, black-box tests, first slice's tests still pass |

The manifest keeps exactly `feature`, `spec` and `tickets`, and each ticket exactly `key`, `title`, `worktree_name`,
`depends_on` and `acceptance`. The titles are the confirmed titles in English, and each confirmed acceptance bullet is
written as one or more verifiable outcomes; no requirement outside the confirmed proposal was added.

The person also sent one clarification during the interview (through the main Session chat, not a new proposal): existing
broken links are reported rather than exempted, and the spec is English-only with no ADR or translation pair. The spec and
glossary follow that clarification; it does not change the slicing flow. The main Session transcript records it, and
`evidence/send-main.mjs` is the sender used for it.

## An abandoned design keeps the proposal

Design Ticket `13ef310e2e3c23f2f4ad3317ef946d15`, title `给这个仓库加一个本地 Markdown 链接检查命令。`. It asked one
interview round and committed the spec as `6de5302`; at its first slice proposal (18:21:22 UTC) the person stopped the
Ticket with reason `先停在这里，保留已产出的建议`.

- The Ticket ended `stopped` by the person, `design.phase` is `abandoned`, `design.abandoned` records the reason, and no
  question waits (`attention` is null).
- No manifest exists before or after the stop: `abandoned-state.json` `manifestChecks` is empty at both checkpoints.
- The proposal the person was given is kept verbatim in `abandoned-state.json` `suggestion` and in the design session's
  transcript; the worktree and branch stay, with the spec committed and no manifest; `evidence/design-slicing-run/after-design-slicing-abandoned.png`
  shows the orchestration Session after the stop.

## Review fixes (round 1)

An independent review asked for three changes: a fallback for proposals longer than the 1,000-character `human_action`
question, the `docs/001` Ticket term row naming the slice proposal and manifest, and the design-work spec path aligned with
the handoff contract's repository-relative `docs/specs/<feature>/` path. The prompt now presents a proposal that does not
fit in labeled parts, each ending by asking the person to continue; after the last part it asks one final question over the
whole proposal, and only that answer authorizes the manifest. Nothing is truncated. `docs/001`'s Ticket term and
`prompts/design-work.md` carry both changes.

`evidence/design-slicing-segments/` re-runs the flow with the final prompt and a four-slice proposal:

- The proposal arrived in three questions: part 1 628 characters, part 2 498 characters, and the final confirmation 304
  characters. Every question stayed under the 1,000-character limit, and each part asked whether to continue.
- `state.json` `manifestChecks` is empty at all three checkpoints, so no manifest existed while the parts were being shown;
  the manifest was committed as `59661f2` only after the person confirmed the whole proposal.
- The committed manifest has the four confirmed slices (`md-links-core`, `repo-scan`, `link-syntax`, `target-rules`), the
  same blocking edges (`repo-scan`, `link-syntax` and `target-rules` each depend on `md-links-core`), and every acceptance
  point shown in the parts.
- `after-design-slicing-part1.png`, `after-design-slicing-part2.png` and `after-design-slicing-segments-completed.png`
  show the two parts and the completed Ticket.

## Review fixes (round 2)

A second review ran a seven-slice proposal. The parts were not truncated, but the design session treated the person's
"确认整份建议" answer to the last part as the whole confirmation and skipped the separate final round. The prompt now makes
it a hard rule: an answer to any part never confirms the whole proposal, even when it says confirm; after the last part the
design session asks a separate final question, and that round accepts only a confirmation or an adjustment. The summary
line again says what the design session understood and what it still needs. `NATIVE.md`'s suite count is corrected to
1,506, and `prompts/design-work.md` is 4,409 bytes, below the 4,500-byte budget.

`evidence/design-slicing-premature/` validates the rule:

- The proposal arrived in two parts of 663 and 480 characters, then the person answered the last part with
  "确认整份建议" instead of continuing.
- No manifest existed at that point (`manifestChecks` records the empty checkpoint), and the design session still asked a
  separate final question (253 characters) over the whole four-slice proposal.
- Only after the final confirmation did it commit the manifest (`e32cdc6`); the four slices are `core-check`,
  `image-targets`, `path-selection` and `error-contract`, with the same blocking edges.
- `after-design-slicing-premature.png` shows the premature answer and the separate final question;
  `after-design-slicing-segments-completed.png` shows the completed Ticket.

## Reproduce

1. Build the package: `pnpm --filter dsh-superagent run build` (and `pnpm run build:artifacts` from a fresh worktree).
2. Create a throwaway repository with `README.md`, `AGENTS.md`, `GLOSSARY.md`, `.agents/notes/README.md` and
   `docs/i18n/README.md`, then seed a temporary home:
   `pnpm exec tsx evidence/seed-design-relay.ts <home> <repository> <workRoot>`.
3. Copy this installation's `profiles/web` into `<home>/profiles`, place its credentials file beside it (not in the
   repository), and start the isolated instance from the checkout:
   `DSH_HOME=<home> node --import tsx/esm apps/cli/src/bin.ts web --port <port> --no-open`.
4. Run `node evidence/capture-design-artifacts.mjs "<url>?token=…" evidence/before-design-slicing` against a base
   worktree and `… evidence/after-design-slicing` against this branch.
5. Run `node evidence/design-slicing-qa.mjs "<url>" evidence/design-slicing-run
   evidence/design-slicing-run/state.json <workRoot>` for the confirmed flow; it asks for a granularity change after the
   first proposal, then confirms the revised one and records the manifest.
6. Run `ABANDON=1 node evidence/design-slicing-qa.mjs "<url>" evidence/design-slicing-run
   evidence/design-slicing-run/abandoned-state.json <workRoot>` for the abandoned flow; it stops at the first proposal and
   asserts no manifest.
7. Run `node evidence/design-slicing-segments.mjs "<url>" evidence/design-slicing-segments
   evidence/design-slicing-segments/state.json <workRoot>` for the four-slice fallback; it continues through the labeled
   parts, confirms the whole proposal, and checks every question's length and the missing manifest at each checkpoint.
8. Run `PREMATURE=1 node evidence/design-slicing-segments.mjs "<url>" evidence/design-slicing-premature
   evidence/design-slicing-premature/state.json <workRoot>` to answer the last part with a premature whole-proposal
   confirmation; it asserts the separate final round and the missing manifest before that round.

The committed image names are exactly the names the scripts write. The temporary home, repository, worktrees and session
logs were removed after the captures above.
