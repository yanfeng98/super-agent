# Native dsh-superagent

This directory is the source-vendored copy of [`yanfeng98/nano-dsh-superagent-prototype`](https://github.com/yanfeng98/nano-dsh-superagent-prototype)
that ships with this Super Agent checkout as a built-in capability. It is not installed from npm and it is not a third-party
profile plugin.

It is a proactive coding agent that takes requests from local tickets created in its panel or by its main Session, or from
Feishu when a bot is configured, evaluates them under a Policy, turns authorized ones into Tickets, and runs each Ticket in
its own DSH Session and directory. Every
local ticket is archived as a Markdown file that also receives the agent's replies and results. The **Superagent** entry in
the Web sidebar opens its panel.

## Baseline

- Upstream commit: `8c32a9d` (2026-10-31, "feat: add the dsh-superagent research prototype")
- Package version: `0.1.0`
- License: MIT; the upstream `LICENSE` is preserved here.
- Upstream docs, prompts, skills, examples, locale files and tests are kept unchanged unless listed below.

## How it is mounted

- `pnpm-workspace.yaml` lists `apps/web/native/dsh-superagent`.
- `packages/bundle/web-app/package.json` depends on `dsh-superagent` as a workspace package.
- `packages/bundle/web-app/cordis.patch.yml` inserts the `dsh-superagent` row (Host plugin plus the browser panel from its
  `dsh.client` declaration), the `local` Source, and the `feishu-watch` Source (disabled).
- `packages/bundle/web-app/presets/superagent-worker.patch.yml` and `superagent-router.patch.yml` define the two agent presets
  its Sessions run under (`dsh-superagent-worker`, `dsh-superagent-router`); the Web bundle lists them in `dsh.bundle.patch`.
  Their sandbox rows use `superagent-` ids because a preset row id must not repeat a host row's.
- `packages/bundle/web-app/tests/superagent-bundle.spec.ts` guards the dependency, the mounted rows, both presets and the `./lib/feishu-watch.js` export the package declares.
- `scripts/build.ts` runs the package's own `tsdown` build before the Web shell build, producing `lib/index.js`,
  `lib/client.js`, `lib/feishu-watch.js` and `lib/local.js`.
- No profile edit, plugin-market install, or `dsh plugin add` is needed. A fresh clone needs the usual
  `pnpm install && pnpm run build`, then `pnpm dsh web` (or Desktop).

The runtime starts without a repository or an account: the local Source accepts tickets from **Execution → New ticket** or
from the main Session in the DSH chat, and Feishu stays off until a bot CLI is configured in the panel (or with the
Management API of `docs/006-deployment.md`).

The state directory defaults to `<DSH_HOME>/state/superagent` (with `DSH_HOME` defaulting to `~/.dsh`), so the built-in
copy starts without machine configuration. Set `stateDir` in the profile's `cordis.patch.yml` to relocate it.

## Local modifications from upstream

1. **Workspace package.** `package.json` is private, declares the `@deepseek-ai/*` peer packages as `workspace:*`
   dependencies, pins the repository's `typescript`, `tsdown`, `vitest`, `react` and `jsdom` ranges, and drops the
   `dsh.bundle` declaration (the Web bundle mounts the rows instead). The client `inject` list names the 0.3.0-alpha.1 client
   packages the panel needs.
2. **Default state directory.** `src/deployment.ts` defaults `stateDir` to `<DSH_HOME>/state/superagent` through
   `defaultStateDir()`, so the plugin starts in a fresh profile without configuration; the absolute-path check accepts POSIX
   roots, Windows drive roots and UNC paths. `tests/deployment.spec.ts` covers the default.
3. **DSH API adaptation through 0.2.2:**
   - `tests/bundle-patch.spec.ts` reads the patched entry list from `applyEntryPatches(...).data`; Loader 1.2.0-alpha.2
     returns `{ data, index }`, and Include 1.2.0-alpha.2 parses the patch as YAML 1.2.
   - Session persistence gained `remove`, which the SQLite backend refuses; the plugin deletes nothing and needs no change.
   - The `working_directory` model tool and the `subagent` `cwd` parameter are gone; the preset rows already name neither,
     and `enter_worktree`/`exit_worktree` replace `create_worktree`.
   - `ctx.subagents` renamed `waitForChildren` to `waitForTreeWork` and removed release-by-id (`listChildren`/`drainChildren`);
     `src/executor/background.ts` joins through the former and stops live descendants through `listDescendants`/`interrupt`,
     which keeps their Activations for a resumed Ticket.
   - `src/app/resources.ts` reads a Ticket's transcript from the live Agent's Session (`ctx.agents.get(...).session.snapshotEvents()`),
     and falls back to the stored log through `sessionPersistence.open(id, 'read')` when an earlier process left the Session
     unloaded; the 0.2.1 `sessionController.inspect()` method no longer exists.
   - `src/client/deployment.tsx` reads the read-only hint from `ConfigFormSnapshot.writable`; the snapshot's `mode` field was
     removed.
   - `tests/role-models.spec.ts` exercises the 0.2.2 model-selection flow: the role model is assembled per request, and a
     later manual selection wins after the next `system-prompt/assemble`.
   - `tests/runtime.spec.ts` brands the emitted `SessionId` for `agent-preset/selected`; the event signature is typed.
   - `tests/bundle-patch.spec.ts` parses `cordis.patch.yml` with Include's own `parseEntryYaml`, which owns the `!!js` tag.
   - `tests/fixtures/panel-server.ts` and `tests/panel-deployment.spec.tsx` use the 0.2.2 snapshot fields (`writable`, no
     `mode`).
   - `src/app/http.ts` tolerates a Web server whose `port` is not assigned yet, and follows the bound Web host
     (loopback aliases included) instead of refusing every address but `127.0.0.1`; DSH's Web authentication, the
     `x-orchestrator-request` header and the same-origin check still protect it.
4. **Feishu consumer health (legacy lark-cli Source, removed by item 31).** The removed `src/sources/feishu-loops.ts`
   kept a consumer error visible instead of letting a `[event] ready` line overwrite it, because the two pipes were read
   independently. The dsh-im-backed Source that replaced it owns its own loop and health reporting in
   `src/sources/feishu-im-loops.ts` (item 30); nothing here reads the deleted file.
5. **Management API bind.** `src/app/http.ts` follows the Web server's bound host (loopback aliases included) instead of
   requiring `127.0.0.1`, so a container or LAN bind keeps its panel. DSH's Web authentication, the
   `x-orchestrator-request` header and the same-origin check still protect every route.
6. **Local tickets.** `src/sources/local.ts` (exported as `./local`) adds a panel-driven Source: the
   management routes `POST local/requests` and `POST local/followups` write `<archive>/<request id>.md`, ingest Triggers whose
   actor is `operator`, and append every outbound message to the same file; the ticket page lists those receipts under
   **Replies and results** and offers a reply box for the follow-ups (`src/app/views/tickets.ts`, `src/app/store.ts`). Setup requires neither a repository nor an account: `writeEnvironment` writes the command shims and the neutral author
   `dsh-superagent <dsh-superagent@localhost>`. Receipts record the time of their last delivery state, and the overview counts a kind's default
   Policy part (`src/app/views/overview.ts`) so a fresh install is not told that nobody may ask. `local.spec.ts`,
   `deployment.spec.ts`, `environment.spec.ts`, `http.spec.ts`, `views.spec.ts` and `panel-execution.spec.tsx` cover it.
7. **Local commits and explicit push.** `prompts/work.md`, `prompts/worker.md` and `prompts/team/delivery.md` tell a worker to commit locally (setting `user.name` and `user.email` itself when git has none), push only when the person explicitly asks through the repository's configured remote and the operator's local SSH configuration, and report ready without waiting for a merge; `prompts/orchestrator.md` says the main Session merges, undoes a merge, or pushes only on the person's explicit request.
9. **Ticket review, reopening and searchable results.** The Executor records a Ticket workspace's base commit at its first
   launch (`src/executor/dsh.ts`); when the Ticket ends, Runtime captures the branch, the commits since that base, the changed
   files and any uncommitted work (`src/app/review.ts`) onto `ticket.review`, and the local archive appends a **Closed**
   section with the outcome, summary and those facts (`src/sources/local.ts`). `POST tickets/:id/reopen` and the panel's
   **Reopen** action restore an ended Ticket under its still-valid Mandate unless its branch was merged or its worktree was
   discarded or cleaned up (`src/core/tickets.ts`, `src/core/engine.ts`,
   `src/app/http.ts`, `src/client/ticket.tsx`), and the archive records the reopening; a person's message that resumes an ended
   Ticket clears its previous review, check and review decision, while a merged, discarded or cleaned Ticket does not resume and
   its message goes back to Eval; the Changes section reads the committed diff through `GET tickets/:id/diff` (`src/app/review.ts`, `src/client/ticket.tsx`). The new-ticket form sends an
   idempotency key, so a retry after a lost response returns the same Ticket; panel search matches the request text, a
   Ticket's latest result, its replies and its labels, and accepts `is:`, `tag:`, `label:`, `author:`, `created:` and
   `updated:` qualifiers (a date or timestamp, with an optional comparison); matching Tickets page fifty at a time
   (`src/app/views/threads.ts`, `src/app/store.ts`). An ended Ticket whose workspace is a linked worktree offers
   **Merge** (fast-forward, squash or merge commit into the repository's checked-out branch, removing the merged worktree
   and branch unless **Keep the worktree** is checked), **Rebase** (rewrite the Ticket branch onto a moved target, move the
   recorded base and clear the check) and **Discard** (remove the worktree and branch), plus **Clean up worktree** for a
   merged Ticket whose worktree is still there; `POST tickets/:id/merge`, `/rebase`, `/cleanup` and `/discard` run through
   `workspaceRepo`, `mergeWorkspace`, `rebaseWorkspace` and `discardWorkspace` (`src/app/review.ts`), record the
   corresponding Ticket fields (`src/app/runtime.ts`) and append matching archive sections (`src/sources/local.ts`).
   `src/app/check.ts` runs `executor.check` at each ending and `Runtime.mergeTicket` refuses a merge without a passing run
   dated after that ending (`POST tickets/:id/check`); check runs keep a capped history (`ticket.checkHistory`); a review decision (`Tickets.review`, `POST tickets/:id/review`) is archived and gates every merge, because an approval of the current review head is required; reviewer notes (`Tickets.addNote`/`removeNote`/`resolveNote`/`replyToNote`,
   `POST tickets/:id/notes`, `/notes/:noteId/remove`, `/notes/:noteId/resolve`, `/notes/:noteId/replies`) can be resolved, reopened, or sent to the
   Executor as one follow-up, and an open note blocks a merge; related Tickets (`Tickets.link`,
   `POST tickets/:id/related`) and the person-action history appear on the page. `review.spec.ts`, `check.spec.ts`,
   `local.spec.ts`, `views.spec.ts`, `http.spec.ts` and `panel-execution.spec.tsx` cover it.
   A ready report's eng-pr PR body is checked (`src/app/pr.ts`), committed as `.dsh-superagent/pr/<ticket-id>.md` on the Ticket branch
   before the ending's review is captured, and kept as the same text in `ticket/<id>/pr`, `ticket/<id>/result`, the Ticket
   page and the archive; a report without one gets a body that names its missing sections. The file merges with the branch by
   design, so the documentation gates explicitly skip `.dsh-superagent/pr/` (pairing, budgets, links, wrap, repository
   references and concrete terms), and `scripts/pr-body-document-gates.spec.ts` proves a merged body still passes them.
   `pr-body.spec.ts` covers it.
10. **Ticket numbers and command-line intake.** Every Ticket gets a stable `T-000N` number from its creation order
   (`src/app/store.ts`, shown by `src/app/views/records.ts`, `src/client/rows.tsx` and `src/client/ticket.tsx`, and written
   into the archive's close by `src/sources/local.ts`). A request may also carry a `project` label, which is archived and
   exposed as `DSH_SUPERAGENT_PROJECT` (`src/app/execution-environment.ts`) so a prepare command can pick a repository per
   project, and a configured project row may supply its own execution root and prepare command (`projectRoot`/`projectPrepare`
   on the Trigger, `Execution.prepare`); a request may also ask to be held (`hold`), in which case the Executor launches nothing until **Approve**
   (`ticket.hold`, `POST tickets/:id/approve`, stage `person/approval`); up to eight `tags` are stored in the archive, shown on the row and page, matched by search, and usable as an
   Execution filter (`GET tags`, `GET tickets?tag=`); `POST tickets/:id/tags` replaces them, so labels stay editable after
   creation, and the archive appends a Tags section for each change. The local Source's optional webhook receives a JSON POST when a
   local Ticket asks a question or ends (`src/app/webhook.ts`, `ticket.attention` event). Up to five attachments, 8 MB total, travel base64 with
   `POST local/requests` and are written to `<archive>/<request id>.files/` (`src/sources/local.ts`), with their paths in
   the request text and archive. **Edit request** replaces the request text a Ticket shows and appends a Request section (`Tickets.editRequest`, `POST tickets/:id/request`), and **Edit title** renames a Ticket without rewriting its request
   (`Tickets.rename`, `POST tickets/:id/title`), updates the local Thread label and appends a Title section to the archive.
   A panel inbox records a notification when a Ticket asks a person a question or ends (`src/app/notifications.ts`, `GET notifications`, `POST notifications/:id/read`, `POST notifications/read-all`), and the header shows the unread count. At startup, `Runtime.reconcileArchives` completes close, rebase, merge, cleanup, discard, rename, label, request and review sections that a crash left unwritten. `scripts/dsh-superagent ticket --title … --text …` drops a JSON
   request into `<stateDir>/inbox`; the local Source's poller (`drainInbox` in `src/sources/local.ts`) turns it into a Ticket
   within two seconds, writes `inbox/done/<file>` and moves bad input to `inbox/rejected/`, with the file name as the
   idempotency key. `scripts/dsh-superagent backup` copies the database online and the ticket archives into `backups/<timestamp>/`.
   `local.spec.ts` and `service-script.spec.ts` cover it.
11. **Built-in documentation.** `docs/006-deployment.md` opens with a **Built-in copy** section (no profile, default state
   directory, API follows the bind), and `README.md` and `SETUP.md` point at the built-in path instead of the standalone
   install. Its **Quick start** is the order a person actually follows in this checkout: an empty state directory with the
   local Source already on, the three Execution settings and their defaults, the panel and the main Session as the two ways
   to open work, the review and merge steps, and the isolation the workers do not have. A **How to trigger work** section
   states the request forms, the exact design-handoff replies and copy-allowance phrase, and the known limits. The rest of
   the upstream documents describe the standalone deployment and still apply.

12. **Main Session requests and answers.** The main Session can record a person's explicit request from its own
    conversation as a local ticket request (`orchestrator_request` in `src/app/tools/main.ts`) and send their answer to a
    local ticket's Thread (`orchestrator_answer`). Both reuse the local Source's `createLocalRequest`/`createLocalFollowup`
    through `Runtime.localRequest` (`src/app/runtime.ts`), which seeds the local Policy part with the operator on first use
    and refuses a disabled Source or an empty list; the answer tool only accepts a ticket with a local Channel, marks its
    Trigger `unverified` rather than `human`, and records `mainSession`, so the main Session is not notified of its own
    follow-up (`src/sources/local.ts`, `src/app/notices.ts`). `prompts/orchestrator.md` limits both to the person's own messages. `tests/chat-tools.spec.ts`
    covers creating, answering, resuming, and the refusals. The same session merges an ended Ticket with `orchestrator_ticket_merge`, which runs the panel's gates locally, rebases a branch the repository moved past, runs a configured check that has not passed, and then removes the merged worktree and branch unless `cleanup: false` keeps them. The Executor records the main working tree's branch at launch (`Execution.target`) and a merge or rebase refuses a repository that moved to another branch (`src/app/review.ts`); `tests/merge.spec.ts` covers the sequencing.

13. **Ticket dependencies and review visibility.** A Ticket records the Tickets whose merge comes first (`Ticket.blockedBy`
    in `src/core/model.ts`, set through `Tickets.block` and `Engine.blockTicket`), refusing a dependency that would close a
    cycle; `Runtime.mergeTicket` refuses while one of them has not merged, and the panel sets them with
    `POST tickets/:id/blockers` (`src/app/runtime.ts`, `src/app/http.ts`). A worker's `ticket/<id>` read omits the list,
    since it names Tickets that worker cannot read (`src/app/resources.ts`). Separately, an ending anchors the review at
    `merge-base HEAD <target>` when the branch merged or rebased the repository in (`workingBase`, `finishTicket`), a merge
    captures the review again and clears the approval when the branch moved after it, and the main Session reads the same committed
    diff as the panel through `ticket/<id>/diff`. `tests/merge.spec.ts`, `tests/review.spec.ts`, `tests/tools.spec.ts` and
    `tests/http.spec.ts` cover them.

14. **Conflict handback, chat dependencies and optional push.** A rebase that conflicts now raises `RebaseConflictError`
    (`src/app/review.ts`) instead of a bare `Error`, and `Runtime.rebaseTicket` resumes the Ticket with the conflicting files
    through `Tickets.resumeWithNote`/`Engine.resumeWithNote`, so its worker resolves the conflict in its own worktree without
    the person sending the work back. The note is delivered ahead of what waited for the Ticket, and a stopped, merged or
    cleaned Ticket, a paused Policy, one whose Mandate no longer holds, and a rebase git refuses to start keep the plain
    report. `orchestrator_ticket_dependency` records `blockedBy` from the DSH chat, the same dependency
    `POST tickets/:id/blockers` edits; both it and the route resolve a Ticket by id or display number, and the route answers
    `ticket_id` so the tool can read the card. `orchestrator_ticket_merge` takes `push`, which runs `pushWorkspace` after the
    merge is recorded and reports `pushed` or `pushError` rather than undoing the merge. `tests/merge.spec.ts`,
    `tests/chat-tools.spec.ts`, `tests/review.spec.ts` and `tests/http.spec.ts` cover them.
15. **Merge audit, review history and standing merges.** A merge records `via` (`chat`, `panel`, or `auto`), the `head`
    commit the target branch holds afterwards and, when a push was part of the request, its `push` outcome, so a failed
    push is no longer only a chat report; the archive's merge and review sections carry the same facts, and a separate push
    section records the remote's answer. Every review round is kept in `Ticket.reviews` with the commit it covered, where a
    resume or a rebase clears only `Ticket.reviewed`, the decision that gates merging. A note records the commit it was
    written on, and the panel marks it once the commits move past. `orchestrator_ticket_automerge` records a standing merge
    request (`Ticket.autoMerge`) that a pass carries out: `Runtime.runAutoMerge` merges through the same gates, retries with
    a growing wait, notifies the main Session of the first closed gate and of a merge or a give-up after eight attempts, and
    is cleared by the merge, by `orchestrator_ticket_automerge` with `cancel`, by `POST tickets/:id/automerge`, or by a
    person stopping the Ticket. `tests/merge.spec.ts`, `tests/core-engine.spec.ts`, `tests/chat-tools.spec.ts`,
    `tests/panel-execution.spec.tsx` and `tests/views.spec.ts` cover them.
16. **Undoing a merge, merging several Tickets, and the wider inbox.** A merge records the repository root it moved, so
    `Runtime.revertTicket` can add a reverting commit after the worktree was cleaned up: `revertWorkspace` reverts a merge
    commit against its first parent, aborts a conflicted revert without leaving it half-applied, and names a missing commit
    or a dirty or wrong branch; `Ticket.reverted` and the archive's **Reverted** section keep the reverting commit and the
    merge it undoes. `orchestrator_ticket_merge` takes `ticket_ids` for several Tickets, which merge in the order given and
    are each answered on their own, and `orchestrator_ticket_revert` undoes one from the chat; `POST tickets/<id>/revert`
    does the same from the panel. Panel notifications now cover `merged`, `reverted`, `review` (a merge that requires an
    approval) and `automerge` (a standing
    merge given up after its attempts), and each also reaches a local Source's webhook. `tests/review.spec.ts`,
    `tests/merge.spec.ts`, `tests/chat-tools.spec.ts`, `tests/runtime.spec.ts` and `tests/panel-execution.spec.tsx` cover
    them. The router prompt now says the main Session merges or undoes a merge only on the person's explicit ask, within
    its 1,400-character budget.
17. **Durable merge queue, merged-target check, push retry and wider desktop notices.** `src/app/merge-queue.ts` holds the
    Tickets a person asked to merge one after another in a KV record, so the queue survives a restart; a pass drains it
    (`Runtime.runMergeQueue`), merges each Ticket with the usual gates as an `auto` merge, and keeps merges, reverts and
    pushes one at a time in a repository (`Runtime.serialized`), reports that one result to the
    main Session, and takes the entry off even when it failed, while `orchestrator_merge_queue` adds or cancels entries and
    the ticket page shows a place and a way out. After a merge, `mergeOnce` runs the configured check on the target branch,
    records `Ticket.targetCheck`, and announces a failure as a `check` notification with the way to undo the merge. A push
    that failed is retried from the ticket page (`POST tickets/<id>/push`), which records the remote's answer and leaves a
    `push` notification. The desktop watcher now also announces the merge events in the inbox it cannot see in a ticket's
    state. `tests/merge.spec.ts`, `tests/chat-tools.spec.ts`, `tests/notify.spec.ts` and
    `tests/panel-execution.spec.tsx` cover them.
18. **Per-file review diff, a review worklist, a named reviewer and the queue on the page.** `GET tickets/<id>/diff` now
    returns `files`, one entry per `diff --git` block (`parseDiff` in `src/app/review.ts`: paths, status, added/removed
    counts, the patch), and the Ticket page lists them, opens one file at a time and keeps a browser-local **Viewed** mark
    per Ticket and commit. `TICKET_FILTERS` gains `review`: the ended Tickets that are not merged, discarded, cleaned or
    approved, which the panel shows as a **To review** worklist. `TicketReviewRound.by` records the reviewer's name, which
    the runtime fills with the deployment's operator label and the page shows in the review history. The merge queue has its
    own panel section (`GET merge-queue`, `POST merge-queue/pause`) with the order, a pause and each entry's way out, and a
    check that fails on a merged target now pauses the queue instead of letting the next Ticket merge into a red branch.
    `tests/review.spec.ts`, `tests/views.spec.ts`, `tests/merge.spec.ts`, `tests/core-engine.spec.ts` and
    `tests/panel-execution.spec.tsx` cover them.
19. **Whole-merge revert, a checked push target and fewer repeated checks.** `mergeWorkspace` records the target commit it
    moved from (`TicketMerge.base`), and `revertWorkspace` reverts `base..head` for a fast-forward merge, since undoing only
    the last commit left the rest of the branch's work on the target; `pushWorkspace` refuses to push when the repository is
    on another branch than the merge moved. `mergeOnce` skips the check on the merged target when a fast-forward merge left
    exactly the tree the gate's check covered, reports tracked changes a target check left behind, and an automatic attempt
    reuses a failure recorded within ten minutes for the same ending. `rebaseTicket` fingerprints the ticket's own patch
    with `patchFingerprint` before and after, so a rebase that moved the same changes onto a newer commit keeps the
    approval and names the new commit; `Tickets.review` keeps the history's rounds as copies for that. `tests/review.spec.ts`
    and `tests/merge.spec.ts` cover them.
20. **Changed-since-review diffs, named checks and kept merge failures.** `GET tickets/<id>/diff?since=<commit>` returns
    the diff from a reviewed commit (`Runtime.ticketDiff(id, since)`), which the ticket page offers as **Changed since the
    review**; the browser keeps its viewed marks per diff. `executor.check` holds one command per line, each optionally
    `name: command`; `parseChecks` reads them and `workspaceChecks` runs each in order, recording `Ticket.checkRuns` beside
    the combined `Ticket.checks` that the merge gate reads, so a failure names its check on the page and in the
    notification. A merge attempt that failed keeps `Ticket.mergeError` until a merge succeeds, and the page shows it, so a
    chat that has scrolled away is no longer the only record. `tests/check.spec.ts`, `tests/merge.spec.ts` and
    `tests/panel-execution.spec.tsx` cover them.
21. **Retryable queue entries, range notes and a re-mergeable revert.** A queue entry whose merge failed keeps its place
    with `error` (removed only by `dequeueMerges` or replaced by a re-queue), the drain takes `nextQueuedMerge` rather than
    the head, and `retryMerges` clears the failure from the chat tool or `POST merge-queue/retry`. `TicketNote.endLine`
    lets a review note cover a range, checked in `Tickets.addNote` and shown with the notes sent to the worker.
    `Runtime.revertTicket` now deletes `merged` after recording the revert, so a corrected Ticket can merge again; the page
    shows the revert only while nothing merged after it, and a record that still holds both (written before that change) is
    refused a second revert. Re-queueing a Ticket replaces its entry, which clears the failure, and a failed entry whose
    Ticket was merged, discarded or cleaned elsewhere is dropped while an open one keeps waiting. The notes route keeps its
    `UserError` code, so the panel words `invalidNoteRange` in the interface language. `tests/merge.spec.ts`,
    `tests/core-engine.spec.ts`, `tests/chat-tools.spec.ts`, `tests/http.spec.ts` and `tests/panel-execution.spec.tsx` cover
    them.
22. **A chat status report, a standing request that waits, and a queue entry retried on its own.**
    `orchestrator_merge_queue` with no `ticket_ids` reports the queue and the ended Tickets still waiting for a merge or a
    person's decision (`Runtime.pendingMerges`), each with the gate it waits on, so the main Session answers "what is left"
    without the panel. A standing merge request checks the gates another Ticket or the person opens before merging
    (`Runtime.mergeGate`), and records such a wait without adding to the attempts that end the request
    (`Tickets.autoMergeBlocked(..., counts)`), so a dependency that takes an hour no longer cancels it; a gate that needs new
    work still counts and still ends after eight attempts, and so does a dependency that was discarded, which can never merge. A failed queue entry records the gate it failed on
    (`MergeFailureCode`), and a drain retries it once that gate opens (`recoverableMerges`), such as a dependency that merged
    or a review that was approved, while the page says so. `tests/merge.spec.ts`, `tests/chat-tools.spec.ts` and
    `tests/panel-execution.spec.tsx` cover them.
23. **Pushing what a merge or a revert moved, and a comment on a diff line.** A merge made from the panel takes `push`
    (the ticket page's **Push after merging**), and `Runtime.pushTicket` completes a merge or a revert that was never pushed
    or whose push failed: `TicketRevert` keeps `root` and `push`, so `POST tickets/<id>/push` and the page's **Push** work
    after the worktree is gone. `Runtime.revertTicket` pushes the reverting commit when asked and records a failed push
    without undoing the revert, `orchestrator_ticket_revert` takes `push` and records `via: chat` like the other tools, and
    the archive keeps the push section either way. The review diff is drawn line by line (`src/client/diff.ts`): each line of
    the file after the change offers a comment that fills the note's file and line, and existing notes render under the line
    they anchor on, while a removed line has none. `patchLines` treats `---`/`+++` as file headers only before the first hunk,
    so a changed line whose content starts with `--` or `++` keeps its line, and a push records its answer on the merge
    timestamp or revert commit it acted on. `tests/merge.spec.ts`, `tests/chat-tools.spec.ts`, `tests/views.spec.ts`,
    `tests/panel-execution.spec.tsx`, `tests/review.spec.ts` and `tests/diff-lines.spec.ts` cover them.

24. **Review and check hand-back from the chat, and note freshness per line.** `orchestrator_ticket_note` takes `review`
    and `check` in addition to `text`; the runtime hands the unsent open notes or the failing check's output to the worker
    as one note and resumes an ended Ticket with `resumeWithNote`, marking the notes `sent` so the same note is not sent
    twice (a reply or a reopen clears it). `POST tickets/<id>/handback` and the ticket page's **Send notes to the Executor**
    and **Hand the failure to the worker** use the same path, and **Resolve all** resolves every open note. `ticket/<id>`
    now carries the review summary, the notes with their state, the check and its output, the per-check results and the
    merge error; `ticket/<id>/notes` reads the notes whole, and the diff resource's header summarizes each changed file.
    `remapNoteAnchors` diffs a note's commit to the review head with `--unified=0`, moves the note's line and range with the
    code, and marks only the notes whose own lines changed, so the page no longer marks every note whenever the branch
    moves. `tests/core-engine.spec.ts`,
    `tests/runtime.spec.ts`, `tests/chat-tools.spec.ts`, `tests/tools.spec.ts`, `tests/review.spec.ts`,
    `tests/cards.spec.ts` and `tests/panel-execution.spec.tsx` cover them.

25. **Note anchors that follow the code, start dependencies, and merge messages.** `remapNoteAnchors` maps a note's old
    line and range through the diff hunks to the current head, so the panel anchors it on the line the code now occupies;
    a hunk that replaces or deletes the covered lines marks the note **Changes moved** and keeps it out of the inline diff.
    `remapNoteAnchors` reads the whole diff rather than only the notes' paths, so a rename is seen; the panel draws a note
    inline only while its commit is the current review head. `Ticket.startAfter` records a dependency that holds the first
    Assignment: `orchestrator_ticket_dependency` and the ticket page's **Wait before starting** checkbox set it, the
    Executor does not launch while a blocker is unmerged, and the merge that lands the last blocker starts the waiting
    Assignment; a start dependency is refused once the Ticket started or ended, and a discarded blocker is marked
    **Discarded**. `mergeWorkspace` takes a message, and a squash or merge commit carries the Ticket's title, the worker's
    report summary, and the Ticket number. `tests/core-engine.spec.ts`, `tests/runtime.spec.ts`, `tests/merge.spec.ts`,
    `tests/review.spec.ts` and `tests/panel-execution.spec.tsx` cover them.

26. **Stopping, approving and rechecking a Ticket from the chat.** `orchestrator_ticket_abandon` stops a live
    Ticket through `Tickets.stop`, which ends its Assignment and withdraws a standing merge request, removes the Ticket
    from the merge queue, and with `discard` removes the ended Ticket's worktree and branch through `discardWorkspace`. `orchestrator_ticket_review`
    records an approval through `reviewTicket` with origin `chat`, which is what the merge gate waits for,
    or resolves every open note through `resolveAllNotes`, which is what an open note blocks the merge on.
    `orchestrator_ticket_check` reruns the configured checks through `checkTicket`, so a flaky failure no longer needs
    a new Assignment or the ticket page. A stopped Ticket cannot be queued or given a standing merge request; an
    explicit merge still runs, because a person's stop withdraws the standing requests, not the work. The three tools resolve an id or a display number such as `T-0007` through
    `Runtime.ticketId`; `pendingMerges` now carries `ended.outcome`, so a stopped or failed Ticket is not read as
    ready to merge. `tests/chat-tools.spec.ts` covers the tools, the reference resolution and the waiting list; the
    orchestrator model-surface budget moved from 64,700 to 65,500 after trimming existing descriptions, measured
    65,390 characters.

27. **Anchored notes, rejections, and the merge aftermath from the chat.** `orchestrator_ticket_note` takes `file` with
    optional `line` and `end_line` and records a review note of up to 2,000 characters through `Engine.addNote` instead of
    sending a message, so a comment made in the chat appears on the diff and blocks the merge like one made on the page; a
    message without `file` keeps the 100-word limit, and `review` still hands the unsent notes over.
    `orchestrator_ticket_review` takes `changes` and `note`, recording a `changes-requested` decision that blocks merging
    until a later approval, and `orchestrator_ticket_finish` retries a failed push through `pushTicket` or removes a merged
    worktree through `cleanupTicket`. `orchestrator_merge_queue` takes `paused`, so a queue paused by a failed target check
    can be released from the chat. The review, push and cleanup records name `chat` as their interface and reach the
    archive. `tests/chat-tools.spec.ts` covers them; the orchestrator model-surface budget moved from 65,500 to 67,500 for
    the new tool and options.

28. **Removal of the GitHub Source and account integration.** The vendored copy no longer contains `src/sources/github*.ts`,
    the GitHub skill, the GitHub account and repository setup, the pull-request binding and its CI gate, or the GitHub
    prompt text and UI. `stateView.accounts` has only `feishu`; `orchestrator_report` has no `pr_number`; `orchestrator_eval_read`
    reads only Thread context; `orchestrator_read` exposes the Feishu originals item 31 describes and no `github/` resources;
    and the merge gate is local: an approval of the current review head, open notes, configured checks, dependencies, target
    containment, rebase, queue and the post-merge target check. No startup cleanup handles GitHub records:
    a database written by a GitHub-enabled build is not cleaned, so start with a new state directory if its old records
    must not remain. The plugin locale metadata no longer names GitHub. The worker environment still keeps `gh`
    unavailable and clears `GH_TOKEN`/`GITHUB_TOKEN`, so a worker cannot reach the operator's GitHub credentials.
    `tests/local.spec.ts`, `tests/deployment.spec.ts`, `tests/tools.spec.ts` and
    `tests/merge.spec.ts` cover the local behavior.

29. **Feishu intake through dsh-im.** The Feishu Source is now `src/sources/feishu-im.ts`, exported as `./feishu-watch`.
    It consumes `ctx.dshIm`'s exclusive text consumer after the operator turns on **交给 Superagent** in a dsh-im Feishu
    bot's settings; `src/sources/dsh-im.ts` types that service; the watcher polls `inboundStatus` and calls `describeBot` only when registering. It stops using the separate `lark-cli` bot, app secret,
    `FeishuBot` setup and `dsh-superagent-feishu` opt-in: the Source is mounted by default and stays idle until the
    handoff. Replies go through `replyChecked` and context through `historyChecked`; item 30 adds history recovery,
    images, bot-authored messages, member sync and original-message links on top of dsh-im's native reads, so no
    `lark-cli` resource read is involved. dsh-im owns the switch and the
    `superagent`/`superagentActive` status; turning it off releases the consumer and restores normal IM chat. Each
    Trigger records its source `botId` so a later Source bot change cannot route an old ticket through the new bot, and
    `describeBot` carries the Feishu/Lark domain for chat links. The watcher polls the cheap `inboundStatus`; `describeBot`
    runs only when registering. The legacy lark-cli Source, its setup probe, `Commands.lark` and the worker's
    `lark-cli` identity are removed (item 31); the worker shim stays and fails, so no worker reaches Feishu outside the
    orchestrator tools.
    `tests/feishu-im.spec.ts` covers the mapping, scope, policy, replies, history, the `feishu-im/` resource and consumer registration; dsh-im's
    `test/bot-general-settings.test.mjs` and `test/channels/feishu/multi-bot-controller.test.mjs` cover the switch.

30. **Feishu recovery and content through dsh-im.** `src/sources/feishu-im-loops.ts` reads each configured chat and each
    known direct chat from a stored cursor every 60 seconds, recovering the replies of the Topics those chats show
    (Feishu returns only the message a Topic was opened on in chat history) and polling subscribed threads, so messages
    missed while superagent or the Host restarted are recovered; re-received messages deduplicate on their Trigger id.
    Pages are dsh-im's largest (50) up to 2 000 messages per chat per round, so a long outage catches up in a few
    rounds; a Topic a subscribed Thread still polls is skipped there, and one quiet for the polling horizon is forgotten.
    Topics are read least-recently-read first so none starves, each keeps a read watermark and resumes from the message it
    last delivered, and a read that stopped on its budget or failed keeps the window it did not finish, so a cap, a
    failure or the round's five-minute time budget never skips replies. A Topic's thread is keyed by the message that
    opened it — Feishu gives that message a `thread_id` and no `root_id`, while its replies name it as their root — and a
    recovered reply keeps the route dsh-im reported, because dsh-im refuses a read or reply whose route does not match.
    A standalone image Feishu leaves in the chat container has neither id, so each image would otherwise open its own
    Thread; consecutive standalone images from one sender within `imageGroupWindowMs` take the first image as their
    Thread root (`KV.feishu.imageGroups`), and a non-image message from that sender ends the run. Grouping changes only
    the Thread key, never the reply route, so dsh-im's anchor check still resolves every message. A Topic's own history is read oldest-first through `threadHistoryChecked` (`historyChecked` on an older
    dsh-im), so the message that opened it anchors the first page an assessment window reads. `imTrigger`
    substitutes mention names, marks bot senders non-human, and records `messageType`/`images`; `readFeishuImImage`
    downloads an image through `resourceChecked` and commits it as a model-visible attachment. Policy regains `bots` and
    `syncChat` (`chatMembersChecked`), `sourceLink` resolves the message's own AppLink through `messageChecked` with the
    `feishu-im/` resource as fallback, and `sendFeishuIm` passes the receipt id as Feishu's `uuid`, so the outbox can retry
    an ambiguous (`reply-result-unknown`) send and Feishu deduplicates it instead of producing a second reply. Replies
    render as rich-text cards in the source message's topic (`format: 'markdown'`, `replyInThread: true`), and a
    bot-authored source can be answered because dsh-im accepts bot senders on the retained route. A `/stop` a person writes, speaks or sends as rich text is a control
    message, matched on the whole message (a voice message on its transcript): the Source ends the live Ticket following that Thread, under the same Policy gate that admits a message
    there, and answers with the Ticket it stopped or says that nothing was running; a sender the Policy does not admit
    falls through as an ordinary message. `root`, `parent` and `message` context reads the
    message by id through `messageChecked({ messageId })` instead of searching the nearby window, so a distant parent still
    resolves, and `around` reads the chat around a message even when it sits in a Thread, reporting that window's bounds
    and paging back through older messages one provider page per call until dsh-im's 500-record side limit, so a long
    discussion before the Trigger is reachable; a `thread` read of a message
    Feishu placed in no Topic is the surrounding chat and reports `chat_neighbours`; a `/root` or `/parent` read reports
    `deleted` when that related message was recalled, and a `/message`, `/root`, `/parent` or `/around` read of a Trigger
    whose own message was recalled answers `unavailable`, because dsh-im's route check refuses a route to a recalled
    message, while a `/thread` read of a message inside a Topic lists it by thread id without that check and still reads,
    showing the recalled message in place; a window keeps the Source's own
    answers (`includeSelf`) and a recalled message's place as a bodiless `deleted` entry (`includeDeleted`), while a
    backfill asks for neither; events carry `appLink`, the
    Trigger keeps it as `url`, and so do context messages, and the
    page body an assessment reads carries the mapped messages instead of dsh-im's event records and account fingerprint,
    and the initial window's payload carries the `status` the read reported, so a fallback window is not read as an
    empty discussion.
    An image of any message those reads return is downloaded from
    that message (`resourceChecked({ messageId })`, validated against the retained route), not only from the Trigger's own
    message. The live path describes each Thread with its chat name and chat link, `linkTimeoutMs` bounds link resolution,
    and `DSH_SUPERAGENT_FEISHU_BOT` names the bot once its account is cached. The first backfill round for a chat records
    its position instead of replaying the conversation dsh-im handled before the handoff. The backfill loop merges the chats
    the bot joined (`chatListChecked`) and dsh-im's group target names into the stored label map every round, and
    `refreshLabels` persists what it reads, so the chat picker offers every joined chat. A Thread without a topic learns it
    from its root message once per activity, and the lookup is remembered in `KV.feishu.topic` so a topic-less Thread costs
    one read, not one per round. The bot owner's own access policy still gates a handed-over message, and dsh-im's group
    archive keeps recording the groups it receives, so the bot's own settings are not bypassed by the handoff; a message
    that policy refuses never reaches the Source (it is logged as a warning, never answered), while the Policy still decides
    what an admitted message may become. A bot or app has no user id for that list, so the Policy's bot list decides its
    messages instead. A bot migrated from an older version keeps an empty allowlist, which admits only
    its owner until its access mode is switched to all users or the team is listed. The
    backfill asks dsh-im for messages it has not handled yet (`excludeHandled`), so a
    takeover does not answer again what the bot answered while it was not handed over. dsh-im never hands the bot its own
    replies back as recovered messages, expands a merged
    forward into its sub-messages, transcribes a voice message with the bot's voice capability when that is on (so the
    Source reads what was said rather than a placeholder, and the audio resource stays readable as a file), and cuts a
    body over 16 000 characters with a marker instead of dropping it, so the Source receives the forward's contents and
    no self-authored Triggers. An assessment reads any image of the Thread back as an attachment and any file, voice message, or video back as a saved path (`files`/`file` on `ThreadContext`, resource `file` in `orchestrator_eval_read`), because no provider accepts those bytes natively; a message whose handling fails stays in the `feishu` health entry for ten minutes, since dsh-im only logs the rejection. The deployment view names the dsh-im bot the Source is bound to (its `botId` and stored label), and the Source card shows that name under its bot field. A failing attempt backs off from one second to one minute (`consumerRetry` in `poll.ts`),
    measured from the attempt itself so a long wait does not reset it, and the known states report health codes the panel
    localizes instead of raw English details. The Source declares the `history` health entry. `tests/feishu-im.spec.ts`
    covers mention rendering, idempotent replies, attachment reads, a failed message kept in health, backfill and policy sync.

31. **Removal of the legacy lark-cli Feishu Source.** The vendored copy no longer contains `src/sources/feishu.ts`,
    `feishu-loops.ts`, `feishu-read.ts`, `feishu-trigger.ts`, `feishu-channel.ts` or `feishu-image.ts`: the dsh-im-backed
    Source is the only Feishu intake, in `feishu-im.ts` and `feishu-im-loops.ts`, with `feishu-shared.ts` holding what the
    app shares (`SOURCE`, `feishuTriggerId`, `withMentionNames`, `feishuChatLink`, `admissionImageKeys`,
    `admissionFileKeys`). The lark-cli credential path is gone with the Source: `deployment.feishu`, `resolveFeishuBot`,
    `SETUP_FIELDS`, `setupChanged`, `Setup.checkAccounts`, `Runtime.feishuProblem`, `Commands.lark`, `readAdmissionImage`,
    `validItems`/`Tally`, the `panelOnlyAccounts` refusal and the `feishu/<trigger id>/…` context resource. `Deployment`
    is the machine settings alone; `GET state` and `scripts/dsh-superagent status` carry `setup.problem` only;
    `accounts.feishu` names the dsh-im bot the Source is bound to; a settings save restarts dsh-superagent only while
    setup waits. A Trigger recorded before the removal keeps its text but resolves to no link; its original message and
    context read as `unavailable`, and its replies settle as `channelGone`, because no reply route for it was retained.
    The worker's `lark-cli` shim stays and fails with that reason, so a worker reaches Feishu only through the
    orchestrator tools. `tests/feishu-read.spec.ts` is gone,
    `tests/sources.spec.ts` keeps only the Source-context coverage, and the fixtures build Triggers through `imTrigger`
    over a fake dsh-im service.

32. **Removal of the pre-release schema 10 migration.** `src/app/migration.ts` and `tests/migration.spec.ts` are gone.
    The app was vendored at schema 11, so the one-time conversion from schema 10 never had a database here to convert.
    `SCHEMA_VERSION` now sits in `src/app/store.ts` beside the only check it serves: a database recording a higher version
    fails with `Unsupported orchestrator database version`, one recording a lower version says it predates schema 11 and asks
    for a new state directory, and opening a database of this version only creates the tables and any column this build adds.
    The migration took `migrateSettings`, `basisOf`, `ticketOf`, `withoutCopies`, `reasonsOf`, the `KV.queues` family
    (`relay-queue`, `subscription-results`, `prompt-notification`, `settings-notification`), the three Feishu backfills
    (direct-chat flags, thread links, pending assessments), and the `historySource.*-migration` labels with it.
    `tests/store.spec.ts` covers the refusal of an older database; the kv spelling check no longer exempts a migration module.
    `src/app/repair.ts` keeps its idempotent Feishu Topic re-key, because a schema 11 database can still hold the Threads it
    rewrites.

33. **A worktree per Ticket without a prepare command.** `src/installed.ts` finds the git working tree containing this
    installation, and `src/index.ts` passes it to `machineOf` as `Machine.repository` (`src/deployment.ts`). When neither
    the project row nor the Execution settings set a prepare command, `DshExecutor.prepareWorktree`
    (`src/executor/dsh.ts`) runs `git worktree add` for the Ticket at `$DSH_SUPERAGENT_DIR`, on branch `agent/<name>`
    from the branch the repository's main working tree checks out; a checkout on a detached HEAD, or a refused worktree,
    fails the Ticket with the repository named. An installation outside every git repository keeps the earlier empty
    directory. The tests are `tests/installed.spec.ts`, the three worktree cases in `tests/runtime.spec.ts`, and `tests/deployment.spec.ts`.
    `docs/003-execution.md`, `docs/005-panel.md`, `docs/006-deployment.md`, `README.md`, `SETUP.md` and the Execution
    settings hint (`src/client/locales.ts`) describe the default.

34. **A repository path instead of a prepare command for another repository.** `ExecutorConfigSchema.repository`
    (`src/policy.ts`) and a project row's `repository` (`src/sources/local.ts`) name the git working tree a Ticket's
    worktree comes from, as an absolute path inside any checkout; empty falls back to the other setting and then to
    `Machine.repository`. `ticketExecution` records the choice on `Execution.repository` at acceptance, and
    `DshExecutor.prepareWorktree` resolves it with `installedRepository` before branching `agent/<name>` from the
    repository's main working tree, so switching repositories no longer needs a prepare command. A configured path outside
    every git working tree fails the Ticket with that path and both fixes named. The panel adds the field to the Execution
    settings and the project rows (`src/client/execution.tsx`, `src/client/locales.ts`), the settings view reports the
    installation repository (`src/app/views/settings.ts`), and the settings history and environment fingerprint include the
    new field (`src/app/settings-history.ts`, `src/app/settings.ts`). `tests/runtime.spec.ts`, `tests/local.spec.ts`,
    `tests/panel-settings.spec.tsx` and `tests/views.spec.ts` cover it; `docs/003-execution.md`, `docs/005-panel.md`,
    `docs/006-deployment.md`, `docs/007-architecture.md`, `README.md` and `SETUP.md` describe it.

35. **Main Session recovery after deletion.** `src/app/sessions.ts` recreates the main Session under its recorded id when a delivery finds it missing: both the `relay` handler (`prompt`) and the `notice` handler (`inject`) resolve through one shared, in-flight `ensureMaster()` attempt, so concurrent Feishu messages or queued notices create one Session under the `dsh-superagent-router` preset. Recovery restores the durable sidebar workspace group through `onMasterReady` (`src/app/runtime.ts`), and an id reclaimed while DSH is still deleting the old Session is detected through the `sessionId` `create` returns: the minted blank Session is removed and the delivery retries. A notice whose Session stays unavailable reschedules on a short backoff before it becomes a reported effect failure. `tests/runtime.spec.ts` covers recreation, concurrency, notice delivery, workspace-group restoration, minted-id cleanup and the health transition; `docs/007-architecture.md`, `docs/001-domain.md` and `README.md` describe the behavior.

36. **Retrospective environment Tickets.** A handoff manifest takes an optional root `source: spec | retro`; a `retro` manifest restates a retrospective's environment entries (AGENTS.md, an automated check, a coding standard, a navigation pointer) and imports through the same plan, Tickets, dependency gates, dispatch and review gate, with no bypass for environment changes. Every newly imported Ticket records `handoff.source`, the panel marks a retro entry on its row and page, and `GET tickets?source=retro` filters handoff entries by source. `tests/handoff.spec.ts` covers parsing and source refusal, `tests/handoff-import.spec.ts` the one-source-per-feature refusal, and `tests/retro.spec.ts` a committed real retro manifest imported as four environment Tickets, the dependency start gate, the source filter and the review gate; `docs/001`–`003`, `docs/006` and `docs/007` describe the behavior.

37. **Design requests and design sessions.** A person's `设计：` message in the main Session, or a Feishu message whose
   recorded question starts that way, opens a design Ticket without an assessor. The Ticket's Executor Session is its
   design session and reads `runtime/design` and `runtime/design-work` in place of the worker role and work
   (`prompts/design.md`, `prompts/design-work.md`); the shared prompt's worker line says "Workers own their investigation",
   so it covers design work as well. A question is an ordinary Attention, and the person's answer returns as a follow-up;
   `src/core/tickets.ts` clears an open question when a person's message arrives and withdraws an unsent one when the
   Ticket ends, and `src/core/design.ts` derives `design.phase` from the Ticket stage. The panel's Full prompt preview
   offers the design session and lists the two new parts. This one entry covers slices 1 and 2: a sync must re-apply the
   two prompt files, the `runtime/design`/`runtime/design-work` keys, `Attention.at` and the question lifecycle, the
   `design` field and phase, the design Ticket intake, the locale labels, and `tests/design-intake.spec.ts`,
   `tests/core-engine.spec.ts`, `tests/cards.spec.ts`, `tests/model-surface.spec.ts`, `tests/fixtures/host.ts` and
   `tests/fixtures/panel-server.ts`; `docs/001`, `docs/003`, `docs/004`, `docs/005`, `docs/006`, `docs/007` and
   `GLOSSARY.md` describe it.

38. **Design interview artifacts.** A design session's work ends at the confirmed spec, and the interview's results land
    in the repository rather than only in its transcript: a first-seen domain term goes into `GLOSSARY.md` with a
    definition only, no behavior rule, requirement or implementation detail, a decision that is hard to reverse and
    came with a real trade-off becomes an ADR triplet under `.agents/notes/implemented/process/` following
    `.agents/notes/README.md` and the pairing contract (`docs/adr/` stays retired),
    and the confirmed spec goes to `docs/specs/<feature>/spec.md` with the eng-to-spec sections (Problem Statement,
    Solution, User Stories, Implementation Decisions, Testing Decisions, Out of Scope, Further Notes). The session
    submits each artifact as structured content and the host writes and commits it when it settles, so an abandoned
    interview keeps what it produced, and the spec adds nothing the interview did not establish; slice 3 ends at the
    confirmed spec and starts no slicing (slice 4 below adds it, and slice 5 reworks submission and commits).
    `prompts/design-work.md` carries the contract; `tests/cards.spec.ts` checks its terms and
    `tests/design-intake.spec.ts` checks the composed design prompt. `docs/001`, `docs/002`, `docs/003`, `docs/004`,
    `docs/006`, `docs/007` and `GLOSSARY.md` describe it.

39. **Design slicing and the handoff manifest.** After the confirmed spec, the design session proposes vertical slices, each
    independently verifiable and carrying its blocking edge and acceptance points, gives the whole proposal to the person
    through the ordinary Attention path, and submits `docs/specs/<feature>/superagent.yml` only after the person confirms
    the granularity. A proposal longer than the 1,000-character `human_action` question is presented in labeled parts,
    every acceptance point shown, and a separate final question then confirms the whole proposal; an answer to any part
    is never the whole confirmation, even when it says confirm, and that round accepts only confirmation or adjustment;
    nothing is truncated to fit. A request to change the granularity revises the proposal
    first, so the manifest follows the confirmed proposal; before that confirmation no manifest exists, and an abandoned
    design keeps the proposal it already gave. `prompts/design-work.md` carries the contract: the proposal before the
    confirmation, the segmented fallback and final confirmation, the new stop point, the manifest path, exactly `feature` and
    `tickets` with the five ticket fields, the host-derived `spec` path under `docs/specs/<feature>/`,
    unique kebab-case keys and worktree names, blockers first, and acceptance points as verifiable outcomes rather than
    implementation steps or restated design decisions; the session submits it and the host writes and commits it. `prompts/design.md` and the design-session assignment name the
    slices and the manifest.
    `tests/cards.spec.ts` checks the terms and `tests/design-intake.spec.ts` the composed design prompt; `docs/001`,
    `docs/002`, `docs/003`, `docs/004`, `docs/006`, `docs/007` and `GLOSSARY.md` describe the behavior.

40. **Host-written design artifacts and their handoff.** The design session no longer writes files or runs git: its
    Session keeps only the profile's read-only tools plus `orchestrator_design_submit`, and `src/app/design-artifacts.ts`
    validates one complete submission, renders it at a fixed repository path and commits exactly those files, restoring
    the previous content when git refuses. It covers the spec, first-seen glossary entries, the ADR triplet (including
    the pairing record) and the handoff manifest, and refuses an incomplete section, a duplicate glossary term, a
    one-language ADR or an empty manifest acceptance before anything is written. `src/app/design-handoff.ts` derives the
    manifest's slice count and frontier, which the host states when a ready design report carries the manifest it wrote;
    a design Ticket cannot complete without one. The requester's exact whole-message `合并`, written in the Thread that
    asked for the design, is the only design merge path (a fast-forward after a rebase when the target moved, with no
    implementation review or branch-scope check) and the exact `按清单做` imports the landed manifest and starts the
    frontier; the ordinary merge and import tools refuse a design Ticket and its manifest, and the ordinary merge waits
    for a design merge of the same reply. `src/app/runtime.ts`,
    `src/app/sessions.ts`, `src/app/tools/executor.ts`, `src/app/design.ts`, `src/app/source-context.ts`,
    `src/sources/{host,feishu-im}.ts`, `src/core/{design,model,index}.ts`, `src/executor/dsh.ts`, `prompts/design.md`,
    `prompts/design-work.md` and `prompts/orchestrator.md` carry the change. `tests/design-artifacts.spec.ts` covers the
    writer and its negative cases, `tests/design-handoff.spec.ts` the real-git handoff, the exact replies, the ordinary
    refusals and a real tool-registry restriction, and `tests/design-intake.spec.ts`/`tests/cards.spec.ts`/
    `tests/model-surface.spec.ts` the prompt and tool surfaces. `docs/001`, `docs/002`, `docs/003`, `docs/004`, `docs/006`,
    `docs/007`, `GLOSSARY.md` and `evidence/design-host-writes-evidence.md` describe it.

41. **Design chain dogfood against `docs/006`.** `tests/design-e2e.spec.ts` walks the design flow described in
    `docs/006-deployment.md` in a `git clone --shared` copy of this checkout and a temporary state directory, and writes
    `evidence/design-e2e/design-e2e.md` with `state.json` beside it. It covers both colon widths, leading whitespace, a
    Feishu mention without a space, and the panel form staying an implementation request (accepted as a Ticket by the
    main Session's route); the read-only design tool surface in the fixture view and DSH's real registry; refusals for an
    empty section, a path-shaped feature, a manifest before the spec, a one-language ADR and a glossary entry missing a
    field, each asserting no file and no commit; the interview answered through both the `orchestrator_answer` relay and
    the Ticket's panel reply box; host-written and committed glossary, ADR triplet and spec; a proposal over the
    1,000-character question limit shown in two labeled parts with a separate final question and no manifest at any
    pre-confirmation checkpoint; a manifest submission carrying only `feature` and `tickets`, with a session-chosen `spec`
    refused and the host-derived YAML compared field by field with the importer; the host-derived conclusion; the exact
    `合并` and `按清单做` replies with decoy wording, another person's real Feishu event, an import before the merge, and the
    ordinary merge and import refusing the design Ticket and its manifest; two independent roots where the dispatch starts
    exactly one; the design branch merged into the clone's `main` with its archive record and Tickets imported with both
    dependency gates and the frontier started; and the repository pairing gate run on the landed documents. The record
    samples the shared checkout before and after the isolated run and, after writing the record itself, proves its only
    added paths are the record files. The host-written spec stays single-language; `docs/003` owns that limit.

42. **Design phase skills and their recorded loads.** A design session no longer carries a second copy of the
    grill → spec → tickets contract. `orchestrator_design_skill` loads one phase's engineering workflow skill from the
    Session's own catalog each time: `eng-grilling` and `eng-domain-modeling` for the interview, `eng-to-spec` for the
    spec and `eng-to-tickets` for slicing. The loaded text governs how the session asks, writes and slices; the prompts
    keep only the host-enforced stop points, submission fields, fixed paths and prohibitions. The host records every
    loaded name with its provider, source, upstream or path in `design.skillLoads`; `ticket/<id>/result`, the Ticket
    card and a panel section list them by phase. A missing skill, a same-name personal copy that won the name, or an
    unreadable body stops the phase; a failed load also clears that phase's earlier `skillLoads`, so an earlier success
    cannot keep authorizing submissions after the catalog changed. For a copy the host records when it asked and the
    exact reply that allows it; the copy loads only after that reply arrives from the design requester as a
    person-originated Input that did not reach the Ticket only for context, with a local relay accepted only as the
    documented unverified exemption, and the load records the requester and that route. The model holds no permission
    flag, so it cannot allow its own copy. A submission is refused until its phase's skills loaded, and a progress
    question needs the interview skills. `eng-to-spec` and `eng-to-tickets` are
    user-only in the general catalog; this tool is a host path offered only on a design Session, only for the four named
    skills, and it records every load, so it is not a model-invocation bypass. The vendored `eng-*` bodies are unchanged.
    A Feishu answer is the requester's own Thread message; for a local design a panel reply is the requester's
    own human follow-up, while an answer relayed through the main Session's `orchestrator_answer` is marked `unverified`
    rather than `human`, recorded as a local relay, and cannot prove the person typed it; the gate accepts it only as the
    documented exemption. The copy loads only after the reply, the Source's text after its mentions, trimmed, equals the
    recorded phrase; leading mentions need no separating whitespace and the longest key wins; a refusal or a quoted
    question does not. `src/app/design-skills.ts`, `src/app/runtime.ts`, `src/app/tools/executor.ts`, `src/app/cards.ts`,
    `src/app/resources.ts`, `src/core/model.ts`, `src/client/ticket.tsx`, `src/client/locales.ts`, `prompts/design.md` and
    `prompts/design-work.md` carry the change; `tests/design-skills.spec.ts` covers resolution and the gate,
    `tests/design-handoff.spec.ts` the missing, shadowed, refusal, quoted-question and requester-answer paths,
    `tests/local.spec.ts` the unverified relay marker, and `tests/design-e2e.spec.ts` the whole chain with the shipped skill text. `docs/003`, `docs/004` and `docs/007` describe it.

43. **DSH 0.2.3-alpha.3 API adaptation.** The sync moved this package onto the repository's React 19 line and the
    native tool registry: `package.json` declares `react` and `react-dom` at `^19.3.1` with `@types/react` and
    `@types/react-dom` at `~19.3.0`; `src/client/text.ts` imports `Translate` from
    `@deepseek-ai/dsh-client-ui-slots/client`; and `tests/design-e2e.spec.ts` and `tests/design-handoff.spec.ts` mount
    `@deepseek-ai/dsh-tool-registry-native` beside `ToolRuntime` because tool registration and restriction moved into
    that registry. `package.json`, `src/client/text.ts` and the two tests carry the change.

44. **Design drill isolation sampling after the post-sync audit.** `tests/design-e2e.spec.ts` samples the shared
    checkout with `git status --porcelain -uall`, so a record directory that did not exist before the run is compared
    file by file instead of as one untracked path. The post-sync audit added this; a re-sync must keep it.
45. **Design intake in a forked orchestration conversation, and its receipt.** `DesignIntake` recognizes the `设计：` prefix in
    any Session carrying the orchestrator hint (`Runtime.orchestrates`), not only the recorded main Session, because a person
    can fork the main Session and keep writing there; it answers the conversation it read with a `design_recorded` receipt
    through `Sessions.injectInto`, and a failure with `design_intake_error`, where earlier only the main Session heard about a
    failure. `src/app/design.ts`, `src/app/sessions.ts`, `src/app/runtime.ts`; a re-sync must keep it.
46. **Main Session directory control.** The panel's **Execution → Main Session directory** moves the orchestrator Session
    through DSH's working-directory service, which the model has no tool for. The choice is the `workspace` settings block
    (`WorkspaceConfigSchema`), so the configuration history carries its revisions; `Runtime.orchestratorDirectory()` reports
    the live value and a vanished choice as a fallback, `Runtime.setOrchestratorDirectory()` validates and applies it,
    `POST orchestrator/directory` carries it to the panel, and a recreated main Session is created in the recorded
    directory (`src/app/runtime.ts`, `src/client/execution.tsx`). The same picker also fills **Directory root** and
    **Repository**, which stay ordinary draft values saved with the executor block, and `src/client/directory-browser.tsx`
    supplies an in-panel browser for deployments whose composed picker serves the browse primitives rather than an OS chooser. The plugin injects `workingDirectory`;
    keep that row in the base profile when re-syncing.
47. **A Ticket's question in the orchestration conversation.** `reportRelay` (src/app/notices.ts) carries every worker's
    question as the relay's display provenance, named with the Ticket's source, and the Executor report passes it through
    to `Sessions.relay` (src/app/tools/executor.ts): the Web chat shows the question as a message with the Ticket's source
    instead of an opaque folded context row, even when the same question was also posted to the Ticket's IM chat, while
    the model still reads the `worker_attention` JSON and the panel keeps the archive copy. The display bound in
    `src/app/delivery.ts` uses 1,000 Unicode code points, matching the worker question limit, so a long question is not
    truncated in the chat. The Web client shows a relay's display text with its origin badge for every origin and labels
    `local` and `feishu` (`packages/client/ui-chat/src/client/locale.ts`, `MessageItem.tsx`, `ContextInjectionRow.tsx`),
    which also names candidate cards from those Sources. A re-sync must keep this.

48. **Read-only repository clone for a design session.** `orchestrator_design_clone` (`src/app/design-repos.ts`, wired through
    `src/app/tools/executor.ts` and `src/app/runtime.ts`) lets a design session read a repository the request links,
    including a private or large one, without a shell: the host runs one depth-1 single-branch `git clone` without tags or
    submodules into `<stateDir>/design-repos/<ticket id>/`, reuses that checkout per repository and ref until `refresh`,
    and returns the absolute path for `read`, `glob` and `grep`. The clone uses the operator's global git configuration and
    SSH agent, not the workers' empty helper; a URL with an embedded credential is refused and only `https`, `http`, `ssh`,
    `file` and `git@host:path` are allowed. `docs/001`, `docs/002`, `docs/003`, `docs/004`, `docs/006` and `docs/007`
    describe it; `tests/design-repos.spec.ts` covers the clone, reuse, refresh and refusals, and the design tests cover the
    tool surface and prompt budget. A re-sync must keep this.

`cordis.patch.yml` in this directory is the upstream bundle layer, kept as the package's own definition and covered by
`tests/bundle-patch.spec.ts`. The Web bundle's rows and preset files are what the built-in copy actually mounts; keep the
two in step when changing a preset.

`scripts/baseline-inventory.ts` and `.oxlintrc.json` treat `apps/web/native/` as vendored source, as they already do
`vendor/`: the inventory gates (such as `verify-no-unknown-casts`) and lint keep this copy close to upstream instead of
rewriting its test idioms.

## Checks

- `pnpm --filter dsh-superagent run build` builds the Host entries and the browser client.
- `pnpm --filter dsh-superagent exec vitest run` runs the vendored suite (85 files, 1,558 tests).
- `pnpm run typecheck`, `pnpm run build:check`, `pnpm run lint` and `pnpm run test:docs` cover the repository gates; the
  vendored directory is excluded from the inventory and lint corpora, as `vendor/` is.
- `pnpm dsh web` boots the Web profile: the sidebar shows **Superagent**, `GET /orchestrator/api/state` answers without a
  setup problem, and `<DSH_HOME>/state/superagent` is created.
- Usage starts at [docs/006-deployment.md#quick-start](docs/006-deployment.md#quick-start): local tickets, the dsh-im-backed
  Feishu Source, the three settings groups, the first request, everyday follow-ups, Feishu enabling and troubleshooting.
- A clean worktree `pnpm install && pnpm run build` includes the `Superagent plugin` gate before the Web build.

## Syncing upstream

1. Copy the upstream `src/`, `tests/`, `docs/`, `prompts/`, `skills/`, `locale/`, `examples/`, `scripts/`, `README.md`,
   `SETUP.md`, `cordis.patch.yml` and `LICENSE` over this directory, and update the baseline commit above.
2. Re-apply every local modification in the list.
3. Run `pnpm --filter dsh-superagent run build`, then its `vitest` suite, then the repository's Web build and a boot check
   (`pnpm dsh web`; the sidebar shows **Superagent**, and `GET /orchestrator/api/state` answers).

## Boundaries

- Executor Sessions run with the profile's permissions as the operator's OS user. The command shims and git configuration
  under the state directory are defaults, not a security boundary; use a dedicated OS account for isolation.
- The Feishu Source stays idle until a dsh-im bot's **交给 Superagent** switch is on; local tickets need no account.
- The upstream documents describe installing the bundle into a separate `superagent` profile. The built-in copy needs no
  such profile; `docs/006-deployment.md` starts with the built-in path.
- The management API follows the Web server's bind address. On a non-loopback bind it is reachable from that network;
  DSH's Web authentication and the same-origin request check remain the boundary.

47. **DSH 0.3.0-alpha.1 API adaptation.** Session construction now takes its `SessionData` service, and
    `Session.requestHeader()` reads a state definition that `SessionStore` registers. `tests/role-models.spec.ts` mounts
    `MemorySessionDataService` and `SessionStore` (a `@deepseek-ai/dsh-agent-loop-testkit` devDependency) and builds its
    Session data over `ctx.sessionData`, and Game Studio's tests call `ctx.plugin(AgentLoop, {})` because the deprecated
    `agents` seed is gone; a re-sync must keep both.
