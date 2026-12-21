# Workflow orchestration

Describe one phase of a large job as a graph of nodes with a stable key, a self-contained prompt, and a delegation category. The workflow tool validates the graph before starting, delegates ready nodes to in-process subagents, and records run and node state as log-only session events that fold into a projection.

A node result is a claim. Perform a real test, build, or artifact check yourself, then record it through `verify`; the run counts as done only after every node is verified. No commit is made automatically, and every commit proposal still requires your approval.
