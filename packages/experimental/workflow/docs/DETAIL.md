# Workflow orchestration

Describe one phase of a large job as a graph of nodes with a stable key, a self-contained prompt, and a delegation category. The workflow tool validates the graph before starting, then delegates ready nodes to in-process subagents in parallel waves: independent nodes start together, a node starts once its prerequisites are verified, and running nodes stay within the configured concurrency cap (default four, also bounded by live subagent capacity). Data travels through workflow handoff files that the prompts name, not through dependency edges. Run and node state is recorded as log-only session events that fold into a projection.

A node that sets `writesFiles` runs in its own Git worktree created from a pinned local commit. The main agent returns to the source checkout before the child starts, so parallel write nodes cannot collide and their changes never reach the source checkout. The `workspace-write` boundary follows the node's worktree, and read-only nodes need none.

A node result is a claim. Perform a real test, build, or artifact check yourself, then record it through `verify`; the run counts as done only after every node is verified. No commit is made automatically, and every commit proposal still requires your approval.

A child that ends without completing fails its node, skips its unfinished dependents, and settles the run. Call `retry` to re-attempt failed or cancelled nodes, optionally naming a subset and edited prompts; completed results are reused and skipped nodes need a failed ancestor in the same batch. Call `cancel` with a reason to stop a running run; the reason is recorded in the log-only node events and no later action advances the run.
