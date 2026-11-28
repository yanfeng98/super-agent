# Agent Note: Hand off engineering work as a manifest, not a shared issue tracker

Status: implemented

English | [中文](2026-11-28-superagent-handoff-manifest-over-issue-tracker.zh.md)

## Problem

An engineering design session ends with a confirmed spec and its issue entries, published either as local Markdown files or as issues on GitHub, GitLab, or another tracker. Superagent executes each unit as a [Ticket](../../../../apps/web/native/dsh-superagent/docs/001-domain.md#concepts) with its own authorization, worktree, Executor Session, review, checks, and merge gates. The two models overlap, so the first integration that suggests itself is to let the tracker be the execution queue: poll or subscribe to the labeled issues, create a Ticket per issue, and write status back.

That coupling is the problem. A tracker records what the design team decided; Superagent records who may do the work, where it runs, and whether it may land. Mirroring one into the other makes both stores partial copies of the same facts, and every restart, missed event, or failed write leaves them disagreeing. Tracker identities also do not map to Superagent's Sources or Mandates, so an issue author cannot authorize work merely by opening an issue, and issue text arrives from arbitrary authors whereas Superagent expects the operator's explicit request. Native tracker blocking links are platform-specific and, to the executing agent, advisory; Superagent needs a start relation and a merge relation that the host enforces. The handoff needs one reviewed artifact that carries the confirmed plan without becoming a second live queue.

## Decision

The design session writes a handoff manifest, `docs/specs/<feature>/superagent.yml`, beside its spec and in the same change. The manifest restates the confirmed spec and its issue entries in fixed fields: the feature, the source (a feature spec, or a retrospective's environment entries), the spec path or URL, and for each entry its key, title, worktree name, `depends_on`, and acceptance criteria. The [eng-to-superagent skill](../../../../packages/skill/skill-superagent/assets/eng-to-superagent/SKILL.md) writes it; [GLOSSARY.md](../../../../GLOSSARY.md) names what moves across.

A person then imports the manifest in Superagent. Each entry becomes one Ticket with the entry's title and worktree name. Every `depends_on` is recorded as two relations on the Ticket: a start gate, which holds its first Assignment until the blocker merges, and a merge gate, which keeps it from merging until the blocker has merged. The import is all-or-nothing and idempotent: the feature and key identify a Ticket, an identical entry is reused, and a changed or dropped entry refuses the whole import with every offending entry named. Import authority is the person's explicit request, not an Eval decision and not the issue author's identity; the resulting Tickets carry an import Mandate.

The issue entries remain the design-side unit of work and the Ticket is the execution-side unit. Nothing writes execution state back to the tracker, and nothing reads the tracker into Superagent.

## Alternatives considered

**Use the tracker as the live execution queue.** A bridge would watch the configured tracker, turn labeled issues into Tickets, and mirror status back. It loses for several reasons. The two stores would hold partial execution state that must reconcile after every restart, missed event, and failed write. Tracker status cannot express the Ticket's pending/running/ended state, review rounds, checks, merge gates, or worktree. Native blocking links are platform-specific and advisory where the Ticket needs host-enforced start and merge relations. Tracker identities are not Source identities, so the bridge must invent an authorization path for arbitrary issue authors. And the bridge adds an always-on credentialed service with partial-failure states (issue created without a Ticket, or the reverse).

**Create Tickets from the design session through Superagent's API or a tool.** The design session would need live Superagent credentials and state; a failure halfway leaves a partial plan; the confirmed plan exists only as tool calls rather than a reviewable artifact; and authority would rest on an agent session's action instead of a person's explicit import.

**Retype each issue in the panel.** Retyping drops acceptance criteria and blocking edges, creates no idempotent identity, and makes a repeat or partial handoff indistinguishable from a new plan.

**Watch the local Markdown issue files as the queue.** Those files are design-side working documents without a fixed import contract, so nothing validates their fields, dependencies, or worktree names, and nothing refuses a divergent or partial plan.

## Consequences

- The handoff artifact is versioned with its spec and reviewed in the same change, so a plan change is visible where the design is reviewed.
- Superagent remains the only execution authority; the tracker never becomes a second source of Ticket status.
- A repeated import creates nothing, and a divergent manifest is refused whole, so a person cannot create half a plan or silently re-plan an imported feature.
- The cost is a manual handoff step and no execution status in the tracker. People who work in the tracker see the design plan, not progress; progress stays in the Superagent panel and the Ticket threads.
- A changed plan after import needs a new feature identifier or explicit human handling rather than an in-place edit.
- Blocked work waits by construction: the frontier is enforced by start gates instead of by an agent choosing to respect an edge, so an idle Executor cannot pick blocked work early.
- The fixed, narrow manifest fields carry no priority, assignee, estimate, or free-form notes. A later tracker integration can still feed the same manifest instead of replacing it.
