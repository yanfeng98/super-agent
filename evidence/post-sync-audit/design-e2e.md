# Design chain dogfood against docs/006-deployment.md

Run at: 2026-12-01T09:31:12.576Z

Isolated repository (a clone of this checkout): `/tmp/design-e2e-zgdh5D/super-agent`
Temporary state directory: `/tmp/orchestrator-host-WsKTLp`

This record walks the design flow described in `apps/web/native/dsh-superagent/docs/006-deployment.md` ("How to trigger work" and "Local tickets") in an isolated repository copy and a temporary state directory. Every started Ticket in this run had its own linked worktree under the temporary state directory. The design session's submissions are scripted stand-ins for the model turns, so the run needs no API key; the intake, design prompt and tool surface, host writer, question forwarding, exact handoff replies, one-line conclusion, design-artifact merge and manifest import are the production code path. The interview answers use both forwarding paths the document names: the orchestration Session relay and the design Ticket's panel reply box. `合并` and `按清单做` are typed as whole messages into the orchestration Session chat, the conversation that asked for the design. Nothing ran in the shared checkout, and this temporary repository and state directory are removed when the test ends.

## Document 006 requirement map

- `设计：<question>` opens a design Ticket and not an implementation one — stages 1–2 and the prefix-variants test.
- The interview writes complete glossary, ADR and spec content — stages 3–6.
- A long slice proposal is shown in parts, and a separate final confirmation is required; no manifest exists before it — stage 7.
- The confirmed granularity produces `docs/specs/<feature>/superagent.yml` from `feature` and `tickets`, with the host deriving `spec`, and every field accepted by the importer — stage 7.
- `合并` lands the host-written artifacts on `main` and records who merged them and which files — stages 8–9.
- `按清单做` imports the landed manifest, records each `depends_on` as a start gate and a merge gate, and starts only the frontier, one entry at a time — stage 11 and the two-independent-roots case in stage 12.
- Wording the document does not use (`开始吧`, `合入`, `开工吧`), and `按清单做` before `合并`, change nothing — stage 9.

## 0. Isolation

- The drill cloned this checkout into `/tmp/design-e2e-zgdh5D/super-agent` and used `/tmp/orchestrator-host-WsKTLp` as its state directory.
- The clone has its own refs and index; every started Ticket's worktree is a linked worktree under the temporary state directory.

```text
$ git clone --quiet --shared --branch main --single-branch /home/luyanfeng/.dsh/state/superagent/work/audit-post-sync-b03a046e89ef/ /tmp/design-e2e-zgdh5D/super-agent
$ git -C /tmp/design-e2e-zgdh5D/super-agent rev-parse --abbrev-ref HEAD  # main
$ git -C /tmp/design-e2e-zgdh5D/super-agent log -1 --format=%s           # docs(superagent): record the PR body for 修复 pre-push 钩子缺依赖时的误导性失败
$ git -C /tmp/design-e2e-zgdh5D/super-agent status --porcelain           # (clean)
```

## 1. Intake: only the exact 设计： prefix opens a design Ticket

- Four messages that are not a `设计：<question>` request opened no Ticket: a bug report, the prefix after other words, a `设计：` inside a sentence, and a prefix with no question after it.

```text
design tickets: 0
tickets: 0
```

## 2. A 设计： request opens a design Ticket

- The host opened design Ticket `3722320fdd1ed5478c7c68d2abebe059` ("给这个仓库加一个本地 Markdown 链接检查命令，只检查仓库里的 Markdown 文件。") through the design intake, with no candidate card for the orchestration Session to assess, and launched its design session.

```text
design.question: 给这个仓库加一个本地 Markdown 链接检查命令，只检查仓库里的 Markdown 文件。
mandate: {"strength":"explicit","policyVersion":"e4aab9d0d1fab1e76211345934b14133","basis":{"source":"local","scope":{"requestId":"local-20261201T093112-6f868a1b","messageId":"local-20261201T093112-6f868a1b","title":"给这个仓库加一个本地 Markdown 链接检查命令，只检查仓库里的 Markdown 文件。","design":true,"designQuestion":"给这个仓库加一个本地 Markdown 链接检查命令，只检查仓库里的 Markdown 文件。","idempotency":"design:um_5"},"row":"requests","sender":"Operator","via":"design","addressed":"direct"},"actor":{"source":"local","id":"operator"},"scope":"design"}
design.phase: interviewing
assignment brief: This is a design Ticket, opened from the person's 设计： request. It produces design documents only: do not implement product code, edit product files, commit implementation changes, or merge. Conduct the design interview here: ask the person the questions you need with orchestrator_report and its human_action, one focused question or a short numbered batch, and wait for their answers, which arrive as follow-ups on this Ticket. You do not write files and never run git: submit the confirmed spec, first-seen glossary terms, ADR drafts and, after the person confirms the slicing granularity, the handoff manifest with orchestrator_design_submit; the host validates each complete artifact, writes it and commits it on this branch.
tools: orchestrator_read, orchestrator_design_submit, orchestrator_design_skill, orchestrator_ack, orchestrator_thread_unrelated, orchestrator_thread_follow, orchestrator_trigger_handback, orchestrator_report
```

- The design session read the design prompt: it submits structured content, never files or git, and the slice proposal must be shown in parts with a separate final confirmation when it exceeds one question.
## 2b. The design session loads each phase's engineering skills

- The session loaded `eng-grilling` and `eng-domain-modeling` for the interview phase. The tool returned the shipped skill bodies (the grilling body starts from the design tree), and the host recorded both loads with their provider and bundled source on the Ticket; the Ticket report lists them by phase.

```text
interview skills: eng-grilling (dsh-engineering, bundled), eng-domain-modeling (dsh-engineering, bundled)
recorded loads: [{"phase":"interview","name":"eng-grilling","provider":"dsh-engineering","source":"bundled","upstream":"mattpocock/skills","at":"2026-12-01T09:31:15.200Z"},{"phase":"interview","name":"eng-domain-modeling","provider":"dsh-engineering","source":"bundled","upstream":"mattpocock/skills","at":"2026-12-01T09:31:15.200Z"}]
spec before its skill: Load the spec skill first: call orchestrator_design_skill with phase="spec" and read "eng-to-spec" before this step.
```

## 3. Interview rounds forwarded through the orchestration Session

- Three questions reached the orchestration Session as `worker_attention` relays. Two answers were forwarded with `orchestrator_answer` as the documented unverified local relay; the third was the operator's own panel reply, received through `local/followups` as a `human` Input. Each answer cleared the open question and continued the same Assignment, so the interview context stayed in one place.

```text
answers in order:
  - 可以：只查仓库里的 Markdown 文件，跳过外部 URL、mailto 和纯锚点。
  - 行：一条命令检查当前仓库，按 path:line -> target 输出。
  - 每行给出 path:line -> target。
third answer route: panel reply (human=true)
assignments: 1
worker session exists: true
attention: null
```

## 4. The design session cannot write a file or run git

- The design Session had no `write`, `edit`, `bash`, `pwsh` or subagent tool: calling one is refused as not registered, and DSH's real tool registry drops each after `designToolNames` restricts the design view.

```text
write: Tool write is not registered for worker-3722320fdd1ed5478c7c68d2abebe059
edit: Tool edit is not registered for worker-3722320fdd1ed5478c7c68d2abebe059
bash: Tool bash is not registered for worker-3722320fdd1ed5478c7c68d2abebe059
pwsh: Tool pwsh is not registered for worker-3722320fdd1ed5478c7c68d2abebe059
subagent: Tool subagent is not registered for worker-3722320fdd1ed5478c7c68d2abebe059
real registry keeps: read; drops: write, edit, bash, pwsh, subagent, job_output
orchestrator_design_submit is the only writer: true
```

## 5. Content incomplete or unsafe is refused and writes nothing

- An empty spec section, a path-shaped feature slug, a manifest before the spec, a one-language ADR and a glossary entry missing a field were each refused. At that checkpoint the worktree was clean and the branch held no commit: the refused specs, manifest, ADR triplet and glossary change had neither a file nor a commit, and the path-shaped slug did not create `docs/escape/spec.md`. The session supplies content only; the host owns every path.

```text
refusals:
  tool schema refused (229 characters of validation detail)
  spec.sections.further_notes must not be empty
  "../escape" is not a kebab-case feature slug
  Submit the confirmed spec before the handoff manifest
  tool schema refused (219 characters of validation detail)
  adr.title_zh must not be empty
  tool schema refused (237 characters of validation detail)
  glossary.definition_zh must not be empty

checkpoint (before any successful submission):
  worktree status: (clean)
  commits on main..HEAD: none
  docs/specs/markdown-link-check/spec.md: no file, no commit
  docs/escape/spec.md: no file, no commit
  docs/specs/markdown-link-check/superagent.yml: no file, no commit
  .agents/notes/implemented/process/2026-12-01-check-relative-targets-literally.md: no file, no commit
  .agents/notes/implemented/process/2026-12-01-check-relative-targets-literally.zh.md: no file, no commit
  .agents/notes/implemented/process/2026-12-01-check-relative-targets-literally.i18n.yaml: no file, no commit
  GLOSSARY.md: no term, no commit
```

## 6. The host writes and commits the interview artifacts

- The host appended one definition-only glossary term to the repository glossary, wrote the complete ADR triplet under `.agents/notes/implemented/process/`, and wrote the seven-section spec at its fixed path. Each artifact is one commit on the design Ticket branch, authored by the host.

```text
$ git log --format='%s' main..HEAD
  docs: specify markdown-link-check
  docs: record Check relative targets literally
  docs: add design glossary terms (Link hit)

glossary: Link hit
adr triplet: .agents/notes/implemented/process/2026-12-01-check-relative-targets-literally.md, .agents/notes/implemented/process/2026-12-01-check-relative-targets-literally.zh.md, .agents/notes/implemented/process/2026-12-01-check-relative-targets-literally.i18n.yaml
spec: docs/specs/markdown-link-check/spec.md
```

## 7. Slice proposal in labeled parts, then one separate final confirmation

- Checkpoint "after part 1 is shown": no manifest record and no manifest file on the branch.
- Checkpoint "after part 2 is shown": no manifest record and no manifest file on the branch.
- Checkpoint "after the last part was answered with 确认整份建议": no manifest record and no manifest file on the branch.
- Checkpoint "after the separate final question is shown": no manifest record and no manifest file on the branch.
- The five-slice proposal (1183 characters) arrived in two labeled parts (611 and 708 characters), then the person answered the last part with "确认整份建议" and still no manifest existed. The design session asked a separate whole-proposal question (188 characters); only its confirmation was followed by the `kind: manifest` submission. A submission that tried to choose its own `spec` path was refused before anything was written. The accepted submission carried exactly `feature` and `tickets`; the host derived the `spec` path, parsed the rendered YAML with the importer, wrote and committed it.

```text
session-supplied spec refused: [
  {
    "code": "unrecognized_keys",
    "keys": [
      "spec"
    ],
    "path": [],
    "message": "Unrecognized key: \"spec\""
  }
]
derived manifest spec: docs/specs/markdown-link-check/spec.md
importer fields: feature, spec, source, tickets[key, title, worktree_name, depends_on, acceptance]
```


```text
whole proposal (1183 chars, too long for one 1,000-character question):
`link-scan`（无阻塞）：Git-tracked Markdown files are read in repository order. Each inline link, image and reference definition yields its file, line and raw target. A Markdown file that Git does not track is reported as out of scope, not scanned.
`link-target-check`（依赖 `link-scan`）：A relative target that names no repository file is reported with its file and line. External URLs, mailto links, pure anchors, query and fragment suffixes are ignored. A target that exists but names a directory rather than a file is reported as a broken link.
`link-ignore-rules`（依赖 `link-target-check`）：External URLs, mailto links, pure anchors and HTML comments are ignored. A query or fragment suffix is removed before the target file is checked, and a target naming a directory is reported.
`link-cli`（依赖 `link-target-check`）：A single command checks the current repository with no arguments. Hits print as path:line -> target, sorted by path and line. The same target repeated in one file is reported once for each link occurrence.
`link-exit-codes`（依赖 `link-cli`）：Exit 0 when every relative target exists, 1 when any is missing, 2 on a usage or Git error. The reason for exit 2 is written to stderr.

part 1 (611 chars):
第一段：先看前两组切片（整份建议共 2 段，共 5 个切片）。
1. `link-scan`（无阻塞）：Git-tracked Markdown files are read in repository order. Each inline link, image and reference definition yields its file, line and raw target. A Markdown file that Git does not track is reported as out of scope, not scanned.
2. `link-target-check`（依赖 `link-scan`）：A relative target that names no repository file is reported with its file and line. External URLs, mailto links, pure anchors, query and fragment suffixes are ignored. A target that exists but names a directory rather than a file is reported as a broken link.
这一部分只是一段建议，回答它不会确认整份粒度；回复「继续」看下一段。

part 2 (708 chars):
第二段：看后三组切片（这是最后一段）。
1. `link-ignore-rules`（依赖 `link-target-check`）：External URLs, mailto links, pure anchors and HTML comments are ignored. A query or fragment suffix is removed before the target file is checked, and a target naming a directory is reported.
2. `link-cli`（依赖 `link-target-check`）：A single command checks the current repository with no arguments. Hits print as path:line -> target, sorted by path and line. The same target repeated in one file is reported once for each link occurrence.
3. `link-exit-codes`（依赖 `link-cli`）：Exit 0 when every relative target exists, 1 when any is missing, 2 on a usage or Git error. The reason for exit 2 is written to stderr.
这一部分只是一段建议，回答它不会确认整份粒度；回复「继续」看下一段。

final question (188 chars):
整份建议共 5 个切片：`link-scan`（无阻塞）、`link-target-check`（依赖 `link-scan`）、`link-ignore-rules`（依赖 `link-target-check`）、`link-cli`（依赖 `link-target-check`）、`link-exit-codes`（依赖 `link-cli`）。请确认或调整整份粒度。

manifest commit: docs: hand off markdown-link-check
manifest:
feature: markdown-link-check
spec: docs/specs/markdown-link-check/spec.md
tickets:
  - key: link-scan
    title: Scan Markdown files and collect link targets
    worktree_name: link-scan
    depends_on: []
    acceptance:
      - Git-tracked Markdown files are read in repository order.
      - Each inline link, image and reference definition yields its file, line and raw target.
      - A Markdown file that Git does not track is reported as out of scope, not scanned.
  - key: link-target-check
    title: Resolve targets and report missing files
    worktree_name: link-target-check
    depends_on: [link-scan]
    acceptance:
      - A relative target that names no repository file is reported with its file and line.
      - External URLs, mailto links, pure anchors, query and fragment suffixes are ignored.
      - A target that exists but names a directory rather than a file is reported as a broken link.
  - key: link-ignore-rules
    title: Apply the link ignore rules
    worktree_name: link-ignore-rules
    depends_on: [link-target-check]
    acceptance:
      - External URLs, mailto links, pure anchors and HTML comments are ignored.
      - A query or fragment suffix is removed before the target file is checked, and a target naming a directory is reported.
  - key: link-cli
    title: Add the link-check command line
    worktree_name: link-cli
    depends_on: [link-target-check]
    acceptance:
      - A single command checks the current repository with no arguments.
      - "Hits print as path:line -> target, sorted by path and line."
      - The same target repeated in one file is reported once for each link occurrence.
  - key: link-exit-codes
    title: Report the result through exit codes
    worktree_name: link-exit-codes
    depends_on: [link-cli]
    acceptance:
      - Exit 0 when every relative target exists, 1 when any is missing, 2 on a usage or Git error.
      - The reason for exit 2 is written to stderr.
```

## 8. One-line conclusion and a completed design Ticket

- The host derived the conclusion from the manifest it wrote, not from the report text, and stated it in the orchestration Session. The design Ticket ended `completed` and is not on the ordinary merge worklist.

```text
conclusion: 设计完成：共 5 个切片，最先能做的是 `link-scan`；回复「合并」把设计产物并入 main，再回复「按清单做」开始。
ended: {"at":"2026-12-01T09:31:16.657Z","by":"executor","outcome":"completed"}
design.phase: ended
slices: link-scan, link-target-check, link-ignore-rules, link-cli, link-exit-codes
frontier: link-scan
```

## 9. The exact handoff replies, and everyone else

- The ordinary merge tool refused the design Ticket even though it ended completed: only the requester's exact `合并` merges design artifacts. The ordinary import path also refuses the design manifest below.

```text
ordinary merge refusal: A design Ticket merges only on the requester's exact 合并 reply
```

- Three decoys the document does not use — `开始吧`, `合入` and `开工吧` — merged nothing, imported nothing and opened no Ticket. `按清单做` before the merge created no Ticket and answered that `合并` comes first.

```text
decoys `开始吧`, `合入`, `开工吧`: imported=null; merged=false; tickets=1
按清单做 before 合并: imported=null; tickets=1
  answer: {"design_handoff":{"ticket_id":"3722320fdd1ed5478c7c68d2abebe059","action":"import","error":true,"message":"设计产物还没进 main：先说「合并」把它们并进去，再说「按清单做」。"}}
合并 from feishu:ou_bob: undefined; merged=false
```

- The same `合并` from another person (`feishu:ou_bob`) found no handoff to act on: only the design request's requester moves the artifacts.
- The requester's exact `合并` fast-forwarded the design branch into `main` of the clone; every host-written file, including the committed PR body, is on `main`. The local archive records the merge with its target, commit and the person who asked, so the landing is queryable after the run.

```text
$ git -C /tmp/design-e2e-zgdh5D/super-agent log -1 --format=%s main
docs(superagent): record the PR body for 给这个仓库加一个本地 Markdown 链接检查命令，只检查仓库里的 Markdown 文件。

merged.by: {"source":"local","id":"operator"}
merged.target: main
merged.branch: agent/design-3722320fdd1e
files:
  .agents/notes/implemented/process/2026-12-01-check-relative-targets-literally.i18n.yaml
  .agents/notes/implemented/process/2026-12-01-check-relative-targets-literally.md
  .agents/notes/implemented/process/2026-12-01-check-relative-targets-literally.zh.md
  .dsh-superagent/pr/3722320fdd1ed5478c7c68d2abebe059.md
  GLOSSARY.md
  docs/specs/markdown-link-check/spec.md
  docs/specs/markdown-link-check/superagent.yml

archive record:
- status: merged
- branch: agent/design-3722320fdd1e
- target: main
- commit: 4a604eb41c75ee589f3aeb3c17c3b620fb377e25
- by: operator
- via: chat
```

## 10. Repository checks on the landed documents

- The landed ADR triplet passes the repository pairing gate. The single-language spec does not: the repository requires `docs/**` documents to merge as a bilingual pair, while a design submission carries one language. This is recorded as an unfixed item owned by the design-language contract and the documentation owner; the drill does not bypass the gate or invent a translation.

```text
$ pnpm run verify-translation-pairing .agents/notes/implemented/process/2026-12-01-check-relative-targets-literally.md
verify-translation-pairing: 1 named pair(s) consistent; the corpus-wide check still runs in doc-sync.

$ pnpm run verify-translation-pairing docs/specs/markdown-link-check/spec.md
verify-translation-pairing: bilingual pairing rules violated (see docs/i18n/README.md):
  docs/specs/markdown-link-check/spec.md: in-scope documentation must merge bilingual (docs/i18n/README.md); add the counterpart and record the pair
```

## 11. 按清单做 imports the landed manifest and starts the frontier

- The ordinary import refused the design manifest with the design-Ticket reason; the exact `按清单做` created 5 Tickets from the landed manifest in dependency order and started the frontier `link-scan`. The next slice kept both its `startAfter` start gate and its `blockedBy` merge gate, so it waits for the first to merge; exactly one imported Ticket started. Only the started design Ticket and `link-scan` had a prepared worktree; the other imported Tickets had none.

```text
worktrees: link-scan, design Ticket
not started, no worktree: link-target-check, link-ignore-rules, link-cli, link-exit-codes
```


```text
ordinary import refusal: The handoff manifest of "markdown-link-check" belongs to design Ticket T-0001; its requester's exact 按清单做 imports it after 合并
import: [{"key":"link-scan","ticket_id":"0b8269984e0c8b9e7e7a652f61093a05"},{"key":"link-target-check","ticket_id":"a808ba8383d4543cd62bc4e0b80d4a04"},{"key":"link-ignore-rules","ticket_id":"cb243a106a3a75a5ee64b5e0dcf0c3e0"},{"key":"link-cli","ticket_id":"d9c77dc58f945a7caf1587bde154b37f"},{"key":"link-exit-codes","ticket_id":"8d415892b47887611a0e7cc02287de1e"}]
started: link-scan
start gates / merge gates: link-scan -> start [], merge []
                     link-target-check -> start [0b8269984e0c8b9e7e7a652f61093a05], merge [0b8269984e0c8b9e7e7a652f61093a05]
                     link-ignore-rules -> start [a808ba8383d4543cd62bc4e0b80d4a04], merge [a808ba8383d4543cd62bc4e0b80d4a04]
                     link-cli -> start [a808ba8383d4543cd62bc4e0b80d4a04], merge [a808ba8383d4543cd62bc4e0b80d4a04]
                     link-exit-codes -> start [d9c77dc58f945a7caf1587bde154b37f], merge [d9c77dc58f945a7caf1587bde154b37f]
started count: 1
dispatch: {"state":"running","parallel":1,"current":"0b8269984e0c8b9e7e7a652f61093a05","frontier":0,"started":1}
```

## 12. Another person over real Feishu messages

- A Feishu design Ticket was completed in the same temporary clone, then Bob sent the exact `合并` in its Topic. The Source parsed the action from his real event and the host left the handoff untouched because he is not the requester; Alice's identical message in the same Topic merged it. Her `按清单做` then imported two independent entries: both had an empty `depends_on`, the frontier offered both, and exactly one started because the dispatch runs with `parallel` 1.

```text
Bob's event: 951, sender ou_bob, text "@_user_1 合并", designHandoffAction: merge, parsed action: merge
  host outcome: undefined; merged: false
Alice's event: 952, sender ou_alice, text "@_user_1 合并", designHandoffAction: merge, parsed action: merge
  answer: 已把设计产物并入 main（3 个文件）；现在回复「按清单做」开始。
  merged by: {"source":"feishu","id":"ou_alice"}
Alice's 按清单做: import; answer: 已按清单创建 2 个工单、复用 0 个；现在能做的是 `Report the header findings`。
independent entries: header-scan start [], header-report start []
started: header-scan
dispatch: {"parallel":1,"started":1,"frontier":1}
```

## 13. Isolation and findings

- The isolated run left the shared checkout on the same HEAD with its working-tree status byte-identical to the status sampled before the run. The record is then written into the checkout, so the check after the write names the record files as the only paths it adds; all commits, merges, worktrees and state stayed in the clone and the temporary state directory, which the drill removes afterwards.

```text
$ git -C /home/luyanfeng/.dsh/state/superagent/work/audit-post-sync-b03a046e89ef/ rev-parse --abbrev-ref HEAD  # agent/audit-post-sync-b03a046e89ef (before, after the run and after the record write)
$ git -C /home/luyanfeng/.dsh/state/superagent/work/audit-post-sync-b03a046e89ef/ status --porcelain -uall    # before the run and before the record write: ?? evidence/post-sync-audit/design-e2e.md
?? evidence/post-sync-audit/state.json
$ git -C /tmp/design-e2e-zgdh5D/super-agent log -1 --format=%s main           # docs(superagent): record the PR body for 给这个仓库加一个文件头检查。
```

- Findings: every step of the design flow ran as written and no implementation deviation was found. The dogfood found documentation gaps and closed them on the document side. First, `docs/006-deployment.md` did not say where the two exact replies are typed; the drill shows a local design waits for them in the orchestration Session chat, while the design Ticket's own reply box answers its design session, and 006 now says so, names the Feishu Thread for a Feishu design, and narrows a panel reply to a verified answer rather than an authorization. Second, the host-written spec is single-language; `docs/003-execution.md` owns that content-only design-writer limit, so 006 links to it instead of restating it. The ADR triplet already satisfies the pairing gate, and its gate output is kept below.
- Reproduce with `pnpm exec vitest run tests/design-e2e.spec.ts` from `apps/web/native/dsh-superagent`; set `DSH_DESIGN_E2E_OUT` to a repository-relative directory to write this record again.
- After the record write, the shared checkout's status holds exactly the paths from before the run plus `evidence/post-sync-audit/design-e2e.md` and `evidence/post-sync-audit/state.json`; HEAD is unchanged.

```text
$ git -C /home/luyanfeng/.dsh/state/superagent/work/audit-post-sync-b03a046e89ef/ status --porcelain -uall    # after the record write: ?? evidence/post-sync-audit/design-e2e.md
?? evidence/post-sync-audit/state.json
```

- Record written to `/home/luyanfeng/.dsh/state/superagent/work/audit-post-sync-b03a046e89ef/evidence/post-sync-audit/design-e2e.md` after the isolation checks.
