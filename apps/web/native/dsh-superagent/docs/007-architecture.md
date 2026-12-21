# 007 Architecture

This is the developer guide to the implementation. It maps the concepts in [001 Domain model](001-domain.md) through [006 Deployment](006-deployment.md) to classes, interfaces and files. Start with the runtime and Engine, then use the module and test tables as a code index.

## Core classes and glue

Core classes own domain concepts and external boundaries behind small interfaces. Glue translates tool arguments, HTTP requests, Source payloads and DeepSeek Harness events into calls to those classes, then turns results into cards, views and messages.

```mermaid
flowchart TB
  plugins[Source plugins] -->|SourceContext| engine
  tools[Session tools] --> engine
  http[Management routes] --> engine
  engine[Engine] -->|Repositories| store[Store]
  engine -->|Policy| policy[Policy]
  engine -->|SourceScope| registry[SourceRegistry]
  engine -->|Assessor| assessor[MasterAssessor]
  engine -->|Executor| executor[DshExecutor]
  assessor -->|decide| engine
  engine -->|Outbox| outbox[Outbox]
  executor -->|assignmentStarted, inputsDelivered, report| engine
  settings[Settings] -->|policyChanged| engine
  assessor & executor & sessions[Sessions] & outbox -->|enqueue| effects[Effects]
  effects --> store
```

`Runtime` (`src/app/runtime.ts`) constructs the application, supplies dependencies, and owns startup and shutdown. `Engine` constructs its own internal parts. The Executor and Assessor call back into the Engine, so Runtime gives them getters rather than requiring construction in a circular order.

### Runtime

`Runtime` is the composition root; it contains no domain rules. Its constructor locks the state directory, opens the Store and builds each component. If construction fails, it closes the Store and releases the lock.

Startup registers management routes and runs Setup. After setup resolves, it installs Session and Executor hooks, ensures the main Session exists, starts Policy syncs, resumes interrupted Assignments, and starts passes and effects. `ready` marks completion of startup.

Shutdown cancels turns, waits for passes, effects and agents, restores the process environment, closes the Store and releases the lock. Source plugins inject Runtime as the `orchestrator` service through the narrow `SourceHost` interface.

| Part | Module | Does |
| --- | --- | --- |
| Setup | `src/app/setup.ts` | Writes and applies the workers' environment and command shims and keeps the setup problem; the Feishu Source checks its own dsh-im handoff and needs no account CLI here |
| Passes | `src/app/passes.ts` | One pass at a time, every two seconds and whenever a command asks: the due effects, then `Engine.evaluateDue`, the standing merge request, the merge queue, and each handoff dispatch's next entry; a Source's Trigger reaches the Engine through it |
| Handoff dispatch | `src/app/dispatch.ts` | One authorization per manifest feature: selects the frontier Ticket, records its starts, stops on a question, two failed reports of the same Ticket, or a revocation, and answers the readable scope and stop reason; `Runtime` starts the selected first Assignment, and its state lives in the store's key-value records |
| Outbox | `src/app/outbox.ts` | The Engine's `Outbox` port, and the only writer of the receipts: `send` keeps a message's receipt and queues its `reply` effect in one transaction, and the effect's handler sends it through `SourceRegistry.send`; a message waits while its Source is off, and is dropped when the conversation is gone or not listened to |
| Notices | `src/app/notices.ts` | Converts domain events and worker activity into main-Session messages. `eventNotice` handles domain notices; `reportRelay` forwards questions immediately, keeps ordinary progress on its Ticket, and relays other reports; every Ticket carries the question as display text named with its source, so the Web chat shows the person what the worker asked even after the same question was posted to an IM chat; `followupRelay` names the Tickets that own a human follow-up. Relays arriving during a turn are delivered together at its next step through the DeepSeek Harness inbox |

### Engine

`Engine` (`src/core/engine.ts`) is the only writer of Triggers, Threads, Decisions, Tickets and Assignments. It receives these ports from `src/core/ports.ts`: `Repositories`, a current-Policy getter, `SourceScope`, `Assessor`, `Executor` and `Outbox`. Optional dependencies are `prepareTicket`, `now` and `emit`.

All Engine methods are synchronous. Each command changes its aggregates in one transaction. `evaluateDue` uses a separate transaction for each Eval or Ticket it changes. Ports enqueue external work inside the transaction; adapters perform it after commit. Invalid requests throw `UserError`.

The Engine exposes one entry point and delegates to five internal parts. It owns each command's transaction. Commands spanning parts, such as `attach`, `evaluateDue` and `policyChanged`, call the parts in sequence.

Each part extends `EnginePart` (`src/core/part.ts`), which provides options and shared reads. Dependencies between the parts flow in one direction:

| Part | Responsibility | Depends on |
| --- | --- | --- |
| `Intake` | A Source's Trigger: stored once with its disposition, recorded on its Threads and their correlations, fanned out to the subscribed Tickets and, unless it is a person's message that reached one, queued for Eval on its primary Thread | Tickets |
| `Evals` | The Evals of Threads: batching, the gate's strength, actor and basis with the Trigger that gave them (`primary`), the deadline from the candidate's delivery and its shift by a pause, the requeue of an expired Eval, candidates, replays and hand-backs, the requeue on a Policy change, and the Decision each ends with: accept, stop, ignore or unavailable | Tickets |
| `Tickets` | The Ticket lifecycle: creation from an accept with its Mandate, Subscriptions and first Assignment, the Threads it follows and their closes (`followsDone`), attached Threads and Threads followed for context, Inputs and notes, resume and the messages a resume refuses, retry, restart, stop and end, the Subscriptions it drops, and the notice of a Policy change to the Tickets it bears on | Replies |
| `Assignments` | What the Executor and its workers report: an Assignment started, Inputs reached it or failed to, a restart interrupted it, and a worker's Report with its question for a person | Tickets, Replies |
| `Replies` | Channel writes through the `Outbox`: the acknowledgement, the answer, the result and the attention message, each by the rule that allows it; a new question is queued by the host as soon as it is raised, under the attention message's own ID | Nothing |

Commands use imperative names such as `stopTicket`; facts reported by adapters use past-tense names such as `assignmentStarted`. The query `candidate` uses a noun.

Callers receive only their role's `Pick` of the Engine: `EngineForSources`, `EngineForMainSession`, `EngineForPeople`, `EngineForSettings` or `EngineForExecutor`.

| Role | Method | Effect |
| --- | --- | --- |
| Sources | `receive(trigger)` | Stores a Trigger once and answers `stored`, `duplicate`, or `filtered` when no Source receives it; fans it out to the Tickets subscribed to its Threads, where a person's message resumes an ended Ticket at once unless processing is paused, and queues it for Eval on its primary Thread, unless it is a person's message that reached a Ticket, which stays that Ticket's |
| Sources | `bindThread(ticketId, thread, own)` | Makes an open Ticket follow one of the Source's Threads, `own` when the Ticket opened it; a closed Thread bound again is open again. A Source that binds a Thread makes its close, not a `ready` Report, end the Ticket |
| Sources | `threadClosed(thread, outcome, at)` | A Thread closed: each open Ticket that follows it records the close, and ends once it is done with the Threads it follows (`followsDone`): no Thread it opened is open, or, when it opened none, every Thread it follows closed. It ends `merged` or `closed` as the latest of those closes did, unless work resumed after the close has not reported `ready`, or its Executor took up, by acknowledging or answering it, a person's follow-up it decides after its latest Report other than `progress`, or the end of its last turn; a `dropped` Report then ends it as the close did |
| Main Session | `candidate(triggerId)` | The Eval that holds a Trigger, as its assessor sees it |
| Main Session | `candidateDelivered(evalId)` | The Eval's candidate reached the main Session: its deadline counts from now |
| Main Session | `decide(triggerId, outcome)` | Records an Eval Decision, or a direct Decision for an explicit request. Accept creates the Ticket, Mandate, Assignment, Subscriptions and acknowledgement atomically. An inferred candidate ignored from its card records `ignoredFromCard` before the supplied reason. While `followupOwners` still owns a human follow-up, only stop is allowed |
| Main Session | `attach(ticketId, triggerId, note?)` | Routes a Trigger to a Ticket it points at, whose Executor then decides it as a follow-up, and ends the Eval that holds it, whose other Triggers wait for a fresh Eval; an ended Ticket resumes under its Mandate at once unless processing is paused. A follow-up an Executor still decides is refused, as is one routed back to the Ticket that handed it back |
| Main Session | `requestStatus(ticketId)` | Asks a waiting Executor Session for its status, and answers whether it asked |
| Main Session | `note(ticketId, text)` | Gives a Ticket's Executor a fact from other work as a text Input, which grants nothing |
| Main Session, Executor | `reply(request)` | Queues a message for the Channel its purpose names: `acknowledgement`, `answer`, `result` or `attention` |
| People | `stopTicket(ticketId, reason?)` | A person's stop, which withdraws the Mandate |
| People | `retryTicket(ticketId)` | Ends the stalled Assignment of a Ticket that waits for a person after a `failed` or `blocked` Report, or whose Input delivery failed (`canRetry`), and starts a new one |
| People | `reevaluate(triggerId)` | Queues a stored Trigger for a fresh Eval |
| People | `unsubscribe(thread)` | Drops every Subscription on a Thread, and the Tickets that followed it follow it no more; each keeps deciding the follow-ups it received there |
| People | `dismiss(decisionId)` | Dismisses the problem an `unavailable` Decision shows, which the Decision records |
| Executor | `assignmentStarted(ticketId, assignmentId)` | An Assignment runs; its waiting Inputs go out |
| Executor | `inputsDelivered(ticketId, assignmentId, inputIds)` | Inputs reached the Assignment's Executor Session, where each waits for a step to take it |
| Executor | `inputsRead(ticketId, inputIds)` | The Executor Session took the messages that carry these Inputs into its history (a `user/message` Session event), from which its model has them; a step that claimed them and was cancelled or failed before does not count. Each counts as read once a Report or the end of a turn follows, also after a restart, and its Ticket's end does not let go of it; an Input delivered before reads were recorded counts as read once a Report or the end of a turn followed its delivery |
| Executor | `turnEnded(ticketId, assignmentId)` | A turn of the Executor Session ended, also after a Report, once nothing runs for it in the background or as it hands off to a person. What a step took before, it read (`inputsRead`) |
| Executor | `deliveryFailed(ticketId, assignmentId, error)` | Delivering Inputs failed; the Ticket shows it until a delivery succeeds, a new Assignment starts or the Ticket ends |
| Executor | `report(ticketId, report)` | Records a Report and its question for a person; `dropped` ends the Ticket, and `ready` completes one that follows no Thread, and ends one done with the Threads it follows as they ended |
| Executor | `markUnrelated(ticketId, thread, reason)` | Drops only that Ticket's Subscription to an attached Thread it found unrelated, and hands back, with the reason, the follow-ups there that the Ticket decides |
| Executor | `followForContext(ticketId, thread)` | Subscribes an open Ticket to a related Thread for context: its messages reach the Ticket but lend it no follow-up strength and do not resume it |
| Executor | `handback(ticketId, triggerId, reason)` | Records that the Ticket hands back a Trigger that reached it, with the reason its candidate carries, and queues it for a fresh Eval once no other Ticket decides it, if this Ticket did; it answers whether it queued it. A Ticket hands back each Trigger once and keeps its Subscription |
| Executor | `assignmentInterrupted(ticketId, assignmentId)` | An Assignment was running when the host stopped: one interrupted mid-work, or one that received an Input after its latest Report, starts again with a recovery note and the Inputs delivered to it that its Executor Session did not take, as a retry does; one that had reported since keeps its Session. The DshExecutor reports each at start (`resume`), oldest Ticket first, and queues again a launch that waits |
| Passes | `evaluateDue()` | Unless processing is paused: starts the Evals of the Threads whose queued Triggers wait, one per Thread with the Triggers queued meanwhile as one batch; queues the Triggers of an Eval past its deadline again, twice in a row, and records it `unavailable` the third time; and resumes the ended Tickets a person's message reached during a pause, if their Mandates still hold. An Eval whose candidate has not reached the main Session does not expire. While processing is paused, no Eval expires, and once it resumes each deadline moves later by the pause's length |
| Settings | `policyChanged(from, to, effects)` | Tells each live Ticket the change bears on how (`policyEffects` in `src/policy.ts`: a rule it was accepted under changed or no longer applies, its requester may no longer start work, or proactive work is no longer accepted), and restarts the Evals in progress under the new version |

The Engine keeps batching, authorization, fan-out, resume and attention lifecycle rules private. Several shared predicates make these rules consistent:

- `waitsForPerson` (`src/core/model.ts`): the latest Assignment reported `blocked` or `failed`, and no human message has arrived since. Automatic Inputs and failed launches remain held while this is true.
- `followupOwners`: the Tickets still responsible for a human follow-up received on their own Threads. A Ticket can be live or ended without a human stop and waiting to resume. Handing back the message ends that ownership.
- `settled`: a Decision resolved the request; stop, unavailable, routed and refused-stop Decisions do not count.
- `ticketStage` (`src/core/stage.ts`): implements the stage table in [003 Execution](003-execution.md).

When a Ticket ends, unread follow-ups return to Eval unless another Ticket still owns them or another disposition settled them. Acknowledged, answered and handed-back messages are excluded. For older records without acknowledgement dispositions, the outbox receipt supplies that fact. A final Report also covers messages waiting when the Assignment began, including the message that resumed it. The message that stopped a Ticket is not automatically re-evaluated.

After a change, the Engine emits an event from `DomainEvents` in `src/core/ports.ts`:

`trigger.received`, `eval.started`, `decision.recorded`, `ticket.created`, `ticket.resumed`, `ticket.reopened`, `ticket.approved`, `ticket.attention`, `ticket.ended`, `assignment.started`, `assignment.ended`, `thread.subscribed`, `thread.unsubscribed`, `trigger.requeued`, or `policy.changed`.

Runtime turns `ticket.ended`, `trigger.requeued` and `thread.unsubscribed` into notices. A human `trigger.received` delivered to Tickets becomes a follow-up relay. Other events currently have no consumer.

### Model

`src/core/model.ts` holds the domain types, and `src/core/stage.ts` the Ticket stages. A Decision records why as `reason`, a list of `Reason`s (`src/core/reasons.ts`): each a `code` with its `values` and, for one Trigger of a batch, its `triggerId`.

The core's codes, such as `timeout`, `policyChanged`, `routed` and `startedTicket`, are `REASONS`, with the English that agents read through `reasonText`; a gate or a Source scope gives its own, such as `not_a_member`; and `said` carries words an assessor or a person wrote. The panel words each code by `reason.<code>`, and a Trigger a Source filtered records the Source's code the same way.

A Ticket keeps each fact once. It is open while it has no `ended`, which records when, by whom, why and with what outcome it ended; what it last said is its latest Assignment Report (`latestReport`); and its Executor Session is named after it (`workerSessionId` in `src/executor/dsh.ts`).

Its fields are typed: `origin`, the admissible Trigger that gave its Eval's batch its strength and the batch itself (`triggerId`, `triggerIds`); `execution`, what the Executor chose (`name`, `directory` and `assignment`); `delivery`, the last failed Input delivery (`error`, `at`), until a delivery succeeds, a new Assignment starts or the Ticket ends; and `follows`, the Threads a Source made it follow, each `{thread, own, closed?}`: `own` when the Ticket opened it, and `closed` with `at` and `outcome` once it closed. Tickets alone writes `follows`, through `bindThread` and `threadClosed`; no built-in Source binds a Thread now.

An Input that carries a Trigger records whether a person wrote it, which `waitsForPerson` reads. A Thread also lists in `context` the subscribed Tickets that follow it only for context, and counts in `expired` the Evals of its queued Triggers that expired in a row; an Evaluation records its `primary` Trigger and when its candidate was `delivered`.

A Trigger's disposition records the Tickets it reached, by fan-out or attachment, a person's requeue, each Ticket that handed it back, with the reason, and each Ticket whose Executor acknowledged or answered it.

A Mandate's `basis` (`MandateBasis`) records how the gate admitted its Trigger. Revalidation reads the receiving `source`, `scope` and `row`, the listed `sender`, matched `rules`, and `via`:

| `via` | Admission basis |
| --- | --- |
| `addressed` | An allowed sender addressed the agent |
| `followup` | A message arrived on a Thread with Tickets |
| `admission` | An admission-table cell; `observation` marks an inferred candidate |
| `bot` | A listed bot produced an inferred candidate |

Trigger and Thread `meta` belong to the Source. The core does not interpret them.

### Policy

`src/policy.ts` defines settings schemas, authorization and assessment rules. `settingsPolicy(settings, scope)` returns a fresh, stateless `Policy` on each use:

- `version`, `paused` and `evalTimeoutMs` describe its current state.
- `gate(trigger, thread, tickets)` returns admission strength and basis.
- `revalidate(mandate)` checks whether an existing Mandate still holds.
- `admitsInferred(rules)` permits proactive acceptance only in auto mode with enabled matching rules.

`assessmentOutcome(assessment, settings, strength)` converts the model's assessment to an Engine outcome. It requires a judgement for every enabled rule, settled direction, a matching rule and evidence of intent. Outside auto mode, an inferred accept becomes a “would accept” record.

`policyEffects(tickets, old, now, scope)` identifies which open Tickets a change affects and how. `Engine.policyChanged` notifies only those Tickets. `policyVersion` hashes rules, accept mode and the Sources' Policy parts, including bot lists.

### Store

`Store` (`src/app/store.ts`) owns one SQLite database. Runtime acquires the directory lock before opening it, preventing a second process from opening or writing the same state.

Its interfaces are grouped by purpose:

- **Domain repositories:** `atomic`, plus `triggers`, `threads`, `tickets` and `decisions`, each with `get`, `save` and list queries. Indexed working sets are `threads.active()`, `tickets.open()`, `tickets.active()` and `read.subscribedThreads`.
- **Read queries:** `read` serves views, tools and Source polls through methods such as `threadTriggers`, `triggerStats`, `search` and `droppedReplies`. These methods never write.
- **Source metadata:** `threads.describe` and `threads.patchMeta` update Source-owned Thread metadata.
- **Settings:** `settings`, `saveSettings`, `blockRevision` and `settingsHistory`. Settings and prompts use numbered `Versions` (`src/app/versions.ts`).
- **Outbox receipts:** `replyStatus` and `receipts`, written only by Outbox. Receipt operations are `get`, `waiting`, `behind`, `add`, `settle` and `withdraw`. `behind` checks whether an earlier message for the same Ticket and conversation is waiting with fewer than three failures. A withdrawn message settles with `channelGone` or `channelIgnored`. Read queries expose failed and dropped replies through `failingReplies`, `droppedReplies` and `droppedSince`.
- **Typed key-value records:** `get`, `set`, `delete` and `keys`, using entries from `KV`. `KV.runtime` holds the main Session id, the merge queue, and one handoff dispatch per manifest feature.

`afterCommit` runs an action only after the transaction commits, never after rollback. Runtime reads records in their stored shape; a database that records another schema is refused when the Store opens it, so no reader converts records across schema versions.

### Effects

`Effects` (`src/app/effects.ts`) is the durable side-effect queue. A command calls `enqueue(kind, key, payload)` inside its transaction; execution begins only after commit.

Each kind/key pair has one row. Enqueuing the same waiting key replaces its payload and makes it due immediately without changing queue order. `handle(kind, run, options)` registers one handler per kind. It processes due rows oldest first, up to the concurrency limit.

Failures retry with exponential backoff. Throwing `Later` defers work without counting a failure, for example when no worker slot is available. `start` begins processing after setup, `drain` stops it during shutdown while preserving pending rows, and `pending`/`idle` expose queue state.

| Kind | Handler | Does | At once | Retry |
| --- | --- | --- | --- | --- |
| `assessment` | MasterAssessor | Steers an Eval's candidate card into the main Session's turn, then tells the Engine it was delivered, which starts the Eval's deadline | 4, none while paused | 2 s doubling to 60 s |
| `launch` | DshExecutor | Launches a pending Assignment: prepare command, Executor Session, assignment message | The free worker slots, none while paused | A passing failure of the model provider or the network runs again after 5 s doubling to 300 s, three times; any other failure, and a failed prepare command, fails its Ticket. One held by a pause or by full worker slots tries again after 5 s |
| `delivery` | DshExecutor | Hands a Ticket's waiting Inputs to its running Assignment, in order | 4, none while paused | 2 s doubling to 60 s; one that waits for a worker slot tries again after 2 s |
| `relay` | Sessions | Steers a worker's report or question, or a person's follow-up, into the main Session's turn | 1, in queue order | 2 s doubling to 60 s |
| `notice` | Sessions | Injects a notice into the main Session, recreating it first when missing | 1, in queue order | 2 s for each of the first three consecutive failures when the main Session cannot be resolved; from the fourth, the doubling schedule applies and health reports an error after three counted failures |
| `reply` | Outbox | Sends a message for a Channel through its Source, after the earlier messages of its Ticket to its conversation that have not failed three times; withdrawing the message cancels it | 1, none while paused | 5 s doubling to 300 s; one whose Source is off, or behind an earlier message, tries again after 5 s |

Each kind has a health entry under its name. It reports an error once one of its effects failed three times in a row, except `delivery`, whose failures show on their Ticket instead. Relays keep their order, and so do notices; a failed one holds back the later ones of its kind.

### Sources

Sources extend the host through `SourceKind`, defined in `src/sources/kind.ts`. A kind declares its identity, title, description, configuration `schema` and `fields`, derived `facts`, and `health` entries. Optional behavior includes `scope`, a `channel` (`allowed`, `send`, `link`), `threadContext`, `find`, `policy`, `environment` and `refreshLabels`.

`SourceRegistry` (`registry.ts`) owns registered kinds and stored instances, and implements the Engine's `SourceScope`. Registration claims health entries on `HealthBoard`; duplicate claims and reserved `sync:` names are refused. A SourceContext writes only through its registration's claimed entries, so reports after unregistration do nothing.

Registry configuration methods include `kind`, `instances`, `instance`, `validate`, `validatePolicy`, `policyPart`, `channelAllowed`, `declarations`, `environments`, `find` and `scope`. `find` asks each kind that supports search.

Generic code accesses Source behavior through the registry. `send(message, commands)` calls the kind's Channel and returns `sent`, `gone` or `waiting` if the kind is not installed. `link` resolves its Channel link. `threadContext` pairs a kind's reader with its configuration, or returns nothing when the kind has no reader. Invalid stored configuration disables the instance.

Plugins receive `SourceHost`: the registry and `context(kind)`. The kind itself uses a narrower `SourceContext`, built by `sourceContextOf` in `src/app/source-context.ts`.

That context supplies deployment and commands, setup readiness (`ready`, `configured`, `problem`), configuration, `receive`, `atomic`, and typed `state`. It also exposes Thread reads and metadata writes, Ticket reads and binding/closure commands, Trigger reads, `notify` through Outbox, and `report` for declared health entries.

### DshExecutor

`DshExecutor` (`src/executor/dsh.ts`) provides one Session and directory per Ticket. `start` and `deliver` enqueue `launch` and `delivery` effects. `stop` cancels the turn through `Store.afterCommit`, so a rolled-back end does not stop the worker.

`prepare(ticket, outcome)` supplies the Engine's `prepareTicket` hook: short name, directory, the repository a project row or the Execution settings name for this Ticket, and `ticketExecution` assignment text and orchestrator context. `workerSessionId(ticket.id)` derives the Session id.

`WorkerSlots` reserves capacity before a launch or a delivery that wakes an idle worker. A human message can use one slot beyond `maxWorkers`, and wakes have priority over launches. `activeCount` supplies panel load.

Transient provider and network failures get three retries. Launches use effect backoff; failed turns receive continuation messages after 15, 30 and 60 seconds. `inputMessage` renders each Input from current Ticket state, and `mandateInstructions` adds the matched-rule limits for inferred work.

`install` subscribes to Session events; `dispose` unsubscribes. A turn end normally reports waiting, except after readiness or while human action is required. Errors report failed. At startup, `resume` reports interrupted Assignments through `assignmentInterrupted` and requeues pending launches that do not wait for a person, oldest Ticket first.

### MasterAssessor

`MasterAssessor` (`src/app/assessment.ts`) lets the main Session assess proactive candidates. `request` queues an assessment effect; `release` drops cached state when its Eval ends.

Its `context`, `read` and `decide` methods serve `orchestrator_eval`, `orchestrator_eval_read` and `orchestrator_eval_decide`. They provide bounded Thread context through `SourceRegistry.threadContext` and decision submission. A kind without a context reader supplies only the Trigger and batch.

`assessmentOutcome` converts the model's answer for `Engine.decide`. Evals checks inferred acceptance against the current Policy again.

### Settings

`Settings` (`src/app/settings.ts`) reads and writes revisioned settings blocks. `current` and `view` read them; `save(block, value, revision, origin)` validates a save; `pause(paused, origin)` changes the separate `paused` setting.

Every save declares its origin: `panel`, `tool` or `sync`. Only `panel` can change the execution environment, which worker shells and the agent's git configuration come from.

A Policy-version change calculates `policyEffects`, records which Tickets were notified, and calls `Engine.policyChanged`. `syncable` and `sync(id)` refresh a Source's Policy part. `refreshLabels(id)` refreshes display names.

### Prompts

`Prompts` (`src/app/prompts.ts`) stores configurations as `Versions`. `current`, `version` and `history` read them; `validate`, `preview` and `save(value, baseRevision, source)` check and save them. `compose` and `skills` build Session text.

`builtInParts` lists override keys, roles, default text and required template placeholders. Each override stores team `text` and a `base`: the `builtInBase` key of its original default. Saves preserve that default under `KV.prompts.builtIn`. `defaultChanged` then reports changed defaults, their old text when available, and removed parts. A design Ticket's worker Session composes `runtime/design` and `runtime/design-work` in place of the worker parts and reads only the Communication team section; `preview` returns that assembly as `designer`.

Validation inherits an omitted base from the saved override, drops removed parts already present in saved data, and rejects blank text or other unknown keys. This allows the save tool to round-trip a configuration it read. `environmentSection` and `policySection` substitute template values once, using own keys only. Configurations without overrides use defaults.

### Sessions

`Sessions` (`src/app/sessions.ts`) manages DeepSeek Harness Sessions for the main Session and the Executor Sessions; a design Ticket's Executor Session composes the design prompt instead of the worker one and keeps only the read-only tools plus the host's design writer and read-only repository clone, never the file, shell or subagent tools. `ensure` creates a Session with its role's model. Recovery recreates a removed main Session under its recorded id, with the router preset, and shares one in-flight attempt across concurrent callers; it also restores the durable sidebar workspace group. `install` follows agent events and registers prompts, skills and tools for managed Sessions.

`prompt` delivers once per request id. A missing main Session is recreated before delivery, so removing the Session in the Web GUI does not leave incoming messages unanswered. `relay` and `notify` enqueue main-Session messages handled by the `relay` and `notice` effects; a notice whose Session cannot be resolved yet reschedules without dropping the queued row. `src/app/notices.ts` defines their content; `delivery` checks whether a message arrived.

Each model request binds the Session to the current prompt revision. The revisions it used are stored durably: `promptVersion` identifies the active one and `mayRead` restricts which versions a worker can inspect. Registrations are tracked in one map per agent.

`status` and `promptVersion` serve prompt pages. Saves go through `Prompts.save` and notify the main Session. `modelRetry` exposes model-budget retry state.

### Glue

| Glue | Translates |
| --- | --- |
| `src/app/runtime.ts` | The composition root: builds the parts with the interfaces they use, registers the routes and the Source host, posts a Ticket's question where the person wrote, ends the Thread's live Tickets for a Source's `/stop`, runs the startup repair, and starts and stops dsh-superagent |
| `src/app/notices.ts` | Domain events and worker reports into notices and relays for the main Session |
| `src/app/review.ts` | A Ticket's workspace into the git facts of its review: branch, commits since its launch base, changed and uncommitted files, the lines a later commit changed for a review note; and its merge, rebase, push and cleanup operations |
| `src/app/pr.ts` | The PR body a ready Report carries: its eng-pr sections checked, its file committed as `.dsh-superagent/pr/<ticket-id>.md` on the Ticket branch, the commit refreshed after a rebase, and the derived body that names what an older report left out |
| `src/app/tools/main.ts`, `src/app/tools/executor.ts` | Tool arguments of the main Session and the Executor Sessions into calls of the core classes, and their results into cards |
| `src/app/http.ts`, `src/app/views/`, `src/app/api.ts` | HTTP requests into calls, and Store reads into the panel's views; `api.ts` types every route for the panel |
| `src/app/resources.ts`, `src/app/links.ts`, `src/app/cards.ts` | Resource names into reads, source messages into links, records into compact cards for models |
| `src/sources/feishu-im*.ts`, `src/sources/local.ts`, `src/sources/poll.ts` | dsh-im Feishu events and local requests into Triggers and Thread facts, and messages into dsh-im calls |
| `src/deployment.ts`, `src/setup.ts`, `src/infra/` | Machine configuration and setup problems, CLI transport, the agent's process environment |

## Dependency rules

- **Explicit, narrow dependencies.** Each class receives an interface that names what it uses, mostly as `Pick` types of other classes: `ExecutorHost`, `AssessorHost`, `SessionsHost`, `SettingsHost`, `SetupHost`, `PassesHost` and `OutboxHost` for the core classes, and `HttpHost`, `MainToolsHost`, `ExecutorToolsHost`, `ResourceHost`, `LinkHost` and `SourceContextDeps` for the glue, with the Engine as the `Pick` of the role that calls it. The Runtime passes itself only behind such an interface. A Source plugin injects the `orchestrator` service, which its type names as a `SourceHost`: the registry and `context(kind)`; its kind's code sees only its `SourceContext`.
- **What may import what.** `src/core` imports nothing outside itself apart from Node's hashing, and does no I/O. `src/sources` imports nothing from `src/app`. The panel imports only types from the host side, and the plain values of `src/admission.ts`, `src/limits.ts`, `src/setup.ts`, `src/navigation.ts`, `src/sources/host.ts`, `src/core/errors.ts`, `src/core/reasons.ts` and the filter lists of `src/app/api.ts`.
- **One writer per state.** Each kind of state has one writer, and the others read it or ask that writer.

  | State | Writer |
  | --- | --- |
  | Triggers, Threads, Decisions, Tickets, Assignments | Engine |
  | A Source's read positions, and the meta it keeps on its Threads (`label`, `url`, `facts` and its own keys) | That Source, through `SourceContext` |
  | Settings and their history | Settings |
  | Prompt versions | Prompts |
  | Effect rows | Effects |
  | Outbox receipts | The Outbox: the Engine's messages and Sources' `notify` go through its `send`, and its `reply` effects mark them |
  | A health entry | The part that claimed it on the `HealthBoard` (`src/infra/health.ts`), which refuses a second claim: `runtime` the Runtime, which Passes report through, `evals` the Runtime after each pass, `models` Sessions, each effect kind Effects, `worker` the DshExecutor, a Source kind's entries the SourceRegistry for that kind's Source, `sync:<id>` Settings |

  A Source changes a Ticket only through `SourceContext.tickets.bindThread` and `threadClosed`, which call the Engine.
- **Requests and facts.** A method that asks for something is named by an imperative verb and its object, such as `stopTicket` or `bindThread`, and may be refused; a method that records what an adapter did is named in the past tense, such as `assignmentStarted` or `deliveryFailed`. Each host receives the Engine as the role type it needs.
- **Typed fields, and Source data under the Source.** The code reads typed fields of Tickets and Mandates. A Source keeps nothing on a Ticket: which of its Threads a Ticket follows is the Ticket's `follows`, and what it keeps about a Trigger or a Thread is in their `meta`.
- **Fixed refusals.** A refusal a person or an agent can cause is a `UserError(code, values)` from `USER_ERRORS` in `src/core/errors.ts`. The management API answers a `missing` code with 404 and the others with 400, and the panel words each code in its language. Setup problems are `SetupError` codes (`src/setup.ts`) and fixed health texts `HealthCode`s (`src/sources/host.ts`), worded the same way.
### Source-specific dependencies

Some generic modules still refer directly to Feishu:

- Outbox applies the Feishu chat word limit.
- `src/app/links.ts` resolves Feishu message links through dsh-im and `repliedTo`.
- `src/app/resources.ts` serves the `feishu-im/` originals.
- Sessions and Prompts register the built-in Feishu skill.


## Modules

| Path | Responsibility |
| --- | --- |
| `src/index.ts` | The main plugin entry: reads the machine settings, starts the Runtime, and gives it the restart that a save of a Source's account uses |
| `src/deployment.ts` | The plugin `Config` and `Machine`; `machineOf` reads them, records the repository this installation runs from, and names where a key an older version used has moved. The code names no person, account or organization |
| `src/installed.ts` | The directory this installation runs from and the git working tree that contains it, which is the default repository a Ticket gets a worktree of when no project, setting or prepare command names another |
| `src/setup.ts` | Setup problems: `SetupError`, with a code, the place that fixes it and the English text the log, the main Session and the panel share |
| `src/policy.ts` | The Policy: the settings schemas by block, the Policy version, the gate and Mandate revalidation |
| `src/admission.ts` | The admission table's values, each cell's options and defaults, shared with the panel |
| `src/limits.ts` | The limits of the values a person sets, which the settings schemas check and the panel's fields offer |
| `src/kv.ts` | `KV`: every family of `kv` records with its key, its value's type and its owner, and the `Key` and `Family` types the Store and `SourceContext.state` take |
| `src/navigation.ts` | Opens a DeepSeek Harness Session from the panel once the host's catalog lists it |
| `src/core/model.ts` | The domain types, among them the typed Ticket and `MandateBasis`, with `threadKey`, `ticketOutcome`, `reached`, `followupOwners`, `settled`, `waitsForPerson`, `liveTicket`, `runningAssignment`, `latestAssignment` and `latestReport` |
| `src/core/ports.ts` | The ports: `Repositories`, `Policy`, `SourceScope`, `Assessor`, `Executor`, `Outbox`, and the domain events |
| `src/core/engine.ts` | The Engine, the core's entry point, and the role interfaces `EngineForSources`, `EngineForMainSession`, `EngineForPeople`, `EngineForSettings` and `EngineForExecutor` |
| `src/core/part.ts` | `EnginePart`, the base of the Engine's parts, and `EngineOptions` |
| `src/core/design.ts` | `designQuestion`, `designQuestionOf`, `designTitle` and `isDesignRequest` for the `设计：` prefix and its question, `designHandoffAction` for the exact `合并` and `按清单做` replies, and `designSessionPhase`, the design session's state from the Ticket's facts |
| `src/core/intake.ts` | `Intake`: Triggers from Sources, to their Tickets and, unless a person's message reached one, to Eval |
| `src/core/evals.ts` | `Evals`: the Evals of Threads and their Decisions |
| `src/core/tickets.ts` | `Tickets`: the Ticket lifecycle, the Threads a Ticket follows, Subscriptions and Inputs |
| `src/core/assignments.ts` | `Assignments`: the Executor's facts and its workers' Reports |
| `src/core/replies.ts` | `Replies`: the Engine's Channel writes |
| `src/core/stage.ts` | `ticketStage` and `canRetry`: the Ticket stages of [003 Execution](003-execution.md) |
| `src/core/errors.ts` | `UserError` and `USER_ERRORS` |
| `src/core/reasons.ts` | `Reason`, `REASONS` and `reasonText`: why the core recorded a Decision or set a Trigger aside, by code |
| `src/core/ids.ts` | `key`: ids derived from their inputs, equal for equal inputs |
| `src/core/memory.ts` | `MemoryRepositories`: the Store's repositories in memory, in the Store's order and with its nested rollback, for domain tests |
| `src/core/index.ts` | The core's exports |
| `src/app/runtime.ts` | The Runtime, the composition root, with its start and stop |
| `src/app/setup.ts` | Setup: the worker environment and command shims it writes, and the readiness they gate |
| `src/app/passes.ts` | Passes, the pass scheduler |
| `src/app/outbox.ts` | The Outbox: the Engine's `Outbox` port, the receipts and the `reply` effects that send them |
| `src/app/design.ts` | `DesignIntake`: the main Session's typed messages into design requests when they open with `设计：`, recorded once through the local Source, and its exact design-handoff replies into the host's merge and import |
| `src/app/design-artifacts.ts` | The host's design writer: validates one structured submission, renders the spec, glossary entries, ADR triplet and handoff manifest at their fixed paths, and commits exactly those files, restoring the previous content when git refuses |
| `src/app/design-repos.ts` | The design session's read-only repository clone: checks the repository and its protocol, runs one depth-1 single-branch clone with the operator's git configuration, caches the checkout under the Ticket's clone directory outside its worktree, and returns its path and commit |
| `src/app/design-handoff.ts` | A completed design's handoff: the conclusion line from the host's manifest record, the dependency order and frontier, and the design Tickets whose merge or import an exact reply asks for |
| `src/app/design-skills.ts` | The design session's engineering skills by phase: resolves each name through the Session's catalog, returns the shipped body, records the winning provider and source, refuses a missing, shadowed or unreadable skill with the person's options, and gates a phase's submissions and questions until its skills loaded |
| `src/app/notices.ts` | The main Session's notices and relays: `eventNotice`, `reportRelay`, `resultRelay` and `followupRelay` |
| `src/app/notifications.ts` | Panel notifications recorded from Ticket attention and ending events, and from merges, reverts, required reviews, failing checks and pushes, newest first, with read and read-all |
| `src/app/merge-queue.ts` | The merge queue a person asks for: the Tickets waiting for their turn in order, enqueuing, cancelling, retrying a failed entry, the gate a failure names so one whose dependency merged or review was approved is retried by the host, taking the next one that has not failed, and a Ticket's place |
| `src/app/store.ts` | The Store, and `Receipt`, a message of the outbox |
| `src/app/store-read.ts` | `storeReads`: the Store's read queries for the views, the tools and the Sources' polls, which never write |
| `src/app/repair.ts` | The startup repair for records an earlier version keyed wrongly: a Feishu Topic Thread recorded under its Topic id is re-keyed to the message that opened the Topic and merged with the Thread already recorded there |
| `src/app/effects.ts` | Effects |
| `src/app/versions.ts` | `Versions`: a record kept as numbered snapshots with a pointer to the current one, for the settings and the prompts |
| `src/app/cache.ts` | `TextCache`: texts kept in memory within a size, the least recently used dropped first |
| `src/app/settings.ts` | Settings |
| `src/app/settings-history.ts` | `policyHistory`: each saved settings revision with what it changed from the one before |
| `src/app/prompts.ts` | Prompts, `builtInParts`, the built-in parts a team may override, and `promptParts`, the order of a role's prompt sections |
| `src/app/context.ts` | The built-in prompt text, read from `prompts/`, and the transcript entries Sessions read |
| `src/app/skill-files.ts` | Packaged text: `promptFile`, which joins a file's one-sentence lines into paragraphs, and the bundled skills |
| `src/app/sessions.ts` | Sessions |
| `src/app/delivery.ts` | `AgentDelivery`: delivers a message to a DeepSeek Harness agent once per request id, also across a restored Session |
| `src/app/retry-health.ts` | `RetryHealth`: which Sessions wait on a model budget retry, for the `models` health entry |
| `src/app/role-models.ts` | Resolves the Eval and Executor models, and seeds a new Session with its role's model |
| `src/app/assessment.ts` | The MasterAssessor, the assessment schema and the window `orchestrator_eval` answers |
| `src/app/handoff.ts` | The handoff manifest: `parseHandoffManifest` turns `docs/specs/<feature>/superagent.yml` into the feature, spec path, source and ticket creation plan in manifest order, resolving `depends_on` keys and rejecting malformed YAML, missing, unknown or malformed fields, duplicate keys and worktree names, and unknown, self or cyclic dependencies |
| `src/app/handoff-import.ts` | The handoff import plan: `planHandoffImport` maps each manifest entry to the Ticket imported before or one to create, in dependency order, and refuses a whole manifest for a changed or dropped entry, a changed source, a spec that does not exist, a feature that does not match its directory, or an id another request holds; `handoffRequest` restates an entry for its Ticket's request and worker |
| `src/app/dispatch.ts` | The handoff dispatch: one person's authorization per manifest feature, the frontier Ticket it may start, the starts it records, the stops on a question or two failed reports, revocation and re-authorization, and the view the tool and management API read |
| `src/app/worktree-name.ts` | The rule for a Ticket's short English worktree name: 1–4 lowercase kebab-case words and at most 32 characters, as the assessment schema, the handoff parser and the executor's launch check share it |
| `src/app/execution-environment.ts` | The execution environment: its variables, a Ticket's values, the directory root and the lines of the prompt section, which `src/app/prompts.ts` fills into its template |
| `src/app/source-context.ts` | `sourceContextOf`: each Source kind's `SourceContext` |
| `src/app/links.ts` | `sourceLink`, the page of a Trigger's message, and `candidateCard` |
| `src/app/cards.ts` | Compact cards of Triggers, Tickets, Threads and Decisions for models, the ticket details' PR body metadata, review, notes and checks, the closed set of ticket card states `TICKET_STATES`, and `textPage` |
| `src/app/resources.ts` | `RESOURCES` and `readResource`: what `orchestrator_read` reads, for each role, including a ticket's PR body, review notes and the per-file summary of its diff |
| `src/app/tools/tool.ts` | The `Tool` type, `readTool`, the `orchestrator_read` of both roles, and `AcknowledgementSchema` |
| `src/app/tools/main.ts` | The main Session's tools |
| `src/app/tools/executor.ts` | An Executor Session's tools |
| `src/app/http.ts` | The `/orchestrator/api` routes: the same-origin check, request limits and one status per kind of failure |
| `src/app/review.ts` | A ticket workspace's git facts at its end: branch, commits since the launch base, changed and uncommitted files, and the notes' anchors moved through later commits or marked when their own lines changed; rebase onto the repository branch, a typed rebase conflict, fast-forward, squash and merge-commit strategies that report the commit and repository they leave and carry the Ticket's message, a typed revert with its conflict, a push to the named upstream, and worktree removal |
| `src/app/pr.ts` | The eng-pr body a ready Report carries: the section, door and evidence checks, the `.dsh-superagent/pr/<ticket-id>.md` file committed on the Ticket branch, the commit refreshed after a rebase, and the derived body that names what an older report left out |
| `src/app/check.ts` | The executor's checks in a ticket workspace: one command per line, each optionally named, run in order with pass/fail, exit code and captured output, combined into the record a merge gates on, and whether it blocks a merge |
| `src/app/worktrees.ts` | The Workspace sidebar presentation of a Ticket's checkout: the Ticket title, the worktree subtitle and display parent while it runs, the finished or running state after an ending, the removal that follows discarding or cleaning the checkout, and the startup adoption of checkouts recorded before this presentation existed |
| `src/app/webhook.ts` | A local Ticket's question or ending as a best-effort JSON POST to the configured webhook |
| `src/app/api.ts` | `Api`, every route with its parameters, query, body and response, and the filters of the lists; it imports only types, so the panel bundles it |
| `src/app/views/text.ts` | The two forms of a view's text: `preview`, plain text on one line, and `markdown` without HTML; `plain` and `readable` |
| `src/app/views/records.ts` | The rows the views share: Triggers, Tickets, Threads, Decisions and Channel links, and `ownersOf`, the owners of follow-ups as one request reads them |
| `src/app/views/tickets.ts` | The Ticket lists by stage, a Ticket's page, the Mandate basis facts and the Executor's load |
| `src/app/views/threads.ts` | The Thread lists, a Thread's timeline, the search and the Decision list |
| `src/app/views/sources.ts` | The Source status: each Source instance's state, its last day's counts, and what it filtered and dropped in that day |
| `src/app/views/settings.ts` | The settings page's view: each block with its revision, each Source's settings with its kind's form, and the execution environment |
| `src/app/views/overview.ts` | The overview: Tickets that need a person, problems, the last day's flow and the Executor's load |
| `src/executor/dsh.ts` | The DshExecutor, `WorkerSlots`, `ticketExecution`, `inputMessage` and `mandateInstructions`; a new Ticket directory is prepared by its configured command or as a linked worktree of the Ticket's repository, which is its project row's, else the Execution settings' path, else this installation's |
| `src/executor/background.ts` | A worker's background work in DeepSeek Harness, the shell jobs its Session owns (`ctx.jobs`) and its subagents (`ctx.subagents`): `runningJobs`, `untilQuiet`, `killJobs`, `collectJobs`, `stopSubagents`, `stopBackground`, `until`, and `cancelled`, the workers whose turn a stop of their subagents cancelled |
| `src/infra/commands.ts` | `Commands`, the CLI transport: `run` and `git`, with the time limit and abort signal of the deployment; `CliError` carries the code a command's output reports, and a command that prints nothing fails with how it ended, never with its arguments |
| `src/infra/environment.ts` | The agent's process environment: command shims, the isolated git configuration and its empty credential helper, `runAsWorker`, and the checks of the environment and of a Ticket's directory |
| `src/infra/paths.ts` | The package's root, where packaged files are |
| `src/infra/text.ts` | Word counts and the chat message limit, `fill` and `sameName` |
| `src/infra/health.ts` | The `HealthBoard`, every part's health entry, each claimed by its one writer |
| `src/sources/kind.ts` | The `SourceKind` protocol |
| `src/sources/registry.ts` | `SourceRegistry` |
| `src/sources/host.ts` | `SourceHost`, `SourceContext`, `Health`, `health` and the fixed health texts |
| `src/sources/poll.ts` | What a polling Source shares with Feishu: `POLL_HORIZON_MS`, `polled`, `cursorAt`, and `pollThreads`, which keeps a failure on its Thread as `pollError` |
| `src/sources/feishu-im.ts` | The dsh-im-backed Feishu kind and plugin entry, exported as `./feishu-watch`: its Trigger mapping, checked replies, bounded Thread context with its statuses and mapped page body, reads of one related or neighbouring message, image and file reads, labels, the `/stop` control message that ends the Thread's Ticket instead of becoming work, and the handoff consumer that reports a failed message in the Source's health; its context windows keep the Source's own answers and a recalled message's place as a bodiless `deleted` entry |
| `src/sources/feishu-im-loops.ts` | The dsh-im-backed Feishu loops: chat history backfill, Topic recovery and subscribed-thread polling |
| `src/sources/feishu-image-groups.ts` | Consecutive standalone-image grouping: which Thread root an image joins, and when a sender's image run ends |
| `src/sources/dsh-im.ts` | The typed same-Host dsh-im intake service used by the Feishu Source, including the refusal codes its reads report (`stale-route`, `message-deleted`, `message-unavailable`) and the history options that keep a window's own answers (`includeSelf`) and recalled placeholders (`includeDeleted`) |
| `src/sources/feishu-shared.ts` | What the dsh-im-backed Feishu Source and the app share: `SOURCE`, `feishuTriggerId`, `withMentionNames`, `feishuChatLink`, and the image and file key extractors |
| `src/sources/admission-context.ts` | The bounded window an assessment starts from: the first pages of a Trigger's Thread, read through its kind, and the messages around the Trigger |
| `src/sources/local.ts` | The local ticket kind and plugin entry, exported as `./local`: a request from the panel, or a follow-up on its Thread, becomes a Trigger, and the archive Markdown file receives both the person's messages and the Channel's replies; `seedPolicy` saves the operator the kind's default Policy part names |
| `src/client/index.tsx` | The client plugin entry: the sidebar entry, the main panel, the desktop-notification watcher and the page in DeepSeek Harness's Plugin Manager |
| `src/client/notify.ts` | The desktop notifications for a Ticket that starts waiting on a person or ends, and the choice to turn them on |
| `src/client/diff.ts` | Reads a review patch into rows that carry the file line each one occupies, so a note can anchor on the line a person clicked |
| `src/client/app.tsx` | The panel: header, search, glossary, tabs and the page of the current route |
| `src/client/provider.tsx` | What every page reads from its host: copy, calls, navigation, notices, the state poll, the directory picker a person browses with, and `restart`, which reads the state quickly while dsh-superagent restarts |
| `src/client/picker.ts` | The host directory picker, read by its nested service name so a deployment that mounts none leaves the path fields to typing, and which half of it the deployment composes |
| `src/client/directory-browser.tsx` | The directory chooser the path fields use: the OS chooser when composed, else an in-panel dialog over the host's listing primitives |
| `src/client/api.ts` | Calls and polls of the management API, typed by `src/app/api.ts`, and the Decision filters of the Eval status |
| `src/client/route.ts` | The tabs, the settings groups, the typed routes that `parseRoute` reads, and the route memory with the settings group opened last |
| `src/client/overview.tsx` | The overview |
| `src/client/source.tsx`, `trigger.tsx`, `eval.tsx`, `execution.tsx` | One file per stage: its status, and its settings where it has some |
| `src/client/thread.tsx`, `ticket.tsx` | The record pages: a Thread with its timeline, and a Ticket with its authorization, Inputs and Assignments |
| `src/client/settings.tsx` | The Settings tab: the group navigation and the group on screen |
| `src/client/settings-kit.tsx` | The building blocks of settings blocks: the settings the stage groups share, `useBlockDraft`, the fields, among them a Source kind's, the choice filter a rows column's `pattern` applies, and the history of saves |
| `src/client/prompts.tsx` | The Prompts settings: the page owns the view it read and its editor the draft, and the Edit, Full prompt and History tabs render from them; a built-in part's editor shows a changed default and keeps or drops the override |
| `src/client/prompt-config.ts` | The prompt configuration by section, by the team sections, skill names, built-in parts (`part/<key>`, with `withOverride`) and part headings the prompt views give, and the line diff of the full prompt, as pure functions |
| `src/client/deployment.tsx` | The Deployment settings, also shown in DeepSeek Harness's Plugin Manager |
| `src/client/draft.tsx` | Settings drafts: `draftReducer`, their states and their merge with a newer saved revision, `saveBarText`, the save bar's line, and the save bar |
| `src/client/controls.tsx` | Local copies of DeepSeek Harness's controls, which follow its markup, keyboard behaviour and design tokens, since the bundle does not import `@deepseek-ai/dsh-client-ui-primitives`; they read no context |
| `src/client/widgets.tsx` | The small components the pages share, which read the panel's context: sections, page heads, load states, times, links, confirmed actions, the setup check and Markdown |
| `src/client/rows.tsx` | The rows the pages share: a Ticket, a Thread and a Decision, a Thread's chip, and the folding of runs of automated messages |
| `src/client/markdown.ts` | The Markdown subset of reports and questions, and the bare addresses in messages, as blocks and inline parts |
| `src/client/text.ts` | Copy by key and the wording of domain values, reasons, senders and times |
| `src/client/marks.ts` | The marks of the states the views classify: a Ticket's or a Thread's stage, a Source's state and a Decision's outcome, each as a dot, an icon, a tone and a label |
| `src/client/locales.ts` | All copy in both languages, and the glossary of [001 Domain model](001-domain.md) |
| `src/client/client.css`, `css.d.ts` | The panel's stylesheet, loaded as text |

`src/sources/feishu-im.ts` and `src/sources/local.ts` are also the entries of the Source plugins, built by `tsdown.config.ts` and exported in `package.json` as `./feishu-watch` and `./local`. The bundle's `cordis.patch.yml` inserts the three plugins, with the dsh-im-backed Feishu Source and local tickets on.

## Tests

| Test | Covers |
| --- | --- |
| `tests/core-engine.spec.ts` | Domain rules on in-memory repositories: receiving, Eval, fan-out, resume and stop, interrupted Assignments, the pause, Policy changes, reports and outcomes, attaching, replies, failed deliveries and dismissed problems, dependencies that optionally hold the first Assignment, design requests that open design Tickets without an assessor, and the design interview's question lifecycle, phases after an answer or Retry, and withdrawn questions |
| `tests/design-intake.spec.ts` | The orchestration session's design intake and the design session: a typed `设计：` message opens a marked design Ticket without a candidate, ordinary messages and relays open none, the design Ticket reads the design prompt and its structured-submission contract (the phase skills loaded through `orchestrator_design_skill`, the glossary, the ADR triplet, the spec path, and the slice proposal that precedes the handoff manifest, including its split across questions and the separate final confirmation when it exceeds one question), three question-and-answer rounds reach the same persistent Session through `orchestrator_answer`, a Feishu answer arrives through its own Thread, an interrupted Assignment resumes it, a person's stop abandons it and refuses further questions and answers, and a later request opens a new design Ticket |
| `tests/stage.spec.ts` | The Ticket stages, row by row |
| `tests/policy.spec.ts` | Source scope, the gate, the admission table, Mandate revalidation, the Policy version and assessment outcomes |
| `tests/registry.spec.ts` | `SourceRegistry`: instances, validation, Policy parts, Channels and Thread context |
| `tests/sources.spec.ts` | The Source context: a kind's own health entries, Thread meta patched as it is now, and an instance's configuration |
| `tests/local.spec.ts` | The local ticket Source: archiving a panel request, its Trigger and Thread, the replies appended to the same file, idempotent creation, the command-line inbox, a project row's execution root, repository and prepare command, the ending and reopening recorded in the archive, the Policy part it seeds, and the archive defaults |
| `tests/pr-body.spec.ts` | The PR body on a real local Ticket in a temporary repository: the same eng-pr text on the branch, in `ticket/<id>/pr` and in the report, the no-UI `Not applicable` statement, the derived body for a report that carried none, the body commit kept through a rebase and a fresh approval after a late commit, a crash repair recapturing the review at the body commit, and the merge gate still refusing before review |
| `tests/review.spec.ts` | A ticket workspace's review and delivery: the committed diff split into files with their statuses and counts, branch, commits since the launch base, changed and uncommitted files, a non-git directory, the notes' anchors moved through later commits or marked when their own lines changed, fast-forward, squash and merge-commit strategies, a revert of each and the conflicts and refusals it reports, rebase after the repository moved, a conflicted rebase that aborts, the fork point a rebased or merged branch is reviewed from, a push to the named upstream or its refusal, a push of a reverting commit, the working-tree root of a subdirectory or a non-repository directory, and removal of a linked worktree |
| `tests/merge.spec.ts` | Merging from the main Session: a merge queue drained in order, one entry that cannot land and waits with its reason, one retried by the host once its dependency merged, one re-queued to clear it, one whose Ticket moved on and is dropped, one whose Ticket was resumed and keeps waiting, a cancelled and a skipped entry, a queue paused by a check that failed on the merged target, the check run on the merged target, a revert of a recorded merge and its conflict, a revert that pushes its commit, a push after a revert, the panel notifications a merge, a revert and a given-up standing merge leave; the automatic rebase when the repository moved, the check run before merging, a failed check that stops the merge, a conflicting rebase handed to the worker or kept as a report for a stopped Ticket or a paused Policy, a branch that needs neither, a branch that changed after its review and clears the approval that no longer covers it, the default cleanup, the worktree a person kept, the worktree an uncommitted change kept, and the push, the message a squash or merge commit carries, a waiting start dependency started by the merge, the interface and commit the record keeps, and a standing merge request that runs, waits with a growing wait without using up its attempts on a gate another Ticket or the person opens, gives up, and is cancelled or withdrawn by a stop; a stopped Ticket refused by the queue, a standing request and an automatic merge, while an explicit merge still runs |
| `tests/check.spec.ts` | The workspace checks: the `name: command` lines, each run's pass/fail with exit code and environment, the combined record, truncated output, and the merge gate |
| `tests/worktrees.spec.ts` | The sidebar presentation of a Ticket's checkout: the Ticket title and worktree subtitle, the repository parent and its absence, a finished entry that folds into the parent, a checkout directory that is gone, the title a rename leaves, and the startup adoption of a checkout recorded before the presentation existed |
| `tests/webhook.spec.ts` | The webhook POST and a non-2xx answer |
| `tests/notify.spec.ts` | Which Ticket changes deserve a desktop notification, which inbox events it announces, and which stay quiet |
| `tests/notifications.spec.ts` | The panel inbox: newest first, unread count, one or all read |
| `tests/commands.spec.ts` | CLI calls with the deployment's environment, and the errors they report |
| `tests/feishu-im.spec.ts` | The dsh-im-backed Feishu Source: event-to-Trigger mapping, scope and policy, checked replies, bounded Thread context with its statuses, own answers and recalled placeholders in the window, the chat around a message (including one whose source no longer resolves), image and file reads from any message, a failed message kept in health, the `/stop` control message and what it answers, Topic recovery its subscribed Threads do not cover, consecutive images recovered into one Thread without a forged reply route, bot/chat labels, the `feishu-im/` resource page, a Trigger written before the handoff answering `unavailable` and settling its replies as `gone`, and handoff consumer registration and release |
| `tests/feishu-image-groups.spec.ts` | Which standalone images join one Thread, how a gap or another sender starts a new run, and how a non-image message ends it |
| `tests/admission-context.spec.ts`, `tests/feishu-image.spec.ts` | The Thread window of assessments, and the Feishu attachment keys a message text names |
| `tests/assessment.spec.ts` | What the MasterAssessor keeps per Eval, and when it lets go |
| `tests/handoff.spec.ts` | The handoff manifest: the confirmed checkout sample parsed in manifest order with acceptance passed through and its source defaulting to a spec, a retrospective manifest parsed as `retro`, and malformed YAML, missing, unknown or wrong-typed fields, an unknown source, invalid and duplicate keys and worktree names, and unknown, self and cyclic dependencies each rejected with their reasons |
| `tests/handoff-import.spec.ts` | Importing a handoff manifest: the plan's dependency order and correction notes, reuse of an identical earlier import, changed, dropped, empty, feature-mismatched, missing-spec and source-re-marked manifests refused whole, a relative spec refused when no repository is known, a repository set to one directory inside the working tree still resolving the documented manifest and spec paths from its root, the Ticket each entry maps to with its request and gates, blocked work held from starting, the repeated import creating nothing, and the management API answering the same import and its conflicts |
| `tests/retro.spec.ts` | A retrospective's handoff: the committed retro manifest imported as environment Tickets marked `retro`, the dependency start gate on an entry that needs the cookbook page, the source filter, the Ticket page and the Ticket resource reading the marker, and the same review gate refusing an unapproved merge before approving it |
| `tests/dispatch.spec.ts` | The handoff dispatch: a manifest file under `docs/specs` authorized through the import starts its frontier one entry at a time, a chain advances only as dependencies merge, an independent entry waits for the running one, a structured question and two failed reports of the same Ticket stop it, a revocation leaves the running Ticket and starts nothing, the status names the scope, authorizers and stop reason, and a later authorization continues the feature |
| `tests/design-artifacts.spec.ts` | The host's design writer: a complete spec, glossary entries, ADR triplet and manifest written at their fixed paths and committed; an empty spec section, a duplicate glossary term, an ADR body with a heading, a relative link or a loose list, and a bad manifest entry refused with nothing written; a failed commit restoring the previous files; and the ADR pairing record matching the repository's pairing gate |
| `tests/design-handoff.spec.ts` | The exact `合并` and `按清单做` replies: only the whole message, the requester and the Thread that asked for the design apply; the ordinary merge and import refuse a design Ticket and its manifest; the design branch merges without an implementation review; an import waits for the merge; the landed manifest must match the conclusion; a decoy wording imports nothing; an abandoned design keeps host-written artifacts; a path-shaped feature slug, a one-language ADR, a glossary entry missing a field and a manifest with empty acceptance write nothing; and a real tool registry shows no write, edit, shell or subagent tool after the design restriction |
| `tests/design-skills.spec.ts` | The design session's skill phases: the shipped `eng-grilling`, `eng-domain-modeling`, `eng-to-spec` and `eng-to-tickets` bodies loaded with their provider and source, a missing skill, a same-name personal copy refused until the requester's exact answer arrives as a person-originated Input with a local relay accepted only as the unverified exemption, an unreadable body, the recorded load with its allowing requester and answer route, and the phase gate on each artifact kind |
| `tests/design-repos.spec.ts` | The design session's read-only clone: a repository cloned at the remote HEAD or a branch, the cached checkout reused, `refresh` picking up a newer commit, a corrupt checkout cloned again, and a URL with an unsupported protocol or an embedded credential refused without running git |
| `tests/design-e2e.spec.ts` | The design flow of `docs/006-deployment.md` in a `git clone --shared` copy of this checkout and a temporary state directory: both prefix colon widths, leading whitespace, a no-space Feishu mention and the panel form becoming an implementation Ticket, the interview phase's shipped skills loaded and recorded with a spec refused before its skill, the read-only design tool surface, refused incomplete content with no file or commit, the interview answered through the orchestration relay and the panel reply box, host-written and committed glossary, ADR triplet and spec, a five-slice proposal shown in two labeled parts with a separate final confirmation and no manifest before it, a manifest carrying only `feature` and `tickets` with a session-chosen `spec` refused and the host-derived YAML compared field by field with the importer, the host-derived conclusion, the exact `合并` and `按清单做` replies with decoy wording, another person's real Feishu reply, an import before the merge and the ordinary tools refused, two independent roots started one at a time, the design branch merged with its archive record and five Tickets imported with both dependency gates, the frontier started, and the repository pairing gate run on the landed documents |
| `tests/handoff-rehearsal.spec.ts` | The whole handoff chain in an isolated temporary repository: a design session's spec and manifest parsed and imported into Tickets under one authorization, dependency edges refused when they name an unknown key or close a cycle and dependent entries held by the start gate, the frontier dispatched entry by entry as each merge lands, each Ticket reviewed through the main Session and merged by display number with the review gate refusing an unreviewed change, and a retrospective manifest imported as environment Tickets through the same gates |
| `tests/background.spec.ts` | Waiting for a worker's shell jobs and subagents: an end that woke it, and a host that stops |
| `tests/bundle-patch.spec.ts` | The bundle's patch, read as DeepSeek Harness reads it, and the agent preset of Executor Sessions it defines |
| `tests/effects.spec.ts` | The effect queue: coalescing, limits, retries with backoff, health and shutdown |
| `tests/passes.spec.ts` | Passes: one at a time, the ones asked for during a pass run as one after it, and the runtime health a failed pass reports |
| `tests/outbox.spec.ts` | The Outbox on a running Runtime: messages wait while processing is paused or their Source is not installed, and a reply to a Trigger written before the handoff is dropped as `channelGone` |
| `tests/cache.spec.ts` | `TextCache` |
| `tests/queue.spec.ts` | The latest settings notice, kept once by the effect queue while the main Session cannot take it |
| `tests/followups.spec.ts` | A person's follow-up on a Ticket's Thread: its notice to the main Session, the tools that act on it, what a burst costs; a worker's hand-back and context follow, and the main Session's note |
| `tests/health.spec.ts` | One health entry per part, each cleared by its own next success |
| `tests/delivery.spec.ts` | `AgentDelivery` |
| `tests/retry-health.spec.ts`, `tests/role-models.spec.ts` | Model budget retries, and the models of the two roles |
| `tests/runtime.spec.ts` | The whole application on a simulated DeepSeek Harness host, through tools and HTTP; recovery of a deleted main Session, concurrent recreation, notice retry and health reporting, and cleanup of a Session minted while the old id was still being deleted |
| `tests/session-mirror.spec.ts` | Binding the orchestrator Session to the Feishu chat of the latest trigger, and suppressing the mirror when `orchestrator_reply` already answered |
| `tests/tools.spec.ts` | The Sessions' tools: what `orchestrator_read` reads for each role, including a ticket's notes, review summary and check, and the shapes and checks of the other main Session tools |
| `tests/chat-tools.spec.ts` | A request and an answer the main Session records from its own conversation, a ticket the answer resumes, a controlled merge with its cleanup and push options, several Tickets queued, retried and dequeued from chat, stopping a Ticket and withdrawing its queued merge, its discard, an approval and note resolution, a check rerun, the waiting list's outcome, a revert recorded from chat, a standing merge request and its cancel, a dependency recorded from chat, and the refusals for another Source's ticket, a disabled local Source and an empty operator list |
| `tests/runtime-concurrency.spec.ts` | Work that overlaps: Triggers during a pass, Tickets that change during deliveries and launches |
| `tests/http.spec.ts` | The same-origin and loopback checks, the status of each kind of failure, the body limit, path parameters and queries, and a refused note range kept as a structured error |
| `tests/settings.spec.ts` | Settings saves that race a model or account check, a Policy sync that a save outran, and the refusals of the pause, a sync and a block |
| `tests/review-gate.spec.ts` | A real Ticket through the panel's management API: an unreviewed merge is refused with the reason the page records, approving names the commit and reviewer, and the same Ticket then merges; a changes-requested review and an earlier approval refuse it with their own reasons; an open note names its author; a queued merge retries by itself once the review is approved |
| `tests/views.spec.ts` | What the management views derive from the Store, such as the Thread a dropped message belongs to, the ended Tickets the review worklist still lists, and when Undo merge is offered |
| `tests/timeline.spec.ts` | A Thread's pages and a Trigger's neighbours by time and then id, with every received Trigger's time in one form |
| `tests/repair.spec.ts` | The startup repair: a Feishu Topic Thread re-keyed to its opening message with its Ticket, Triggers, Decisions and read cursors, the merge into a Thread already recorded there, an unknown opening message, and a Thread left for the next start when the repair fails |
| `tests/store.spec.ts` | Repositories and their working sets, in SQLite as in memory, the kv area, with every key of `KV` spelled only in `src/kv.ts`, settings history and queries |
| `tests/prompts.spec.ts` | Prompt validation, assembly and versions |
| `tests/cards.spec.ts` | The rules the built-in text must state, file by file |
| `tests/model-surface.spec.ts` | Everything models read: tools, prompts, skills and inputs, checked against the tool schemas, the execution environment and the glossary, within a size budget for the main Session, an Executor and a design session |
| `tests/deployment.spec.ts`, `tests/installed.spec.ts`, `tests/environment.spec.ts`, `tests/index.spec.ts` | The plugin configuration, the repository the installation sits in, the agent's process environment, the plugin entry |
| `tests/service-script.spec.ts` | `scripts/dsh-superagent` against fake `ps`, `tmux` and `dsh` |
| `tests/client.spec.tsx`, `tests/navigation.spec.ts`, `tests/controls.spec.tsx` | The client plugin's registration and polling, Session navigation and route memory, the local controls, and the panel's imports, which have no cycle |
| `tests/picker.spec.ts` | The directory picker's namespace read without an injection, its dismissal and failure, and the deployment that mounts none |
| `tests/panel-overview.spec.tsx`, `panel-source.spec.tsx`, `panel-trigger.spec.tsx`, `panel-eval.spec.tsx`, `panel-execution.spec.tsx` | Each page of the panel, against a fake management API answered by route; the Execution page also covers the file-by-file review diff with its viewed marks and line comments, the changed-since-review view, the merge queue's pause and retry, the push a merge or a revert offers, the merge's own push option, the per-check results, and a refusal worded by its code |
| `tests/panel-settings.spec.tsx`, `panel-prompts.spec.tsx`, `panel-deployment.spec.tsx`, `panel-panel.spec.tsx` | The settings groups, drafts and history, the prompts, the Deployment page, and the panel's search, glossary and route memory |
| `tests/diff-lines.spec.ts`, `tests/draft.spec.ts`, `tests/prompt-config.spec.ts`, `tests/markdown.spec.ts`, `tests/marks.spec.ts` | The patch rows a note anchors on; Draft states, merges and the save bar's line; the prompt configuration by section and the line diff; the Markdown subset and its links; the mark of every state the views classify |
| `tests/locales.spec.ts`, `tests/styles.spec.ts` | The copy in both languages, the stylesheet |
| `tests/class-docs.spec.ts` | Every class in `src` has a JSDoc block before it |
| `tests/docs.spec.ts` | Numbered documents link only to earlier ones, every local link resolves, no document has merge conflict markers, and this document's tables list every module and every test |

`tests/fixtures/` holds what several tests share: `host.ts`, a simulated DeepSeek Harness host; `panel-server.ts` and `panel.tsx`, the fake management API and the panel around a page; `deployment.ts`, a resolved deployment; `git.ts`, the environment of every git the tests start, which names no repository; `real-subprocess.ts`, real git and shell processes for the worktree, review and handoff tests; and `async.ts`.

## Persistence

One SQLite file, `<stateDir>/orchestrator.sqlite`, which only the Store opens.

| Table | Holds | Written by |
| --- | --- | --- |
| `trigger` | Each Trigger, its time `at` in the one form `Date#toISOString` gives, set when the Engine receives it, so times compare as text | Engine |
| `disposition` | Where each Trigger went: `filtered` with the Source's reason code, its Eval and Decision, the Tickets it reached, by fan-out or attachment, whether it was requeued, the Tickets that handed it back with their reasons, and those whose Executor acknowledged or answered it | Engine |
| `trigger_thread` | Which Threads each Trigger is on, with its time and whether a person wrote it, so a Thread's Triggers are read without scanning every Trigger, in order of time and then id: a page of a Thread's timeline continues from a `<at>|<id>` cursor, and Triggers that share a time are not skipped | Store, with each Trigger |
| `thread` | Threads: Subscriptions, the Tickets that follow it for context, queued Triggers, the Eval in progress, the count of its expiries and `meta`; the generated columns `active`, set while Triggers are queued or an Eval runs, and `subscribed`, its Source while a Ticket subscribes to it | Engine; Sources write `meta` |
| `ticket` | Tickets with their Mandate, origin, execution, Assignments, Channels, Inputs and the Threads they follow; the generated columns `open`, set while it has not ended, and `active`, set while Inputs are undelivered or the latest Assignment is pending or running | Engine |
| `decision` | Decisions, by Thread | Engine |
| `effect` | The effect queue: per kind and key, the payload, its order, failed attempts with the last error, and when it is due | Effects |
| `outbox` | The receipt of each message for a Channel, by id, with the Ticket it is for and its `status`, `pending`, `sent` or `dropped`, kept so an id is never queued twice; for a dropped message, when and why, as the generated column `dropped`, its time, and a reason code. A message that waits has a `reply` effect, which holds its attempts | The Outbox |
| `kv` | Every other record, by key | The part that names it |

A generated column is computed from its row's JSON and is empty outside its set, and each has an index over its set, so a pass reads only active work. A database that predates a column gets it when the Store opens it.

`KV` (`src/kv.ts`) defines each key-value record's owner, key and type. All readers and writers use these entries.

| Records | Keys or contents |
| --- | --- |
| Schema | Current schema version |
| Settings versions | `settings-revision`, `settings-version:<n>`, `settings-block-revision:<block>`; snapshots include origin, Policy version and affected Tickets |
| Prompt versions | `prompt-revision`, `prompt-version:<n>` |
| Main Session | `master-id` |
| Session prompt history | `session-prompts:<session id>` |
| Source state | Read positions, seen Feishu-topic messages and the topic a polled Thread was last looked up at; keys begin with the kind or `thread-` plus a Thread key |
| Display names | `source-labels:<source id>` |

Dismissal is stored on its Decision. Input text is rendered from the Ticket when read, so neither needs a separate key-value record.

Read caches use bounded in-memory `TextCache` instances and are lost on restart. A Session paging through an original Source record or prompt preview must reread offset 0 after a restart. Feishu links resolved after intake are cached the same way; link-based search finds them only after that link has been read during the current process lifetime.

Nothing deletes old records yet, so these grow without bound: the `trigger`, `disposition` and `decision` rows; ended Tickets and their Threads; the outbox's receipts; and in `kv`, every saved settings revision and prompt version, the prompt revisions each Session worked under, and the Sources' records per Thread.

`SCHEMA_VERSION` only increases, and a database that records another version refuses to start: this build writes schema 11 and migrates none, so a database that records an earlier schema needs a new state directory. `src/app/repair.ts` runs on every start and is idempotent: it rewrites a Feishu Topic Thread an earlier build keyed by its Topic id, merging it into the Thread the Topic uses now, so a Ticket that followed the old one receives the Topic's replies again.

## Model-facing interfaces

### Main Session tools

The main Session has 27 tools: 26 application tools and `orchestrator_read`.

| Purpose | Tools |
| --- | --- |
| Read and route | `orchestrator_read`, `orchestrator_route` |
| Manage Tickets | `orchestrator_ticket_retry`, `orchestrator_ticket_request_status`, `orchestrator_ticket_note`, `orchestrator_ticket_review`, `orchestrator_ticket_abandon`, `orchestrator_ticket_check`, `orchestrator_ticket_finish` |
| Local Tickets and merge | `orchestrator_request`, `orchestrator_answer`, `orchestrator_handoff_import`, `orchestrator_handoff_dispatch`, `orchestrator_ticket_merge`, `orchestrator_merge_queue`, `orchestrator_ticket_revert`, `orchestrator_ticket_automerge`, `orchestrator_ticket_dependency` |
| Re-evaluate | `orchestrator_trigger_requeue` |
| Assess proactive work | `orchestrator_eval`, `orchestrator_eval_read`, `orchestrator_eval_decide` |
| Communicate and unsubscribe | `orchestrator_reply`, `orchestrator_thread_unsubscribe` |
| Configure | `orchestrator_settings_save`, `orchestrator_policy_sync`, `orchestrator_prompts_save` |

`orchestrator_route` accepts 1–20 decisions in order. Each accept, attach, stop or ignore runs as a separate Engine command. It also permits ignoring an inferred candidate directly from its card. `orchestrator_ticket_note` sends a fact as context, not authority, or records a review note of up to 2,000 characters anchored to a file and an optional line or range; with `review` or `check` it hands the unsent notes or the failing check to the worker and resumes an ended Ticket. `orchestrator_ticket_review` approves or rejects an ended Ticket's changes, with an optional sentence, or resolves every open note; `orchestrator_ticket_abandon` stops a live Ticket, withdraws its queued or standing merge, and with `discard` removes an ended one's worktree; `orchestrator_ticket_check` reruns the configured check; `orchestrator_ticket_finish` retries a failed push or removes a merged worktree; and `orchestrator_merge_queue` with `paused` holds or releases the queue; each takes an id or a display number such as `T-0007`.

`orchestrator_handoff_import` reads the versioned manifest at `docs/specs/<feature>/superagent.yml` in the ticket repository, or takes YAML text read elsewhere (its spec must still be under the feature's `docs/specs` directory or a URL, and a relative spec is refused when no ticket repository is configured to check it), and creates one Ticket per entry under an explicit import Mandate, in dependency order and with the entry's title and worktree name. A manifest or spec outside that versioned location is refused with a conflict, as is a missing spec. `orchestrator_handoff_dispatch` reads, revokes or re-authorizes the one dispatch that import grants for the feature: it starts the frontier one entry at a time and stops on a worker's question, two failed reports of the same Ticket, or a person's revocation. Every `depends_on` becomes both a merge gate and a start gate, so an unresolved entry starts nothing and merges nothing. The Ticket records the entry as its `handoff` marker, which makes a later import of the same feature and key reuse the same Ticket; a changed, dropped or otherwise conflicting manifest is refused whole with every offending entry named. The management API's `POST handoff/import` runs the same import.

Settings saves select `policy`, `eval`, `executor`, `pause`, or `source`; the last also names its Source id. A prompt save with `preview: true` composes text without saving.

The main Session also has DeepSeek Harness's `skill`, `bash`, `read`, `read_image`, `job_output`, `job_list` and `job_kill`. Avoiding code reads is a prompt rule, not a tool restriction.

### Presets and wait limits

New main Sessions use `dsh-superagent-router` (`ROUTER_PRESET`). Shell commands and job waits return after 5 seconds. If the Web UI selects another preset before the first turn, `Sessions` restores this preset, or `WORKER_PRESET` for a worker.

The `noWait` guard in `src/app/sessions.ts` refuses main-Session shell commands that invoke `sleep` at a command position, shell `timeoutMs` above 30 seconds, and `job_output` waits above 5 seconds. Reports and job results arrive automatically, so waiting only delays incoming candidates.

Existing main Sessions on `standard` also need explicit timeouts for foreground commands and job waits; otherwise that preset's defaults hold the step for 60 and 30 seconds respectively. The host determines the current preset through `presetForSession`, falls back to the Session projection or header, and assumes `standard` if it cannot read the value.

### Executor tools

Each Executor has six application tools:

| Tool | Purpose |
| --- | --- |
| `orchestrator_read` | Read resources available to its own Ticket |
| `orchestrator_ack` | Acknowledge a request |
| `orchestrator_report` | Report progress, ready, blocked, failed or dropped, with an optional question for a person |
| `orchestrator_thread_unrelated` | Drop an unrelated attached Thread, hand back its owned follow-ups and tell the main Session why |
| `orchestrator_thread_follow` | Subscribe to a related Thread for context and tell the main Session |
| `orchestrator_trigger_handback` | Hand back a message once, with a reason carried by its candidate |

A hand-back returns `queued: false` if another Ticket still owns the message, or this Ticket never owned it. For example, a bot message went to Eval independently.

The worker preset is defined in `cordis.patch.yml` and selected through `WORKER_PRESET`. `WORK_TOOLS` in `src/app/sessions.ts` retains available file, search, shell, job, web, skill, todo and subagent tools. Workers do not receive tools for asking or presenting to a person, changing the profile, scheduling work outside worker slots, starting or messaging other Sessions, or editing external documents. Tool calls are refused after the Ticket ends.

### Result shapes and assessment context

Routing results use `{decision?, reason, ticket?}`. `orchestrator_route` returns `{results}`, preserving item order and adding each item's `trigger_id` and `kind`. Invalid or refused items return `refused` and a reason without stopping the batch.

Settings and prompt saves return the saved configuration. Policy sync returns the Source, allowed-list size, and `added` and `removed` names. A merge returns `{branch, target, rebased?, pushed?, pushError?, cleaned?}`, where `rebased` is true when the merge had to rebase the Ticket branch onto the repository's branch first, `pushed` when it sent the merged branch to its upstream, `pushError` when it merged but the push failed, and `cleaned` when it removed the worktree afterwards. The merge refuses unless an approval covers the current review head, so an unreviewed or re-captured branch is never merged on an approval of other changes. A revert returns `{ticket_id, branch, target, commit, pushed?, pushError?}`, the reverting commit and the same push outcome.

`orchestrator_eval` returns context rather than instructions. Assessment instructions live in `runtime/admission` (`prompts/admission.md`), and rules in `runtime/policy`. Its context includes:

- The Trigger text, up to 4,000 characters, with image and file ids and other Triggers in the batch.
- Up to eight `related_tickets`, open ones first, and `tickets_total`.
- The Eval's `policy_version`.
- A Thread window: the first five messages and five on either side of the Trigger. Messages use `{id, from, at, text}`, normally limited to 400 characters, or 1,200 for the two on either side. Truncated messages include `chars`; image references use `images` and file references use `files`, both read by `orchestrator_eval_read`; a `status`, when the read reports one, names a fallback window (`chat_neighbours`, `unavailable`), so an empty window is not read as an empty discussion.
- Other loaded messages as `{id, from, preview}` stubs of 50 characters. `orchestrator_eval_read` expands them by id.

Ticket cards use the closed `TICKET_STATES` set from `src/app/cards.ts`: an open stage such as `person/review` or `working/queued`, or an ended outcome. Acknowledgements are limited to 100 words whether submitted through accept, assessment or `orchestrator_ack`.

### Read resources

`RESOURCES` in `src/app/resources.ts` defines the resources and generates the tool's `resource` description.

| Resources | Content |
| --- | --- |
| `tickets`, `triggers`, `threads`, `decisions` | Paged lists as `{items, next_offset}`; activity lists put newest first |
| `decision/<id>` | One Decision |
| `thread/<key>` | Label, Tickets, recent Decisions and a page of Triggers |
| `trigger/<id>` | Message text, replied-to Trigger and neighboring messages |
| `ticket/<id>` | Related ids, source-batch Triggers, Threads, and first pages of Assignments and Inputs |
| Ticket subresources | `/assignments`, `/inputs`, `/assignment`, `/result`, `/diff`, `/report/<assignment id>`, `/transcript`, `/message/<n>`, `/input/<id>` |
| `settings`, `settings/<block>` | Revisions and summaries, or a complete block ready to save |
| `prompts`, `prompts/<revision>`, `prompts/current`, `prompts/defaults`, `prompt-preview/<id>` | Prompt configurations and composed text |
| `models`, `models/<provider>` | Available models |
| `feishu-im/<trigger id>/…` | The dsh-im Feishu Trigger's own message, its Thread's root, the message it answers, the Thread and the chat around it, described in the Feishu skill; a Trigger recorded before the handoff has no reply route, so every part answers `unavailable` |

`/diff` is the main Session's read of the committed change the panel shows as View diff; a Ticket's details also list `blocked_by`, the Tickets whose merge comes first. Ticket Threads are marked `context` for context-only follows and `bound` for Source bindings. Assignment pages are newest first and include report previews. Continue lists with `next_offset`. `/input/<id>` accepts an Input's name or id. `settings` includes small blocks in full and summarizes Policy and Source blocks.

Source resources include message neighborhoods and the Thread and reply pages of a Feishu conversation.

An original's messages read in one compact shape, `{id, from, at, text, reply_to?, path?, line?, url?}`, not as Feishu records them.

An Executor Session reads only its own Ticket, its Threads, the Triggers that reached it or that its request held, the prompt versions it worked under and the originals, and its pages leave out the ids of what it cannot read, Decisions and other Tickets.

Every id a page shows reads through one of these, so a Session walks from one object to the next; hashes nothing reads by, such as an Eval's id or a Policy version, stay off the pages.

A text page has 4,000 UTF-16 code units by default and 8,000 at most, a list 20 items by default and 50 at most.

The names `event/`, `task/` and `observation/` of earlier versions still resolve.

### Messages delivered to Sessions

These messages are steered into the main Session's turn:

| Message | Content |
| --- | --- |
| Candidate | Batch Trigger cards, Thread, `related_tickets`, `tickets_total`, `delivered_to`, referenced Tickets the text names, `handed_back` reasons and the next action |
| `follow_up` | One message as its Executor sees it, `replies_to`, receiving Tickets, and the reminder that Executors decide it while the main Session may only stop work |
| `worker_report` | Ticket card, originating Trigger, state and the complete result text as its body, with a read pointer to the Ticket's stored result; a finished design Ticket's body also carries the artifact summary (spec path and key points, slices in dependency order, frontier, 合并 / 按清单做 next steps) drawn from the host-written manifest, and a finished implementation Ticket's body carries its changed files and diff summary from the host-captured workspace review |
| `worker_attention` | Ticket card carrying the question |

Other notices are injected without waking the main Session: `ticket_ended`, `settings_saved`, prompt saves, Trigger requeues, dropped Subscriptions and context follows. A settings notice names the block, changed paths and `read: settings/<block>`. The main Session receives no redundant notice for a save, requeue, unsubscribe or attach it performed itself.

Workers receive assignments and Inputs inline. The first message includes the title, up to 1,500 characters of assignment text, the main Session's context as background and user intent, and the source Trigger card. Inputs carry a Trigger card with up to 600 characters and `replies_to`, or plain Input text. Read pointers appear only for truncated content.

### Panel-only actions

There is no tool for dismissing an unavailable Decision, rerunning setup, refreshing Source display names, renaming or labelling a Ticket, rebasing a branch on its own, or sending an Executor-owned human follow-up to Eval. The last action is deliberately refused by `orchestrator_trigger_requeue`. Merging is the main Session's finish action for landed work, and only on a person's explicit request, either now or as a standing request that records the merge the host carries out once the gates pass; a merge rebases or checks as that request requires, hands a conflicting rebase to the Ticket's worker, and removes the worktree or pushes upstream when asked. The panel shows a standing request, its last refusal, and can cancel it. The main Session records a dependency between Tickets, which the panel edits the same way, with `orchestrator_ticket_dependency`; `start` also holds the waiting Ticket's first Assignment until the blockers merge. The main Session also stops or discards a Ticket, approves its changes, resolves its notes, and reruns its check, all on an explicit request; the panel stays where a person reviews changes and edits what the chat does not.

Most built-in instructions live in `prompts/*.md`, with one sentence per line joined by `promptFile`. Source skills live in `skills/dsh-superagent-*/SKILL.md`. Tool descriptions and fixed notices such as restart recovery notes remain in code. Assessment instructions live only in `prompts/admission.md`.

`tests/model-surface.spec.ts` checks these surfaces for drift. [004 Prompts](004-prompts.md) explains the team's editable parts.

## Configuration reload

Every plugin configuration key except `stateDir` is volatile. The panel's Deployment settings and DeepSeek Harness's Plugin Manager edit them through DeepSeek Harness's configuration form; the host writes `cordis.patch.yml` and updates the values in place, and dsh-superagent reads each limit when it uses it, so a change applies without a restart.

A settings save while setup waits restarts dsh-superagent; a Source's own settings apply without a restart, because its kind reads them each time it uses them. DeepSeek Harness's settings service does not serve the entry during that restart, so after its own restart dsh-superagent asks it to read the entry again, and an open form becomes editable again.

## Reviewing a change against real data

Point `DSH_HOME` at a temporary directory and create a new profile there. Copy the database from a backup, disable every Source, pause processing and remove the main Session id. Give the Feishu CLI a read-only stand-in.

## Open questions

- Trust: which Trigger fields are trusted, such as the Source's actor and Thread membership, and which are not, such as the body and quotes.
- Deployment isolation: the agent's profile on its own pinned DeepSeek Harness installation, so upgrading DeepSeek Harness elsewhere does not break it.
