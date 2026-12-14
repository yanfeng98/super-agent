# Agent Note: Editing a sent message rewrites the committed Session log

Status: implemented

English | [中文](2026-12-14-editing-a-sent-message-rewrites-the-committed-session-log.zh.md)

## Problem

The only way to fix a sent message was "Edit and resend", which forks the Session before the message and sends the edited text into a new branch. In practice that produces a second conversation, leaves the message visible in both conversations, and makes it unclear whether the model answered twice. The person wants the correction to happen in the conversation they are in, with everything after the message discarded, and requires that the discarded content leave no trace in the conversation, the model context, the stored Session log or session full-text search. The Session log is the durable source of truth and the search index is derived from it, so "no trace" cannot be met by changing only the rendered conversation or the model surface: the committed log must be truncated and the derived state purged. The storage contract currently states that committed events are never rewritten, so this decision deliberately withdraws that guarantee.

## Decision

A new destructive Host edit command rewrites the stored Session in place. It takes exclusive control of the Session, cancels a running Turn and waits for it to settle, then truncates the log at the target Turn's start, scrubs the retained inbox admissions of the target and of every queued unsent input, and rewrites the inherited-seed count and marker when the boundary falls inside a fork prefix. It replaces the stored Session atomically per backend, deletes the Session's persisted projection-cache rows, purges its full-text search rows, releases and re-opens the live Session from the rewritten log, and admits the edited text as the next Turn. The Session keeps its id, header identity, workspace slot and the title events before the boundary. The persistence contract gains one documented destructive exception and a rewrite capability; the JSONL backend implements it and the SQLite backend refuses it. Connected clients are invalidated and reload the Session.

## Alternatives considered

- **Fork or rewind plus archiving** — the previous edit-and-resend path and the removed rewind bundle keep the log append-only and produce the visible same-conversation effect, but the discarded content stays in the archived source Session and remains searchable, so they fail the no-trace requirement.
- **Fork plus permanent deletion of the source** — leaves no trace and reuses existing deletion, but changes the Session id, destroys the entire source record, and depends on a backend that supports removal; it also turns a correction into a deletion in disguise.
- **Surface replacement inside the same Session** — only changes the model-visible surface. The human transcript deliberately renders append-origin events and treats replacement copies as model-only, so the old messages would stay visible and the edited text would not appear as the user's message; the conversation would not change.
- **Keep the append-only guarantee and accept the trace** — the previously chosen direction; the person rejected it once the no-trace requirement was stated.
- **Block the feature instead of breaking the invariant** — rejected because the person explicitly accepted the trade-off and the capability is wanted.

## Consequences

The append-only guarantee no longer holds for this operation: the discarded turns are permanently lost from the record, and audit or forensic reconstruction of them becomes impossible by design. Persistence backends diverge — JSONL supports the rewrite while the SQLite session backend refuses it, so the feature is unavailable there and must say so. Every derived state becomes the rewrite's responsibility: projection caches, the full-text index, the live Agent, and every connected client's journal; a missed invalidation shows stale content or lets a client act on deleted events. The rewrite is a multi-step destructive operation that must be exclusive and atomic per backend, so failure paths need typed errors and a clear guarantee that a failed rewrite leaves the stored Session untouched. The client must keep the same Session and reload its history, and the old fork-based edit path with its fork/create access requirements is removed. A branch's inherited prefix can shrink, so seed metadata becomes rewritable. There is no undo.
