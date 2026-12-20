# Workflow orchestration (mass-ulw)

## Problem Statement

A person facing a large job with many independent or partly dependent parts — fix every failing test, refresh a set of packages, review every file in a folder, audit thousands of sources — must either run it serially in one session (slow, and single-turn runs stop at a plausible partial result) or hand-coordinate many subagents and worktrees while restating the working contract in every brief. DSH already has the pieces: in-process subagent delegation with categories, worktrees, log-only per-agent state with session projections, real-surface verification, and the human commit gate. What is missing is one opt-in capability that binds a set of child tasks into a dependency-ordered graph, runs the ready ones in parallel, verifies each result, and recovers from failures without redoing completed work. oh-my-openagent offers this as `mass ulw` — a DAG of nodes routed by category to different models, with retries and recovery — but DSH has no equivalent, so the person cannot express 'do this set of tasks in parallel, respecting dependencies' in one step.

## Solution

Add an opt-in, off-by-default workflow capability shipped as a bundle because it depends on the experimental worktree service. The main agent describes one phase of a job as a workflow run: a stable key (so re-starting the same definition reuses the run instead of forking a duplicate), a human name, and nodes. Each node carries an id, a self-contained prompt, a delegation category, optional dependency edges (dependsOn) and an optional label; data travels between nodes through workflow handoff files that the upstream node names and the downstream node reads, because a dependency edge orders nodes but substitutes nothing into a prompt. A single action-discriminated workflow tool (define, start, attach, snapshot, wait, cancel, retry, send, amend) submits and drives the run; the main agent calls it with a structured definition rather than through keyword injection or an eval-cell SDK. Nodes run in parallel waves as their dependencies clear, each delegated to an in-process subagent using the existing delegation categories (prompt-only; model, provider, permissions and preset unchanged), and nodes that write files run in their own worktree so their changes cannot collide. Run and node state are recorded as log-only session events and folded into a projection, so a run that dies mid-flight pauses and resumes with the results of completed nodes reused. retry, send and amend recover failed or stale nodes without restarting the graph. A node's report is a claim, not proof: the main agent verifies each deliverable through a real check (test, build, artifact) before the run counts as done, and no commit is made automatically — every commit still requires the person's approval. A `/workflow` command reports run and node state; a live Web DAG viewer is deferred.

## User Stories

1. As a person with a large multi-part job, I want to describe it once as a graph of tasks with dependencies, so that the work runs in parallel without me coordinating each subagent.
2. As a person, I want independent tasks to start immediately and dependent tasks to wait only for what they need, so that the job finishes as soon as its dependency chain allows.
3. As a person, I want each task delegated to a subagent with task-appropriate guidance, so that I do not restate working style in every brief.
4. As a person, I want tasks that write files isolated in their own worktrees, so that parallel changes cannot collide.
5. As a person, I want node results verified by a real check before they count as done, so that a confident report cannot pass as completion.
6. As a person, I want the main agent to keep working until the run is genuinely done, so that I do not receive a plausible-looking partial result.
7. As a person, I want no commit made without my approval, so that I stay in control of what enters the repository.
8. As a person, I want to start a workflow through an explicit command or tool rather than a magic word in my message, so that it runs only when I intend it.
9. As a person, I want to see run and node status on demand, so that I know what is working, done, failed or stopped.
10. As a person, I want to stop a run or a single node, so that I can redirect or cancel work that is no longer wanted.
11. As a person, I want to retry a failed node, so that a transient failure does not force me to restart the whole job.
12. As a person, I want to retry a node with a corrected instruction, so that a misdirected task can be fixed in place.
13. As a person, I want to steer a running node, so that I can correct drift without killing its child.
14. As a person, I want to amend the definition and re-run only what changed plus its dependents, so that completed work is not redone.
15. As a person, I want a run interrupted by a restart to resume, so that completed nodes are not lost.
16. As a person, I want a re-start with the same key and definition to reuse the existing run, so that I do not fork a duplicate.
17. As a person using another work mode, I want workflows to coexist with it, so that no two working contracts conflict in one request.
18. As a person, I want a bounded number of nodes running at once, so that the host is not overwhelmed and excess work queues instead of failing.
19. As a person, I want the workflow capability off by default and enabled through a bundle, so that profiles without the worktree service are unaffected.
20. As a delegating agent, I want to pass a category per node and have an unknown category rejected before the child starts, so that I cannot create a misdirected child.
21. As a delegating agent, I want data passed between nodes through named files, so that a dependency edge orders work without stuffing data into prompts.
22. As a maintainer, I want run and node state in the session log and a projection, so that it survives resume, fork and compaction without a second persistence system.
23. As a maintainer, I want all run and node state to stay out of the model transcript, so that replay reconstructs it from the log.
24. As a maintainer, I want the tool's actions and argument shapes verified through keyless recorded sessions, so that a schema change is caught.
25. As an operator, I want the concurrency cap configurable, so that a deployment-varying limit is not hardcoded.
26. As a person, I want decisions only I can make — scope, spend, irreversible steps — asked of me before the dependent run starts, so that the agent does not proceed on my behalf.

## Implementation Decisions

- Ship one opt-in bundle gated on the experimental worktree service, off in every default profile; register the workflow tool and the `/workflow` command only while the capability is enabled.
- Expose one model-facing tool with an `action` discriminator. `define` validates a definition locally; `start` returns a run id and snapshot and is idempotent by key; `attach` rebinds to an owned live run; `snapshot` is a one-off status read; `wait` blocks until the run settles or pauses; `cancel` stops it with a reason; `retry`, `send` and `amend` recover nodes. Every action returns a typed, structured result, never a throw across the boundary.
- Definition shape: a stable `key`, a human `name`, and `nodes`, each with an `id`, a self-contained English `prompt`, a `category`, an optional `dependsOn` list of node ids and an optional `label`. Reject duplicate node ids, unknown categories, references to missing nodes and dependency cycles before anything starts. Dependency edges order nodes and carry no data.
- Pass data between nodes through workflow handoff files: the upstream node's prompt names a file it writes and the downstream node's prompt reads that file. No prompt-variable substitution is introduced.
- Reuse the existing nine delegation categories unchanged, gated on the provider capability already used for the spawn tool. A category appends its prompt-only guidance to the child's initial task prompt; it changes no model, provider, reasoning effort, tools, preset, permissions or continuation behavior. An unknown category is rejected before a child starts.
- Execute each node as an in-process spawn subagent. Nodes that write files each get their own worktree created from a pinned local commit under existing write permissions; read-only nodes need no worktree. The main agent aggregates results; branches are never auto-merged.
- Bound parallel nodes with a validated configuration field (default four), additionally capped by the existing subagent capacity. Nodes beyond the cap queue rather than fail.
- Scope one run to one phase — the unit the loop checkpoints — not a whole multi-phase job and not a single wave. Cross-phase work starts a new run after the current one settles.
- Persist run and node state as log-only session events and fold them into a session projection that derives current state for `view`. State is durable, replayable and absent from the model transcript; resume, fork and compaction restore it. Completed nodes keep cached results across recovery.
- Recovery verbs: `retry` gives a fresh attempt to failed or cancelled nodes (or a named subset, optionally with an edited prompt) and is refused on a completed node or a still-running run; `send` steers a running child or revives a still-resident finished one and is refused when the child cannot be continued; `amend` diffs node fingerprints, re-runs changed or added nodes plus their transitive dependents, keeps unchanged completed results, and leaves skill-only edits out of the fingerprint; `cancel` stops the run with a recorded reason.
- Treat a node report as a claim: the main agent verifies each deliverable through a real check before the run counts as done. The capability grants no new authority — sandbox, approval, tool access and workspace scope are unchanged — and produces no commit; every commit proposal keeps the existing human authorization gate.
- Ask a decision only the person can make — scope, spend, anything irreversible — from the main session through the question tool, required, before starting the run that depends on it; a timed-out or unavailable answer is not an answer.
- Add no keyword or `ulw` detection, no model or provider routing, no automatic commit, no light/heavy tiering, and no saved-DAG library or scheduling. The `/workflow` command reports status; its output stays outside model history.
- Record the canonical terms in GLOSSARY.md — workflow run, node, dependsOn, wave, workflow handoff file — and keep the human commit gate ADR already on file; add an ADR for keeping workflow state in the DSH session log rather than a separate WAL engine. Feature slug: `workflow-orchestration`.

## Testing Decisions

- A good test exercises observable behavior only: the tool's action results, the logged run and node events and their projection, the child's initial prompt, and the worktree a write node runs in. It never asserts internal scheduler state.
- Tool surface: keyless recorded-session snapshots for the action-discriminated tool schema and a representative define/start/snapshot/cancel sequence, following the subagent-delegation-categories spec, which is the template for a new tool argument verified by schema and child prompt.
- Definition validation: unit tests for duplicate ids, unknown categories, dangling dependsOn references, cycles, and idempotent re-start by key returning the existing run.
- Scheduling: unit tests that ready nodes start in parallel waves, dependent nodes wait for prerequisites, the concurrency cap queues excess nodes, and a denied node does not fail its dependents.
- Isolation and delegation: integration tests that a write node runs in its own worktree, that its changes cannot reach the source checkout, and that a category appears in the child's initial prompt while the child's model is unchanged.
- Persistence: unit tests that run and node events fold into the projection, that state is restored on resume, fork and compaction, and that completed nodes keep cached results.
- Recovery: unit tests for the full refusal matrix of retry, send and amend — retry on a completed node or a running run, send on a non-continuable child, amend on a running node, and unchanged nodes keeping results while changed nodes and dependents re-run.
- Verification: a recorded-session case showing the main agent performs a real check before a run is marked done and that no commit tool call is issued automatically.
- Command: a test that `/workflow` reports status and that its output stays outside model history.

## Out of Scope

Keyword or `ulw` detection and any intent regex; model, provider, reasoning-effort or fallback routing; automatic commits or changed sandbox, approval, tool and workspace authority; light/heavy task tiering; a saved-DAG library, running a saved graph by name, or scheduling repeated graphs; the upstream viewer protocol (its `omo.dag.*` RPC methods and push channels), the herdr side pane and any live Web DAG panel; upstream-specific agents, memory layers and opaque category names; user-defined or configurable categories; changes to the delegation categories, subagent providers, worktree service, or plan, persistent and ultrawork modes beyond coexistence; multi-session or cross-repository runs; new UI screens, settings cards, analytics or localization beyond the command and status text.

## Further Notes

The behavior set is adapted from the public oh-my-openagent repository (github.com/code-yeongyu/oh-my-openagent, snapshot commit acc902a7a). Kept: dependency-ordered DAG waves, category routing, retry/send/amend recovery, real-check verification and journaled result reuse. Rewritten or excluded: keyword injection, the eval-cell JS SDK and its viewer RPC, model routing, auto-commit and opaque upstream names. The term for the file nodes pass data through was renamed to 'workflow handoff file' at the person's confirmation, to distinguish it from the already-defined 'Handoff manifest' (the handoff YAML), for which 'handoff file' is a forbidden alias. An ADR records why workflow state uses the DSH session log and a projection rather than a separate WAL engine; the existing ADR that keeps the human commit gate is not duplicated. Feature slug: `workflow-orchestration`.
