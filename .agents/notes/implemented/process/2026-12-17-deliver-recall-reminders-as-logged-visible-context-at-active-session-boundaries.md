# Agent Note: Deliver recall reminders as logged visible context at active-session boundaries

Status: implemented

English | [中文](2026-12-17-deliver-recall-reminders-as-logged-visible-context-at-active-session-boundaries.zh.md)

## Problem

A background read-only advisor may find a stored note that would change the agent's next action. Delivery is risky: an immediate interruption can overwrite a streaming final answer, waking an idle session spends a model round the user did not ask for, an unlogged hidden injection violates DSH's rule that whatever reaches a model request is reconstructable from the session log, and an invisible reminder leaves the user unable to tell why the agent changed course. A pull-only memory search avoids these risks but loses proactive recall at the moment the note matters.

## Decision

Each accepted reminder becomes a durable sourced user-role message in the session log, with a fixed reference-only frame, the source note path, and the message that the current task stands and this is not user approval. Web renders it as a distinct memory-reminder context block; other hosts show the same logged message. Delivery happens only while a top-level session is active, either after a tool result before the next model step or before the next model request. It never interrupts a streaming final answer and never wakes an idle session. The shown-path ledger is derived from the session log, so duplicates stay suppressed across resume and fork; pending reminders live only in memory and are dropped when the session closes or an accepted compaction replaces the transcript they describe. The recall advisor stays read-only and its failures never block the task.

## Alternatives considered

Inject a hidden message the model sees but the log and UI do not; steer the main session as soon as the advisor finishes; wake an idle session to deliver a reminder; keep reminders in the system prompt or baseline memory without a session message; provide only a pull memory-search tool with no proactive recall.

## Consequences

Reminders consume context tokens and remain in history until compaction, and a reminder can arrive later than the ideal moment when the session is finishing an answer. Users and the model can both audit why memory surfaced. Final answers and idle sessions stay undisturbed, the session log remains the single source of what the model saw, and recall failure degrades silently without failing the task. The fixed framing and observation-only gate reduce, but do not eliminate, the chance that a reminder is read as an instruction.
