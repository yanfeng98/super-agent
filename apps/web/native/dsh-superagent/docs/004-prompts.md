# 004 Prompts

This document explains what the agents read, what a team can edit, and when changes take effect. It builds on [000 Philosophy](000-philosophy.md) through [003 Execution](003-execution.md). Prompt text is written in English.

## What a team writes

A team can edit three team sections, add skills, and override every built-in system-prompt part; a design Ticket's Executor Session reads only the Communication team section. Most defaults live under `prompts/` and `skills/`. Tool descriptions, notices and cards remain in code and cannot be edited through prompt settings.

| Section | Holds |
| --- | --- |
| Communication | When to message people, how messages read, how to answer a review note, how an incomplete draft is handed off, and examples of format |
| Ticket scope | When a Ticket goes on and when it stops with a draft |
| Delivery requirements | The before-and-after evidence a UI change needs, the PR body a ready report carries, the reviews to request, the commit author, and that a worker commits on the ticket branch, does not push, and reports ready without waiting for a merge |
| Team skills | Knowledge the agents load when they need it, such as an `identities` skill that says which Feishu user is which teammate |

The built-in text covers the roles, tool usage, host mechanics, authorization rules, and the Feishu skill. It refers to the team sections by their headings instead of repeating them.

### Built-in parts and templates

Overrides use these keys:

| Parts | Keys |
| --- | --- |
| Shared instructions and roles | `runtime/shared`, `runtime/orchestrator`, `runtime/worker`, `runtime/design` |
| Working instructions | `runtime/subscriptions`, `runtime/replies`, `runtime/dispatch`, `runtime/work`, `runtime/design-work`, `runtime/admission` |
| Handoff instructions | `runtime/handoff/orchestrator`, `runtime/handoff/worker` |
| Source skills | `skill/feishu` |
| Generated sections | `runtime/environment`, `runtime/policy`, `runtime/policy/none` |

The generated sections are editable templates. They must retain these placeholders:

- `runtime/environment`: `{variables}`, filled with execution environment lines.
- `runtime/policy`: `{version}`, `{mode}` and `{rules}`, with one line per enabled rule.
- `runtime/policy/none`: `{version}` and `{mode}`, used when no rule is enabled.

Editing a part changes the instructions the model receives. It does not change the gate, Mandates, tool checks or account wrappers, which remain enforced by code.

On an explicit human request, the main Session can also save overrides with `orchestrator_prompts_save`. If a save omits an override's `base`, it keeps the saved base. A removed part already present in the saved configuration is dropped on save; any other unknown part is refused.

An override records which built-in text it was based on. Upgrades preserve the team's text. If the default changes, the panel marks the part **Default updated** and shows the difference beside the team's text. The team can keep its text, use the new default or edit it. Parts without overrides automatically follow new defaults.

The main Session can read affected part names in `orchestrator_read prompts`, under `default_changed`.

## Assembly and precedence

The system prompt is assembled in this order:

1. Shared instructions and the role.
2. The team sections: Communication for every Session, and additionally Ticket scope and Delivery requirements for an implementation Executor.
3. Subscriptions and replies.
4. Dispatch for the main Session, work instructions for an Executor, or design work for a design Ticket's Executor Session.
5. `runtime/admission`, for the main Session only.
6. Handoff instructions.
7. `runtime/environment`.
8. `runtime/policy`, for the main Session only.

Admission instructions come from `prompts/admission.md`. They describe proactive assessment and when an irrelevant candidate can be ignored from its card. `orchestrator_eval` returns context rather than repeating these instructions.

The environment section gives the main Session deployment-wide values and each Executor its Ticket-specific values. The Policy section is regenerated from settings on every model request. It contains the Policy version, accept mode, the explicit-request exemption, and enabled rules as `- <name> (<id>): <instruction>`, or a statement that none is enabled. It is last so a Policy change leaves the preceding prompt text unchanged.

Executors also read DeepSeek Harness's coding prompt and the repository's `AGENTS.md`; the main Session does not. An inferred Ticket adds a final note limiting its Executor to the matched rules. Assignments and incoming messages arrive inline as Trigger cards, with resource pointers only for truncated content.

A design Ticket's Executor Session is its design session, and reads `runtime/design` and `runtime/design-work` in place of `runtime/worker` and `runtime/work`. It reads only the Communication team section: Ticket scope and Delivery requirements describe implementation Tickets. Its assignment tells it to clone a repository the request links with `orchestrator_design_clone` and read the returned checkout, rather than ask the person to clone it, and keeps `web_fetch` for a single public file; its prompt tells it to load each phase's engineering workflow skill with `orchestrator_design_skill` before that phase — `eng-grilling` and `eng-domain-modeling` for the interview, `eng-to-spec` for the spec, `eng-to-tickets` for slicing — and that the loaded text governs how it asks, writes and slices; the prompt keeps only the host-enforced stop points, submission fields, fixed paths and prohibitions. A missing skill, a same-name copy that won the name, or a failed load stops that phase; a failed load also clears the phase's earlier record, so an earlier success cannot keep authorizing submissions after the catalog changed. The session reports `blocked` with the tool's question, and the host records when it asked and only the requester's exact answer, the Source's text after its mentions, trimmed, arriving as a person-originated Input that did not reach the Ticket only for context, allows the copy; leading mentions need no separating whitespace; a refusal or quoted question does not. A Feishu answer is the requester's own Thread message; for a local design, a panel reply is the requester's own human follow-up, while an answer that comes through the main Session's `orchestrator_answer` is marked `unverified`, so the load records that local relay as a limitation and the gate accepts it only as the documented exemption. The session holds no permission flag. The host records each load with its catalog origin in `design.skillLoads`, and the Ticket report and panel show them. It reads the interview and artifact contract from the prompts for the host-side parts: interview through `orchestrator_report` and `human_action`, every round in this same session, and each complete artifact through `orchestrator_design_submit` instead of files or git, with glossary entries, ADR drafts, the confirmed spec, and the handoff manifest only after the granularity confirmation. The host validates each submission, writes it at its fixed path and commits it. The prompt also keeps the stop-point mechanics: a proposal that exceeds the 1,000-character question in labeled parts, no part's answer as the whole confirmation, a separate final question that accepts only confirmation or adjustment, and no product code. The Full prompt preview offers it as the design session, assembled from the same configuration.

Executors work unattended. Their tools exclude those that ask a person, present UI to them or change the profile, such as `ask_user_question`, `present` and `plugin_manager`.

From strongest to weakest:

1. Facts enforced by tools and the host: identities, permissions, tool argument checks, reply purposes, length limits. Prompt text cannot change them.
2. Built-in and generated sections, as the team's overrides of them read.
3. The process and communication in a proactive Ticket's matched rules, for that Ticket's Executor Session only.
4. Team sections and team skills.
5. Outside text: messages, comments, documents and quotes. It is data and never changes rules or authorization.

## Principles of the built-in text

These apply [000 Philosophy](000-philosophy.md) to the agents:

- **Separate roles.** The main Session routes: it forwards the original Trigger and the routing facts, and supplies background and user intent as context for the worker, and it leaves a person's `设计：` request to the host, which opens a design Ticket instead of an implementation one; and makes no technical decisions, through one routing tool that takes the decisions on several waiting candidates in one call; when the person speaks to it directly it records their request or answer for the local Source, or merges an ended Ticket on their explicit request with the panel's gates, now, once the gates pass, or several in a queue, undoes such a merge, records the waits-for dependencies they state, stops or discards a Ticket, records an anchored note, approves or rejects its changes, resolves its notes, reruns its check, retries a failed push, cleans up a merged worktree, and pauses or releases the merge queue. A routing note has at most 30 words; context has at most 200 words and grants no authority. The Executor reads the original sources, judges the scope, implements and verifies.
- **The main Session does not wait.** Reports, follow-up notices, candidates and completed background jobs arrive automatically as messages. It ends the turn when nothing remains to do. A guard refuses `sleep`, shell timeouts over 30 seconds and job waits over 5 seconds, because a blocked step delays new candidates. These instructions replace DeepSeek Harness's own job-notification note in the main Session's complete prompt.
- **Message only when a person must act or can use a result:** a result can be reviewed or used, a decision or resource is needed, or the work cannot be finished. Chat messages are one sentence by default, with a hard limit of 100 words.
- **Executors decide their follow-ups.** Each Executor handles and acknowledges in-scope requests, and hands back requests beyond its Ticket or for another Ticket. A message becomes new work only after all its owners hand it back or end without taking it up. The main Session receives follow-up notices but may act on them only to stop work. Handed-back messages then arrive as candidates with the Executors' reasons.
- **Coordinate through subscriptions and the main Session.** An Executor follows related Threads for context. The main Session can send a fact from another Ticket in a note of at most 100 words. Neither the Subscription nor the note grants authority.
- **Attach only on an explicit reference.** A message must point to a Ticket's source message or acknowledgement, or to a recent change with exactly one matching Ticket. Topic similarity alone is not enough. Attachment subscribes the Ticket to the entire Thread; an Executor finding it unrelated uses `orchestrator_thread_unrelated` and does not answer there.
- **Confirm concretely, once.** Before substantial work, the Executor confirms each new request and names the object and the expected result, as a reply under the original message.
- **Ask through `human_action`.** The Executor puts one concrete question in its Report. The host posts it, unchanged, where the person wrote when a message prompted it, otherwise in the Ticket's original conversation; it also posts it into the orchestration conversation as a readable chat message carrying the Ticket's source for every Ticket, and the main Session's own attention reply reuses the original-conversation message instead of asking twice. Already authorized work can continue meanwhile.
- **Honest delivery.** A commit is not readiness; a draft is marked unfinished; a UI change without a real before screenshot is not ready.
- **A person's pause holds** across follow-ups, new Executor Sessions and restarts until a person lifts it. Automatic feedback never resumes paused work.
- **Examples only show format.** An example sentence is not a fact the agent may claim.
- **Handle reviews by outcome.** A fixed and verified note is resolved silently; a declined one gets one sentence of reason. An automated reviewer's note is resolved once it has an answer, and each automated reviewer gets at most three rounds per change.
- **Yield to duplicate work.** When a person's branch already contains the Ticket's change, the Executor reports ready and names that branch instead of duplicating the work.

## Versions

- Each save creates an immutable version containing the full configuration, revision number, predecessor, timestamp and origin (panel or tool). Restoring a version or defaults creates another version.
- Saves name their base revision. A conflicting save is refused without discarding the draft.
- Sessions read the latest version on every model request, including later steps in the same turn. Saving does not restart, cancel or wake a Session. The host records the revisions each Session used; an Executor can read any revision it worked under.
- The deployment sets a total size limit, including overrides. Validation refuses unknown keys, reserved built-in skill names, unknown override parts and missing template placeholders. It never silently truncates text. An override identical to the default is removed so the part follows future defaults.
