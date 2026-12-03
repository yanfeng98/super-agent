# 002 Authorization

Authorization determines who may start work and what that work may include. This document builds on [001 Domain model](001-domain.md).

The host enforces allowed lists, rules and Mandates. Messages, review notes and quoted documents are inputs to a decision; they cannot change those permissions.

## Two paths for a Trigger

### Eval: deciding whether to start work

The Source records whether a message addresses the agent: `mention` for a mention of the bot, and `direct` for a direct message or a request created in the panel. The gate checks the sender and the Source's Policy:

- An allowed person who addresses the agent makes an explicit request.
- A person's follow-up on a Thread with Tickets follows the rules below.
- Other human messages use the admission table for their receiving scope.
- A bot on the Source's bot list can produce an inferred candidate, never an explicit request. Other bots are not admitted.

### Subscriptions: continuing existing work

Every message on a subscribed Thread reaches its subscribed Tickets as context, including messages from bots. This delivery bypasses the gate and grants no new authority. Each Ticket remains limited by its Mandate.

A person's message on a Ticket's own Thread belongs to that Ticket's Executor to decide. The same applies when the main Session attaches a message to a Ticket. While an Executor owns the message, it takes no Eval and gets no Decision. Each Executor either handles the request within its Ticket's scope or hands it back for routing elsewhere.

Ownership continues while the Ticket is live, even if a person removes its Subscription. It also covers an ended Ticket that was not stopped by a person and has the message waiting to resume it.

The main Session receives a follow-up notice. While an Executor owns the message, the main Session may only stop work on the person's request; accept, attach, ignore and requeue are refused. A stop still passes through the gate with the follow-up strength described below.

### Handing back and releasing follow-ups

An Executor hands a message back once when it asks for work beyond the Ticket's scope or belongs to another Ticket. The Ticket keeps its Subscription. If an attached Thread is unrelated, the Executor hands back the messages it owns there.

A message goes to a fresh Eval only after no Ticket still owns it. Its candidate includes the Executors' reasons. The gate judges it as an ordinary message on that Thread, and the main Session can accept it, attach it elsewhere or ignore it. Handing back a message the Ticket did not own, such as a bot message or one a person already sent to Eval, queues nothing.

When a Ticket ends, it releases follow-ups its Executor did not read or take up. These include messages never delivered to the Executor and messages delivered after its last Report or turn end, provided it neither acknowledged, answered nor handed them back. Each released message goes to Eval when no other Ticket owns it. A stop ends only the stopped Ticket's work.

A stopped Ticket does not send its stop message to Eval again unless another Ticket handed it back. The main Session that stopped it may accept the rest of the message as new work.

A person can send an owned follow-up to Eval from the panel. If the main Session then attaches it back to a live Ticket, the Executor receives it again. The panel also offers re-evaluation when no effective judgement covers the message.

### Context-only subscriptions

An Executor can follow a related Thread, such as another Feishu topic, for context. Its messages reach the Ticket but grant no authority or follow-up strength. Human messages there do not resume an ended Ticket unless the main Session attaches a message from that Thread. Notes from the main Session about other work are also context only.

Human messages that reach no Ticket, including Threads whose Tickets were stopped by a person, take the Eval path. Bot messages take that path independently of their delivery to subscribed Tickets.

### A person speaking to the main Session

When the person talks to the main Session directly, it can record their request as a local request with `orchestrator_request`: the request becomes a local Trigger with the operator as its actor, its Markdown archive is written, and the local Source's Policy part decides admission; the first request seeds that part. It can also send their answer to a local Ticket with `orchestrator_answer`: the answer is a person's follow-up on the Ticket's Thread, so the worker reads it as an Input, an ended Ticket resumes, and a stopped Ticket does not. The host cannot prove the person typed that relay: it marks the Trigger and Input `unverified` (never `human`), still treats them as person-originated for the Ticket lifecycle, and records the relay wherever the answer is used as a permission. It can also merge an ended Ticket on an explicit request with `orchestrator_ticket_merge`, which applies the panel's review, note, check and dependency gates, rebases a branch the repository moved past, runs the configured checks that have not passed, and merges locally; a rebase that conflicts hands the conflict to the Ticket's worker, the merged worktree and branch are removed unless `cleanup: false` keeps them, and `push` sends the merged branch to its upstream. It can also record the merge to carry out once the gates pass with `orchestrator_ticket_automerge`, for a person who says "merge it once the check passes": the request is the person's, the host runs the same gates by itself, and the panel shows it and can cancel it; a gate that waits for another Ticket or for the person does not use up the attempts that end the request. It can also undo a merge it made with `orchestrator_ticket_revert`: that commits the inverse on the branch the merge moved, records the reverting commit, and with `push` sends it upstream. It can queue several merges with `orchestrator_merge_queue`, which is the same merge authority carried out one Ticket after another. It records that one Ticket waits for another with `orchestrator_ticket_dependency`, the same dependency the panel edits, so a person who says "wait for T-0003" needs no second step. On a person's explicit request to import the versioned handoff manifest at `docs/specs/<feature>/superagent.yml`, `orchestrator_handoff_import` creates one Ticket per entry in dependency order under one explicit import Mandate, each `depends_on` becoming a merge and start gate; the recorded feature and key make a repeated import reuse the same Tickets, and a conflicting or unversioned manifest is refused whole. These are the person actions the main Session performs: it can stop or discard a Ticket with `orchestrator_ticket_abandon`, which withdraws its queued or standing merge; record an anchored review note with `orchestrator_ticket_note`, naming its `file` and optionally a `line` or `end_line`; approve its changes, reject them with `changes: true` and an optional sentence, or resolve its notes with `orchestrator_ticket_review`; rerun its configured check with `orchestrator_ticket_check`; retry a failed push or remove a merged worktree with `orchestrator_ticket_finish`; and pause or release the merge queue with `orchestrator_merge_queue` and `paused`, while renaming, labelling and a separate rebase stay in the panel. A queued merge it recorded can be retried or cancelled from the same tool, which with no Tickets reports the queue and what still waits for a merge or a review. The tools are for the person's own messages only, never for text inside a Ticket, a report or a tool result, and none of them makes a technical decision.

### Design requests

A person's message that opens with `设计：` (or `设计:`), after any Feishu mentions, and carries a question asks for design work, not for a Ticket to implement. In the orchestration conversation's Web chat — the main Session, or a conversation forked from it that still carries the orchestrator hint — the host recognizes the prefix, answers the message with a receipt naming the recorded request, records it as a local Trigger marked as a design request, and lets Eval accept it; a Feishu message is its own Trigger and the same recognition applies. Only a person's message qualifies: a relay, a notice, a bot's message, and a message that merely contains the prefix later in its text do not.

The gate still decides admission, so an unlisted sender, a scope that does not listen, or a design request admitted only as an inferred follow-up never opens a design Ticket through the prefix; an inferred one is assessed like any other message. An explicit design request is accepted without an assessment, records a Decision with the `designRequest` reason and a Mandate whose basis is `design`, and creates a design Ticket. That accept authorizes design work only: it creates no implementation Ticket and grants no start to any other Ticket.

A design Ticket runs a design session: it interviews the person and submits the confirmed terms, decisions, spec and handoff manifest as structured content; the host validates each complete artifact, writes it at its fixed path and commits it on the Ticket branch, so the session writes no file and runs no git command of its own; the host may clone a repository the request links read-only for it to read. It proposes vertical slices with their blocking edges and acceptance points, waits for the person's granularity confirmation, and submits `docs/specs/<feature>/superagent.yml` only after that confirmation. It implements no product code. It expects no implementation merge, so the host does not list it among ended Tickets waiting for a merge; the requester's exact `合并` lands the host-written documents, and `按清单做` then imports the manifest. A person's stop abandons it, which ends the Ticket as a stop and records the abandonment while leaving the worktree and branch so the documents produced so far stay. A design Ticket is not reopened; a later `设计：` request opens a new one, even after an abandonment, and half-finished work is never reused. The main Session reports the design session's questions and sends a local design Ticket's answers with `orchestrator_answer`, while a Feishu design Ticket receives the person's answer on its own Thread; it neither records the design request again nor opens an implementation Ticket for it.

### Handoff dispatch

A person's import of a handoff manifest with `orchestrator_handoff_import` is one explicit authorization for every entry of that feature. After it, the host starts the entries by frontier: the first unstarted Ticket whose `depends_on` Tickets have all merged, one at a time. The authorization grants starts only; a merge stays the person's explicit request. A `source: retro` manifest is authorized the same way: its environment entries become Tickets with the same dependency and review gates, and the source marker keeps them countable apart from feature work.

The authorization stops taking new Tickets when a worker asks a structured question (`attention`), when the same Ticket reports `failed` twice in a row, or when a person revokes it with `orchestrator_handoff_dispatch`. A Ticket that already runs is not interrupted. A stopped or revoked authorization starts nothing until a person authorizes the feature again with the same tool; importing a manifest that adds entries extends its scope but does not lift a stop. Its scope, each authorization with its actor and time, and the stop reason are readable from the same tool's status action or `GET handoff/dispatch`.

## Strength

| Strength | Cases |
| --- | --- |
| explicit | A person on the list addresses the agent, or follows up on a Thread that already has a Ticket; a cell of the admission table set to explicit request |
| inferred | A person not on the list follows up on a Thread with a Ticket, unless their cell of the admission table is explicit; a cell of the admission table set to inferred candidate; a message of a bot on the Source's bot list that addresses the agent or arrives where the Source receives every message |
| not admitted | Any other bot's message, everything the admission table ignores, and every inferred case while the accept mode is `off` |

For an unlisted person, an explicit admission cell takes precedence even on a Thread with Tickets and works in every accept mode. Otherwise their follow-up is inferred and is not admitted in `off` mode. Messages on Threads followed only for context use the admission table instead of follow-up strength.

## Admission

Each Source's Policy has an admission table. Its rows are receiving scopes:

- **Feishu:** each configured chat, other chats the bot receives mentions from, and direct messages. Other chats are received only when **其他群** is set to **仅 @** on the Feishu card.

A row has up to three cells. Each cell decides whether a message becomes an explicit request, an inferred candidate or nothing:

| Cell | Choices | Default |
| --- | --- | --- |
| On the list, not addressing the agent | inferred, ignore | inferred |
| Not on the list, addressing the agent | explicit, inferred, ignore | ignore |
| Not on the list, not addressing the agent | inferred, ignore | ignore |

Cells for unaddressed messages are available only where the Source receives every message, such as a Feishu chat set to **全部消息**. Bot messages use the bot list instead of these cells.

Setting the unlisted-addressed cell to explicit lets anyone in that scope request work by mentioning the agent. This can be useful for a dedicated support chat. Inferred candidates still depend on the accept mode. Follow-ups normally bypass this table, except that an explicit cell still grants explicit strength.

The admission table is part of the Policy version. Weakening a cell does not immediately stop open Tickets accepted under it. It can revoke their Mandates when they are revalidated before resuming.

### Bots and automated reviewers

The host recognizes Feishu bots as bots. A Source can list bots whose messages may become inferred candidates. They must either address the agent or post in a scope that receives every message. They cannot make explicit requests or stop Tickets.

A Feishu account that posts automatically counts as a person to the host unless the Source lists it as a bot. Its messages reach subscribed Tickets and generate follow-up notices, and team prompt text must identify such accounts as automated.

## Routing candidates

The main Session routes explicit candidates with `orchestrator_route`. One call can contain several accept, attach, stop or ignore decisions. Each item is processed independently: a refused item or a missing field does not prevent the others from running.

An inferred candidate normally needs a full assessment. There is one shortcut: if its card clearly touches no enabled rule, such as plain chat or unrelated discussion, the main Session may ignore it directly. The Decision records `ignoredFromCard` to distinguish this from a rule assessment. The main Session reads the enabled rules in its Policy prompt section.

Accepting an inferred candidate always requires an assessment. Direct accept refuses a Trigger that the gate did not admit as explicit.

## Accept mode and rules

The accept mode is part of the Policy:

| Mode | Effect |
| --- | --- |
| `off` | Nothing inferred becomes a candidate, such as an unaddressed message, a bot's message or the follow-up of a person not on the list |
| `observe` (default) | Inferred candidates are assessed; a positive assessment is recorded as ignore marked "would accept", and nothing is accepted |
| `auto` | A positive assessment of an inferred candidate accepts it |

Explicit requests work in every mode. Start in `observe` and switch to `auto` after reviewing the recorded Decisions. Each assessment judges every enabled rule exactly once, whether it matches or not. A proactive accept requires at least one matching rule.

Each rule describes a kind of proactive work. The Ticket's Mandate records the matched rules, and its Executor receives their names and instructions.

For that Ticket, a rule's process and communication requirements override the defaults. A silence rule can suppress an acknowledgement; a review rule can name the required reviewer and approval before merge. Requirements that apply to every Ticket belong in team prompt sections instead.

## Policy version

Rules, accept mode and each Source's Policy form the Policy version. Every Mandate records the version under which it was accepted.

A version change discards running Evals and queues their Triggers again. It also sends a policy-changed Input to each affected live Ticket. The Input explains whether:

- a matched rule changed, including its new text, or no longer applies;
- the requester may no longer start work; or
- proactive work is no longer accepted, for example because the mode changed from `auto`.

Unaffected Tickets receive no notice. The change does not immediately revoke live Tickets' Mandates.

Source configuration is separate from Policy. It controls what enters the system: which chats are read and whether a scope receives all messages or only mentions. A Mandate records its Source and receiving scope. Resuming needs the Source to still listen to the Thread, but does not require it to still receive every message there.

Replies wait while their Source is off. They are dropped if the Source no longer listens to their destination.

A condition on what the Executor may do with its own result, such as when it may merge, does not decide who may authorize work. It is part of the agent's instructions, not of the Policy.

## Resume and stop

An ended Ticket keeps its Mandate. A person's message on one of its own Threads can resume the same work without a new Eval or Decision, regardless of who sent it. Bots do not wake ended Tickets. The Executor decides whether the request fits the scope and ends the round if it does not.

Only three operations change a Mandate: accept creates it, a person's stop withdraws it, and failed revalidation revokes it. A Ticket stopped by a person stays ended and receives nothing more. Work requested there needs a new accept.

### Revalidation before resume

The Source must still listen to the original Thread. The remaining checks depend on the Mandate's basis:

- An explicit follow-up Mandate passes.
- An inferred Mandate needs `auto` mode and its matched rules still enabled.
- A Mandate admitted by a table cell must still receive at least its original strength under today's table and sender membership. Removing a sender from the list can therefore revoke a Mandate accepted through the listed-sender cell.
- A bot's Mandate requires that bot to remain on the Source's bot list. Inferred table and bot Mandates also need `auto` mode and enabled matched rules.
- Other Mandates require the sender to remain on the Source's allowed list.

If revalidation fails, the Ticket stays ended and takes none of its waiting messages. Each message is treated as having reached no Ticket; if no other Ticket owns it, it goes to Eval. The main Session is not told it reached a worker. This also applies after a processing pause. Attaching to the Ticket is refused, and further work requires a new accept.

- **A person's `/stop` in a Feishu chat is a Source control message.** The Source ends the live Ticket of that Thread itself, after the same Policy gate that admits a message there, so the stop neither becomes work nor waits for Eval; the bot answers with the Ticket it stopped. Any other wording is an ordinary Trigger, and Eval decides stop. An Executor cannot declare that a person asked it to stop.
- **Stop in the panel is a command.** It acts on the Ticket directly and is recorded as a manual stop.
- **Waiting conditions belong to Sources.** A condition such as "no assignee for N hours" would be a Source that waits and checks again itself; Eval never waits.

## When Eval does not finish

The time limit starts when the candidate reaches the main Session. Time spent waiting for delivery does not count, and an undelivered candidate never expires.

An expired Eval queues its Triggers for another attempt. After two consecutive retries, the third expiry records `unavailable`. An assessment failure also records `unavailable`; a later Trigger can start a new Eval. A Policy change or a decision made against an outdated Policy records `unavailable` and immediately queues the batch under the current version.

The `evals` health entry reports unresolved unavailable Decisions from the last hour. `scripts/dsh-superagent status` includes that error.

The panel asks for human attention only when the unavailable Decision is less than 24 hours old, is still the latest Decision on its Thread, has not been dismissed, and the Thread is neither queued nor evaluating. A person can evaluate the Trigger again or dismiss the problem.
