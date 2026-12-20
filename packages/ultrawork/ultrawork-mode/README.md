---
description: "Ultrawork mode for users and maintainers entering, leaving and observing the opt-in per-agent thorough work mode with /ultrawork and its bundled directive."
kind: "package-reference"
---

# @deepseek-ai/dsh-ultrawork-mode

English | [中文](README.zh.md)

## Summary

Ultrawork mode is an opt-in, per-agent work mode entered with `/ultrawork`. While it is active, each model request carries one bundled directive binding codebase reading, detailed todos, existing delegation, real-surface evidence, evidence-carrying commit proposals, and completion-only stopping into a single working contract. Use `/ultrawork off` or the agent's `ultrawork_done` action to leave, or bare `/ultrawork` to report its state. Entry, exit and state are logged per agent and recover across resume, fork and compaction. The mode grants no new authority: sandbox, approval, tools, workspace scope and model routing stay unchanged, and every commit still requires the person's approval.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Type `/ultrawork` to enter ultrawork mode, or `/ultrawork <message>` to enter with an instruction — the message becomes your next request under the directive. Type `/ultrawork off` to leave, which also cancels an entry that has not taken effect yet. Bare `/ultrawork` reports whether the mode is active and whether a switch is pending. The command is available wherever slash commands are supported, such as the Web client.

### When to choose it

Choose ultrawork mode for a hard task where you want one command to establish the working contract instead of restating it in every prompt. It does not restrict the agent: every tool stays callable, so use sandbox mode and approval prompts when you need enforced limits. Skip it when the agent should act on simple requests without the extra directive.

### Optional configuration

Ultrawork mode works without configuration. To append site-specific policy after the bundled directive, set exactly one `section` value; a missing, blank, non-string or unknown key fails at load.

```yaml
- name: '@deepseek-ai/dsh-ultrawork-mode'
  config:
    section: |
      Always cite the source of a changed behavior.
```

| Field | Default | Meaning |
|---|---|---|
| `section` | none | Text appended after the bundled directive while the mode is active |

The generated [configuration catalog](../../../docs/config-catalog.md#deepseek-aidsh-ultrawork-mode) is the exhaustive source for every accepted field and its JSDoc.

### Observing mode state

Interfaces can read the logged state and whether a change you requested still waits for the next accepted step. The state survives restarts and is the same in every tab. Command output is shown to you but is not submitted as a user message to the model.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

### Design philosophy

Ultrawork mode is a product package, not a capability seam: there is no swappable backend, so the state, directive, command and prompt sections live in one place. The durable stance is one log-only whole-value-replace event, never a live mirror, so resume, fork and compaction recover it by folding the log. The directive is a soft layer — the package registers prompt sections and restrains through text rather than filtering capabilities.

### Durable state and step-boundary appends

The package persists one log-only whole-value event, `ultrawork/mode`, and the last logged value is the state. A change appends immediately when no turn is open; during an open turn it stays pending until the next accepted in-turn pre-step — the only append point while an agent runs — and an append failure cannot block the turn. The `set`/`get` service methods and their exact return states live in [`src/index.ts`](src/index.ts) and read the retained `ultrawork` projection handle acquired during activation.

### The `/ultrawork` command

The command child activates only when a commands service is composed. It maps bare `/ultrawork` to active or a status report, the exact argument `off` to inactive without model input, and any other non-empty argument to active plus the trimmed text submitted through `agent.steer()` as the next step's ordinary logged user message. Command output stays outside model history. The exact branch handling is in [`src/index.ts`](src/index.ts).

### The completion action

`ultrawork_done` is disclosed from the first mode entry and kept in the tool catalog for the rest of the Session, so later mode transitions add no tool declarations or removals. A call while the mode is active selects inactive through the same step-boundary rule as `/ultrawork off` and logs `ultrawork/mode { active: false }`; the tool result narrates the exit, so no user-switch notice is appended. A call while the mode is inactive fails with `UltraworkModeError` `ULTRAWORK_NOT_ACTIVE` and changes no state. Its stable model-facing name lives in [`src/names.ts`](src/names.ts).

### The bundled directive

The canonical directive body lives in [`src/directive.ts`](src/directive.ts) and is registered as the `ultrawork:directive` section only while the mode is active and plan mode is not selected. `ultrawork:status` tells the model when the directive is in force or withdrawn and is withheld under plan mode too. Deployment policy may append text after the bundled body but never replaces it.

### Session projection unit

The package requires `ctx.sessionProjections` and awaits registration of the `ultrawork` unit during activation. Its prompt sections are registered before that wait. Agent prompt assembly fails with `UltraworkModeError` `ULTRAWORK_STATE_UNAVAILABLE` while the reader is unavailable, so a restored mode cannot run without its directive. Callers must await plugin activation before running an agent. The unit turns logged `/ultrawork` command runs into a candidate target, commits the logged state on `ultrawork/mode`, and derives `{ active, pending }` for `view`. The key merges into `SessionProjectionMap` from [`src/types.ts`](src/types.ts).

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: config validation, the `ctx.ultraworkMode` service, prompt sections, `/ultrawork` command and `ultrawork_done` action |
| [`src/names.ts`](src/names.ts) | The stable model-facing completion-action name |
| [`src/directive.ts`](src/directive.ts) | The one canonical bundled directive body |
| [`src/types.ts`](src/types.ts) | The `ultrawork` projection-key declaration and wire value |
| [`src/projection.ts`](src/projection.ts) | The projection unit folding command lifecycle and mode events |
| [`src/prompt.ts`](src/prompt.ts) | Status section and command report text |
| [`src/error.ts`](src/error.ts) | `UltraworkModeError` and its closed code union |
| [`src/client.ts`](src/client.ts) | Client-namespace re-export of the types outlet |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- Ultrawork mode feature spec `docs/specs/ultrawork-mode/spec.md` — the decisions and acceptance criteria.
- [ultrawork/ package map](../README.md) — the group and its single package.

-----

<a id="model-experience"></a>
## Model Experience

### Ultrawork directive system prompt

#### What the model sees

The active mode contributes `ultrawork:directive` with the canonical six-behavior body and the commit-authorization limit. A configured deployment section follows the bundled body. A separate `ultrawork:status` states whether the mode is active or inactive. Plan mode suppresses both sections, so plan guidance is the only work-mode guidance in that request. Exiting withdraws the directive: the current assembly contributes no directive text, and the next request records that the earlier instructions no longer apply.

##### Bundled directive

```markdown
Ultrawork mode is active. The following working rules apply until the task is genuinely done.

1. Read the codebase before editing. Inspect the relevant source, tests and documentation first so changes fit the existing design.
2. Keep detailed todos. Track multi-step work with todo_write and update the list as steps complete.
3. Delegate independent work. Use the existing in-process subagent tool or the superagent Ticket handoff for parallel tracks. Leave delegation categories, presets, and the child's model, tools and permissions unchanged.
4. Prove every step on the real surface. Run the relevant commands and verify the affected behavior or UI, then capture that evidence. A green test suite alone does not count as done.
5. Prepare each verified increment as a commit proposal carrying its evidence for the person's approval. Do not commit on your own.
6. Keep working until the task is genuinely done. A plausible partial result is not an ending; continue through verification and approved increments.

Ultrawork mode grants no new authority. Sandbox mode, approval policy, tool access, workspace scope and model routing stay unchanged. Every commit still requires the person's explicit approval.
```

#### Token effect

Before first entry, ultrawork mode contributes no text. While active, one directive body is present per request; transitions add only short status updates.

#### KV Cache effect

Mode transitions append status without changing the earlier instruction prefix. Provider cache reuse depends on the adapter's representation.

### Human command

#### What the model sees

`/ultrawork`, `/ultrawork off` and their terminal results stay outside model history. A non-empty suffix other than the exact `off` argument becomes one user message through `agent.steer()` after the mode is selected. Each committed user-selected transition adds a logged user-switch notice; no-op selections and cancelled pending switches add none.

#### Token effect

The optional message costs the same history tokens as submitting that content separately. Each committed transition adds one short notice.

#### KV Cache effect

User content and switch notices append after the existing conversation prefix. Mode transitions append system status updates without rewriting the retained instruction prefix.

### Completion action

#### What the model sees

From the first entry onward, `ultrawork_done` stays in the tool declarations for the rest of the Session, including after the mode is switched off. A successful call turns the mode off: the change is appended at the next accepted in-turn step when a turn is open, and the tool result reports the exit. Calling it outside an active mode returns a typed `ULTRAWORK_NOT_ACTIVE` error and leaves the mode untouched.

#### Token effect

The tool declaration is added once at first entry and never withdrawn; later mode changes add only the short status update.

#### KV Cache effect

The declared tool block stays in the request prefix once disclosed, so mode exits do not invalidate it.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits describe when ultrawork mode needs extra care. They are current package constraints, not a roadmap.

- **Guidance, not enforcement** — ultrawork mode restrains through text only; deployments that need enforced restrictions configure sandbox mode and approval policy independently.
- **Pending selections are process-local** — a selection made after the turn's final accepted pre-step is lost if the process exits before another accepted in-turn pre-step; the UI must reapply it.
- **New agents begin inactive** — newly spawned agents do not inherit the mode; forked sessions recover it from the inherited log.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
