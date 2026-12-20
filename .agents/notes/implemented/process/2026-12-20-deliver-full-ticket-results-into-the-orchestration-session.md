# Agent Note: Deliver full Ticket results into the orchestration session

Status: implemented

English | [中文](2026-12-20-deliver-full-ticket-results-into-the-orchestration-session.zh.md)

## Problem

When a Ticket ends, the orchestration session received only a summary truncated at 600 characters plus a pointer to the Ticket's stored result, while the detailed outcome stayed in the Ticket's own conversation. A person coordinating work in the orchestration session could not see the result there, and a merge reply issued from the wrong conversation looked as though it could not complete. The fix must make the full outcome visible where the person coordinates work without changing merge or import semantics.

## Decision

The host formats a Ticket's end message into a result relay whose body is the complete result text, with the stored-result pointer retained as a deep link. Design Tickets add spec key points, the slice list, the frontier and the 合并/按清单做 next steps; implementation Tickets add the full report, changed files and a diff summary. Merge and import remain host-owned exact commands in the orchestration session with unchanged recognition, actor and thread matching, and merge path. The Ticket model, worktree, branch, review, checks and merge gates are untouched, and routine progress reports stay internal.

## Alternatives considered

Running the design session itself in the orchestration session, so the person never leaves it, was rejected: it would merge two Session roles, give the orchestrator read-only design tools and a worktree, and dismantle the design Ticket's retry and branch model — a far larger change than the visibility problem warrants. Keeping the 600-character truncation and adding a richer pointer was rejected because the person still cannot see the detail where they coordinate work, which is the complaint. Relay only design Tickets in full was rejected because the person asked for results visible across all Tickets, and implementation results have the same truncation problem.

## Consequences

Orchestration-session messages grow; the context budget that the 600-character cut-off protected is now spent on full results, which is the accepted cost of seeing the outcome in one place. The result relay is logged, so the fuller text reaching the model remains reconstructable from the session log. Because merge and import semantics are unchanged, the risk stays confined to report formatting and display, not to work authorization. The read-more pointer keeps the Ticket's stored result reachable for anyone who wants the original beyond what the relay carries.
