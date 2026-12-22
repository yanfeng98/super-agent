---
description: "Opt-in dependency-ordered workflow runs through one action tool and a status command, with log-only state and a human commit gate."
kind: "package-bundle"
---

# @deepseek-ai/dsh-workflow

English | [中文](README.zh.md)

## Summary

Run one phase of a large job as a dependency-ordered graph of self-contained tasks, delegated to in-process subagents and verified by real checks before the run counts as done. The capability ships as an opt-in bundle because it depends on the experimental worktree service.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Dev Note](#dev-note)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

Open **Settings → Integrated capabilities** and turn on **Parallel workflow**, or enable the **Workflow orchestration** bundle in the Plugins page. Saving applies the change at once without editing a profile or JSONC file. Profiles without the Web application may select `@deepseek-ai/dsh-workflow` in `dsh.profile.bundles`; the patch loads the experimental worktree runtime and this plugin together. Turning the bundle off unmounts the workflow tool and the `/workflow` command without changing any stored Session.

The model calls the `workflow` tool with an `action`. `define` validates a definition with a stable `key`, a human `name`, and nodes carrying an `id`, a self-contained English `prompt`, a delegation `category`, optional `dependsOn` ids, an optional `label`, an optional `writesFiles` flag, and optional `load_skills`. `start` is idempotent by key: the same key and definition reuse the existing run, and a changed definition starts a new one. A run interrupted by a session restart pauses; `start` with the same key and definition or `attach` with the run id resumes it and reuses completed node results. `attach` rebinds only a live run of the calling session and refuses a changed definition or a settled run. `snapshot` is a one-off read of current status by run id or key. `verify` records the real check the main agent performed and marks the run done only after every node is verified. `retry` re-attempts failed or cancelled nodes, or a named subset with optional edited prompts, and reuses completed results; a skipped node needs a failed ancestor in the same retry batch. `cancel` stops a running run with a reason recorded in the log-only node events. `send` steers a running child in place or wakes a finished node's still-resident child with its prior result as context, and refuses a child that cannot be continued. `amend` re-runs changed or added nodes and their transitive dependents while keeping unchanged completed results; a change to `load_skills` alone re-runs no node, and changing a running node is refused.

Independent nodes start together in a wave; verifying a node starts the nodes that waited on it. Each node is delegated to an in-process spawn subagent. The category appends its fixed guidance to the child's initial prompt and changes no model, provider, effort, tool, preset, or permission. Dependency edges order nodes and carry no data: nodes write and read named workflow handoff files themselves. Running nodes stay within the configured concurrency cap (default four, also bounded by live subagent capacity), and nodes beyond the cap queue instead of failing. A child that ends without completing fails its node, skips its unfinished dependents, and settles the run; the main agent can then `retry`, `send`, `amend`, or `cancel` it. A cancelled run accepts no further verification or scheduling.

A node that sets `writesFiles` runs in its own Git worktree created from a pinned local commit. The main agent returns to the source checkout before the child starts, so parallel write nodes cannot collide and their changes never reach the source checkout. The `workspace-write` boundary follows the node's worktree. Read-only nodes need no worktree. The main agent aggregates results; branches are never auto-merged and no commit is made automatically.

When a definition declares `decisions`, `start` asks each person-only question from the main Session before any dependent node runs. A timed-out, skipped, or unavailable answer is not an answer and stops the run.

<a id="understand-the-implementation"></a>
## Understand the implementation

[`cordis.patch.yml`](cordis.patch.yml) inserts the worktree runtime row and this plugin row. [`src/index.ts`](src/index.ts) registers the tool and the command on the calling fiber, so bundle removal unmounts both. [`src/service.ts`](src/service.ts) creates one worktree per write node from the run's pinned base commit, restores the main agent's directory, and starts the child in that worktree. Run and node state is appended as log-only `workflow/run` and `workflow/node` Session events and folded by a host-only projection; the service reads that projection and never puts state in model history. On session disposal or runtime unload, a running run pauses and interrupted nodes return to pending; resume, fork, and compaction restore its state, and completed results are reused. The command result is rendered by the dispatching UI and its lifecycle events are log-only.

The runtime never issues a commit. Verification is a tool-level contract: the main agent performs a real test, build, or artifact check and records it through `verify`. Every commit proposal still requires the person's approval.

<a id="further-exploration"></a>
## Further Exploration

- `packages/session/session-projection/README.md` — the fold and checkpoint contract.
- `.agents/skills/agent-experience/SKILL.md` — the tool-design rules behind prompt-only categories.

<a id="dev-note"></a>
## Dev Note

None.

<a id="model-experience"></a>
## Model Experience

### Workflow tool

#### What the model sees

The tool has one `action` discriminator and a bounded structured result. Its description states that a node report is a claim, that verification and the human commit gate are required, and that attach resumes a paused run while retry, cancel, send, and amend recover a run without restarting unchanged work.

#### Token effect

The schema has a fixed cost while the bundle is mounted. Each call appends its arguments and a bounded result to ordinary tool history; run and node state is logged separately and does not enter the model request.

#### KV Cache effect

Unchanged tool schemas retain their request prefix. Calls append after prior history.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Run state is scoped to one Session; no cross-Session viewer is available.
- The live Web DAG viewer arrives in a later slice.
