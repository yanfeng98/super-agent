# Use the integrated oh-my-openagent capabilities

English | [中文](integrated-capabilities.zh.md)

Start the Web UI through the [root README](../../../README.md#run), select a workspace, and open a Session. These capabilities ship with DSH: four come from the public design of [oh-my-openagent](https://github.com/code-yeongyu/oh-my-openagent), and hash-anchored editing landed with them. DSH rewrites them on its own extension points: it adds no keyword injection, no model routing, and no automatic commit. Every commit proposal still waits for your approval.

## Choose a delegation category

A category adds task-style guidance to a subagent's initial prompt. It does not change the child's model, provider, effort, tools, permissions, or preset.

1. Ask the agent to delegate work. It calls the `subagent` tool.
2. Supply a short `description` and a self-contained `prompt`.
3. Add the optional `category` when the task clearly fits one of nine ids: `system-design`, `creative`, `deep-analysis`, `quick-task`, `hard-reasoning`, `general-complex`, `general-simple`, `ui-design`, `writing`. Use `general-simple` when unsure, `general-complex` for large cross-system work, and omit the field when no id helps.
4. The child starts with its brief, a blank line, and a `<Category_Context name="...">` block. Omitting `category` leaves the brief byte-for-byte unchanged.
5. Only the in-process spawn provider offers this parameter. Fork, workflow, ACP, Codex, Claude Code, and SDK backends reject an explicit category before startup. An unknown id fails with `ToolArgsError`, which lists the allowed ids.

See the [delegation category reference](../../../packages/subagent/tool-subagent/README.md#selecting-a-delegation-category) for the full catalog and provider gate.

## Configure a model fallback chain

A fallback chain is an ordered, named list of models. It advances only after the current entry exhausts its budget on an availability failure.

1. Open **Settings → Models** and configure at least two providers or models with **Add model provider** or **Custom model API**.
2. Under **Fallback chains**, select **Add fallback chain**.
3. Enter a stable **Identifier** and a display **Name**. Add at least two distinct provider/model entries from the shared catalog and set **Reasoning effort** per entry if needed.
4. Reorder entries with **Move entry up** and **Move entry down**, remove one with **Delete entry**, and optionally set **Retry limit** as the attempts per entry before advancing. A blank retry limit keeps the provider's retry policy.
5. Select **Apply**. Validation rejects blank or duplicate identifiers and names, fewer than two distinct entries, blank provider or model, a duplicate provider/model pair, and a non-integer retry limit. **Cancel** discards the draft, and deletion asks for confirmation.
6. Select the chain in the composer model picker, the `/model` command, a supported local resumable subagent picker, or the subagent default-model selector. Chains appear in their own group.
7. Each new turn resolves from the first entry of the latest saved configuration. Quota exhaustion advances immediately. Picking another model or chain by hand during a failure stops the automatic advance, while ordinary model choices keep their retry behavior. A deleted chain stays selected and fails the next turn with an explicit error.

The page writes the same `fallbackChains` configuration on `@deepseek-ai/dsh-llm`; see the [model configuration guide](./providers.md) and the [LLM package reference](../../../packages/llm/llm/README.md).

## Edit files with line anchors

Hash-anchored editing gives each read line a stable reference, so a targeted edit can name exact lines instead of repeating file contents.

1. Use a profile that mounts `@deepseek-ai/dsh-tool-fs`. `hashlineEdit` defaults to `true`.
2. Ask the agent to `read` a file. Full lines render as `LINE#HASH|content`; truncated lines show only a line number and have no anchor.
3. For a targeted edit, call `hashline_edit` with `file_path` and `edits` that use exact anchors. Batch related edits in one call; anchors are validated before any write.
4. Use `replace`, `append`, or `prepend`. `delete: true` with `edits: []` deletes the file.
5. If the file changed since the read, `HASHLINE_MISMATCH` returns the current anchors around the changed lines with `>>>` markers. Re-read and retry with those anchors; stale anchors are rejected rather than guessed.
6. Tool arguments are repaired before strict validation when the model uses aliases or string-encoded values. The model-visible arguments in the log stay as the model emitted them.
7. To require a read before a write, also mount `@deepseek-ai/dsh-fs-observation-policy`. Without it, edits are atomic but not gated on observation.
8. To restore plain line-number reads, set `hashlineEdit: false` on the `tool-fs` row in `$DSH_HOME/profiles/<profile>/cordis.patch.yml`:

```yaml
- id: tool-fs
  config:
    hashlineEdit: false
```

If that row also sets `read: false`, add `hashlineEdit: false` as well. The upgrade guide covers the [default change and migration](../../upgrade-guide/v0.3.0-rc.2/hashline-edit-default/guide.md); the tool contract is in the [tool-fs reference](../../../packages/fs/tool-fs/README.md).

## Keep context across sessions

A private Git repository stores notes per workspace identity. A read-only recall sidecar surfaces relevant notes during an active Session.

1. Open **Settings → Integrated capabilities** and turn on **Cross-session memory**. Saving applies the change at once without editing a profile or JSONC file; the Web page enables the four memory plugins (`memory`, `memory-session`, `memory-automation`, `ui-memory`) in the profile and adds the Memory panel. A profile without the Web application can still override those four rows manually.

2. Optionally set `memoryRoot`, `runtimeRoot`, and `memoryModel` on `@deepseek-ai/dsh-memory`. `recallMaxCandidates` defaults to 2; set it to `0` to keep the write side and disable recall wakes.
3. In a Session, ask the model to call the `memory` tool with `list`, `search`, `read`, `write`, or `delete`. Only committed `HEAD` is authoritative, so commit notes you want recalled. The browser Memory sidebar also lists, edits, saves, and deletes notes.
4. Run `/memory status`, `/memory list`, `/memory search <query>`, `/memory open`, `/memory reflect [sessionId]`, `/memory dream`, `/memory retry [jobId]`, or `/memory jobs` in a top-level Session to inspect notes and background jobs.
5. After `writeNudgeTurns` (10 by default) accepted user turns without an attributed memory commit, a memory-write reminder appears.
6. Recall runs on its own: lexical candidates come from committed notes, and the sidecar calls a model only when a new candidate exists and the cooldown and lease allow it. A delivered reminder is a sourced user message with a `<recalled-memory source="...">` block, at most 200 characters, marked as reference only and not user approval. It arrives at the next tool-result boundary or before the next model request.
7. Up to three recently touched projects with their own memory repositories contribute read-only candidates. The sidecar never writes to those repositories, and idle Sessions are never woken.

See the [memory service](../../../packages/memory/memory/README.md), [session tools](../../../packages/memory/memory-session/README.md), [recall automation](../../../packages/memory/memory-automation/README.md), and [subsystem reference](../../subsystems/memory.md).

## Run in ultrawork mode

Ultrawork mode adds a directive to each model request for one agent. It drives work to verified increments and leaves every commit proposal with you.

1. Type `/ultrawork` in a slash-command surface, or `/ultrawork <message>` to enter and submit the text as the next request. A bare `/ultrawork` reports whether the mode is active or pending.
2. Each request now carries `ultrawork:directive` and `ultrawork:status`. The directive asks the agent to read code first, keep a todo list, delegate through subagents or Ticket handoff, prove each step on the real surface, prepare verified increments as commit proposals, and keep working until no authorized work remains. Plan mode suppresses both sections.
3. Work through the directive. A reported change is not proof: exercise it on the real surface and keep the evidence with its commit proposal. The agent does not commit on its own.
4. Check state with another bare `/ultrawork`; the status text is not sent to the model.
5. Leave the mode with `/ultrawork off`, or have the agent call `ultrawork_done` with empty arguments. Calling `ultrawork_done` while inactive fails with `ULTRAWORK_NOT_ACTIVE`.
6. The mode is per agent and logged as `ultrawork/mode`. Forks and resumed Sessions restore it; new agents start inactive. The directive is guidance, not enforcement, so sandbox and approval rules still apply.

See the [ultrawork package](../../../packages/ultrawork/ultrawork-mode/README.md) and the [subsystem reference](../../subsystems/ultrawork-mode.md).

## Run a parallel workflow

A workflow runs dependency-ordered nodes as in-process subagents. Independent nodes run together, write nodes get separate worktrees, and the main agent verifies every result.

1. Open **Settings → Integrated capabilities** and turn on **Parallel workflow**, or enable the **Workflow orchestration** bundle in the Plugins page. Saving applies the change at once without editing a profile or JSONC file. Profiles without the Web application can add `@deepseek-ai/dsh-workflow` to `dsh.profile.bundles`; turning the bundle off unmounts both the `workflow` tool and `/workflow`.
2. Ask the agent to call `workflow` with `action: "define"` and a definition of `key`, `name`, and `nodes`. Each node needs an `id` and a self-contained English `prompt`, and may set `category`, `dependsOn`, `writesFiles`, `label`, and `load_skills`. Duplicate ids, unknown categories, dangling dependencies, and cycles are rejected before anything starts.
3. If the definition declares `decisions`, `start` asks each person-only question from the main Session before a dependent node runs.
4. Call `start`. The same key and definition reuse the existing run. Independent nodes start in waves, and verifying a node starts the nodes waiting on it. At most `maxActiveNodes` (4 by default) run at once; the rest queue.
5. Set `writesFiles: true` for nodes that edit files. Each such node runs in its own Git worktree from a pinned commit, so parallel write nodes cannot collide. Branches are never auto-merged and no commit is automatic. Read-only nodes need no worktree.
6. Inspect progress with `snapshot` or `/workflow`. Run and node state is written as log-only `workflow/run` and `workflow/node` events and folded by a host projection.
7. Perform a real test, build, or artifact read yourself, then call `verify` with `nodes: [{ "id": "...", "evidence": "..." }]`. A node's own report is a claim, not proof, and the run counts as done only when every node is verified.
8. Recover with `retry`, `send`, `amend`, or `cancel`. After a Session restart, `start` with the same definition or `attach` with the run id resumes the run and reuses completed results.

See the [workflow package](../../../packages/experimental/workflow/README.md) for the full tool contract and recovery semantics.

## Coordinate a team

A Team gives continuable subagents a shared task board and explicit boundaries. Team packages ship in the base composition, but a new Session starts with Team mode off.

1. Select **Agent teamwork** in the root Session's model and reasoning menu to change this Session, or open **Settings → Integrated capabilities** and turn on **Enable Team mode for new sessions** to change the default for future sessions. Saving applies the change at once without editing a profile or JSONC file. The per-session choice is saved as `team/mode` and survives restart.
2. Optionally add a named definition in **Settings → Integrated capabilities → Named team definitions**, saving it without editing a profile or JSONC file. Each member needs `category` and `prompt`, and `model` requires `provider`. Definitions saved in Web settings are user-scoped; file definitions at `$DSH_HOME/teams/<name>/config.json` or `<project>/.dsh/teams/<name>/config.json` still work. On a name clash, the project file wins over the settings definition, which wins over the user file. A malformed definition or an unknown key fails startup with `TEAM_INVALID_DEFINITION` naming the key. The file form is:

```jsonc
{
  "members": [
    { "category": "quick-task", "provider": "deepseek", "model": "deepseek-chat", "prompt": "Review the diff." }
  ],
  "boundaries": { "maxMembers": 8, "maxParallel": 4 }
}
```

3. The Lead calls `team_create` with the definition name. It checks `maxMembers`, binds the limits to the `team/definition` event time, and seeds members through the `subagent` tool.
4. Members are ordinary continuable subagents. Start one with `subagent` or `subagent_fork`, address it by the returned name, and use `list_agents`, `send_message`, `interrupt_agent`, and `wait_agent` as usual. Team adds no separate messaging tools.
5. Add work with `team_task_create` (title, details, dependencies, advisory write scopes), claim and complete it with `team_task_update`, and inspect it with `team_task_list` and `team_task_get`. Every update uses a current revision. The Lead calls `team_broadcast` to reach every live reachable member at once; a descendant gets `TEAM_LEAD_REQUIRED`.
6. Three boundaries are enforced in the loop: `wallClockMs` is checked for every bound member including the root on `agent/pre-step` and also on task mutations and broadcasts; `maxTurnsPerMember` is checked by the same hook for descendants only; `maxUnreadBytes` is checked by `agent/inbox/admit` against the prospective UTF-8 size of pending inbox lists before they are spliced. The other limits apply at `team_create` (`maxMembers`), task claims (`maxParallel`), and broadcast (`maxMessageBytes`). A breach throws `TEAM_BOUNDARY_LIMIT_REACHED` before team state changes. All six boundary keys are optional positive integers with no defaults.
7. Read `team_status` for the active state, bound definition, resolved boundaries, shutdown handshake, and task counts; `team_list` lists available definitions.
8. Once every task is terminal, the Lead calls `team_shutdown_request`. Each member calls `team_approve_shutdown` or `team_reject_shutdown`. Full approval turns Team mode off; tasks and subagents remain and nothing is killed. A rejection or a member that never answers leaves Team mode on. There is no `team_delete`.
9. Team members share one checkout. It creates no per-member worktree, no remote member, and no automatic merge.

See the [Team service](../../../packages/team/agent-team/README.md) and its [tools](../../../packages/team/tool-agent-team/README.md) for the full lifecycle and boundary contract.
