# Agent Note: Workflow state lives in the DSH session log, not a separate WAL engine

Status: implemented

English | [中文](2026-12-20-workflow-state-lives-in-the-dsh-session-log-not-a-separate-wal-engine.zh.md)

## Problem

oh-my-openagent's mass ulw journals DAG runs in its own write-ahead log with a sequenced event channel, a gap-free catch-up protocol, and RPC methods for external viewers. Porting that engine into DSH would add a second persistence system beside the session log, a new transport, and a viewer protocol whose only consumers are an external side pane DSH does not ship. DSH already records per-agent state as log-only session events and folds them into projections that survive resume, fork and compaction. A decision is needed on where workflow run and node state lives, since that choice fixes the persistence and recovery architecture.

## Decision

Record workflow run and node state as log-only session events and fold them into a session projection that derives current state for readers. Runs are journaled, and a session that dies mid-run pauses and resumes with the results of completed nodes reused. No separate write-ahead log, no new transport, and no external viewer RPC is introduced. The workflow tool reads state through the projection, and state stays out of the model transcript. This keeps workflow persistence on the same durable, replayable substrate as the other per-agent modes.

## Alternatives considered

Import upstream's WAL engine and viewer protocol: rejected because it adds a second persistence system and a transport whose only consumers are a side pane DSH does not ship, and it would duplicate the recovery guarantees the session log already provides. Keep runs purely in memory: rejected because a session that dies mid-run would lose completed work, which the person explicitly required to survive. Store state in a separate database keyed by run id: rejected because it would not follow session resume, fork and compaction and would need its own retention and authorization rules.

## Consequences

Run and node state are durable, replayable and never enter the model transcript. State is scoped to one session, so a cross-session viewer is not available and a live Web DAG panel is deferred to a later change. Recovery reuses cached node results and follows the same projection conventions as the other per-agent modes. Adding a viewer later means reading the event stream directly rather than inheriting an upstream RPC protocol. The choice changes no authority: sandbox, approval, tools, workspace scope and the human commit gate stay as they are.
