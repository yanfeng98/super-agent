# In-place message edit that leaves no trace

## Problem Statement

A person who sends a wrong message can only fix it today with **Edit and resend**: the action forks the Session immediately before the message, sends the edited text into a new branch, and leaves the original Session untouched. In practice the person sees a second conversation, the message appears twice across the two conversations, and they cannot tell whether the model answered twice.

The person wants the correction to happen in the conversation they are already in: replace that message, drop everything after it, and continue from there, so the conversation reads as if the wrong message had never been sent.

The person also requires the discarded content to leave **no trace**: not in the conversation, not in the model's context, and not in the stored Session log or in session full-text search.

That last requirement is what makes this more than a UI change, and it is the reason the work reaches storage and search. The Session log is the durable source of truth: the conversation and every model request are derived from it, and the full-text index is derived from it as well. Anything the conversation or a model request ever saw is reconstructable from the log. "Not recorded anywhere" therefore cannot be satisfied by a view-only or model-context-only change: the stored log has to be truncated and the derived index purged. The repository currently guarantees that committed events are never rewritten; this feature deliberately withdraws that guarantee, and the person explicitly accepted the trade-off.

## Solution

Editing a sent user message happens in place, in the same Session: the same Session id, sidebar row, title and workspace position are kept. The message and every event after it are removed from the stored log; derived projection caches and the session's full-text search rows are purged with them; the Session is re-opened from the rewritten log, so the conversation and the model context contain only the corrected history; and the edited text is then admitted as a new Turn from that point.

If a Turn is still generating, it is cancelled and allowed to settle first, and the partial reply is discarded with the rest. Queued but unsent inputs are discarded too. Editing works for messages in the Session's own history and for messages inherited from a fork prefix, in which case the inherited boundary is rewritten together with the log. A storage backend that cannot rewrite a committed Session (the SQLite session backend) refuses the edit with an actionable error. Other clients showing the same Session are invalidated and reload it. The old fork-based edit-and-resend path, including its fork/create access requirements and its title increment, is removed.

## User Stories

1. As a person who sent a wrong message, I want to correct it and resend it, so that the conversation continues as if I had sent the corrected text.
2. As a person correcting a message, I want the correction to stay in the same conversation, so that I do not accumulate extra conversations in the sidebar.
3. As a person correcting a message, I want everything after the corrected message to disappear from the conversation, so that the conversation reflects only what I want to keep.
4. As a person correcting a message, I want the corrected text to be the only copy in the conversation, so that I never see the message twice.
5. As a person correcting a message, I want the assistant to answer the corrected text exactly once, so that I do not pay for or read a duplicate turn.
6. As a person correcting a message while the assistant is still replying, I want the reply cancelled first, so that the discarded reply does not keep consuming tokens.
7. As a person correcting a message, I want the action to warn that it permanently deletes the message and everything after it and cannot be undone, so that I do not trigger it by accident.
8. As a person who cares about privacy, I want the discarded content gone from the stored Session log, so that it cannot be read, exported or restored later.
9. As a person searching my sessions, I want the discarded text not to appear in full-text search, so that the correction is complete everywhere.
10. As a person correcting a message in a conversation branched from another one, I want the correction to work there too, so that inherited history does not block me.
11. As a person with unsent queued messages, I understand and accept that they are discarded together with the later content.
12. As a person on a storage backend that cannot rewrite sessions, I want a clear refusal that names the limitation, so that I know why the action is unavailable.
13. As a person with the same conversation open in another tab or client, I want that client to reload after the rewrite, so that it neither shows stale content nor sends against it.
14. As a person editing the first message, I want the conversation to restart from that message, so that the whole conversation matches my corrected intent.
15. As a person correcting a message, I want the Session id, sidebar row, title, workspace position and pin/archive state to stay as they were, so that the conversation is still the same entry.
16. As a person correcting a message, I want the model's next context to contain only the corrected conversation, so that it does not answer from discarded content.
17. As a person correcting a message, I want plain-text messages to be editable and attachments, steering messages and injected context to be clearly unavailable, so that I know what the action supports.
18. As a person correcting a message, I want the action to be unavailable without prompt or cancel access, so that permissions stay meaningful.
19. As a person correcting a message, I want a failed rewrite to leave the stored Session exactly as it was, so that a failure cannot corrupt my conversation.
20. As a maintainer, I want the rewrite to be atomic per backend, so that a crash cannot leave a half-rewritten Session.
21. As a maintainer, I want the projection cache and the search index purged with the rewrite, so that no derived state outlives the deleted events.
22. As a maintainer, I want the persistence contract and its documentation updated in the same change, so that the codebase's stated guarantees stay truthful.

## Implementation Decisions

**Entry point.** A new destructive Host command, `session/edit`, is the only entry point for editing a sent message; it replaces the current client-side fork/prompt orchestration. The client no longer needs `session/fork`, `session/create`, workspace lookup, or the boundary sequence for editing. The command carries the Session id, the durable target message id, and the edited text, and returns after the edited text has been admitted as the next Turn.

**Target validation.** The target must be a durable, append-origin, plain-text user message that opens its Turn. Steering messages, injected context, replacement messages, messages with attachments or unknown blocks, and messages whose Turn is absent from the log are not editable. The Host validates this again; the UI merely explains the reason.

**Exclusivity and cancellation.** The command takes exclusive control of the Session for its duration, serialized with other edits and with deletion, and refuses while another process holds the Session's write lease. A running Turn is cancelled and the command waits for it to settle before touching storage; the cancelled reply is discarded with the rest.

**Truncation boundary.** The boundary is the target Turn's `turn/start` sequence: events from that sequence onward are removed. The retained prefix keeps every earlier Turn, title event and other record. The pending inbox messages at edit time (the target itself and any queued unsent inputs) are discarded: every `agent/inbox/spliced` event in the retained prefix that inserted one of those messages is rewritten to drop it, keeping the event in place with an empty insertion so that no sequence number is renumbered. The target message's own event, its claim splice and its Turn markers are past the boundary and disappear with it.

**Storage rewrite.** The stored Session is replaced atomically per backend: the complete replacement (header line, inherited cut, events) is written and swapped, so a crash leaves either the old Session or the new one. The persistence service gains a rewrite capability with the same exclusivity rules as removal; its documented "events are never rewritten" contract is amended to describe this one destructive exception. The JSONL session backend supports the rewrite; the SQLite session backend refuses it with a typed error that the UI reports as an unsupported-backend limitation.

**Inherited-prefix rewrite.** When the boundary falls inside a fork's inherited prefix, the persisted inherited-event count shrinks to the boundary, a `session/end-seed` marker is written at the new boundary, and `isSeeded` becomes false when no inherited events remain. When the boundary is after the seed, the seed metadata is unchanged. This is what lets a message inside a branch's inherited history be edited.

**Live state rebuild.** The live Agent and Session are released before the rewrite and re-opened from the rewritten log afterwards, so every surface, projection, inbox claim and model context is rebuilt from the new log rather than patched in memory. The Session id, header identity, workspace slot and the title events before the boundary are preserved; the next Turn takes the number of the Turn that was removed.

**Derived state.** The Session's persisted projection-cache rows are deleted as part of the rewrite, because a checkpoint newer than the log must never be restored; they rebuild on the next open. The Session's full-text search rows are purged so the discarded text is not searchable immediately; the derived index's normal reconciliation remains the fallback.

**Exactly one send.** After the rewrite and re-open, the edited text is admitted through the existing prompt path as the next Turn, so exactly one user message event and one Turn result; the prompt path's pending-echo reconciliation is preserved and must render one bubble only. The edit command does not fork, create or rename anything.

**Client.** The editing client stays on the same Session and reloads its history after the command returns: it drops the local journal and snapshot for the Session and refetches. The edit dialog states that the message and everything after it are permanently deleted from the record and from search and cannot be undone. The action is offered only for ordinary (non-subagent) Sessions with prompt access, plus cancel access while a Turn is running.

**Other clients.** Connected clients are told through a Host event that the Session was rewritten and reload it; a client must not keep rendering the discarded events or send against them.

**Failure handling.** Cancellation, rewrite, re-open and admission failures are typed and reported; a failed rewrite leaves the stored Session unchanged; a successful rewrite whose re-open or admission fails leaves a consistent, re-openable Session without a new Turn, and the edited text is not lost silently.

## Testing Decisions

Tests assert external behavior only: the stored log as a fresh reader sees it, the conversation the UI renders, the model request that follows the edit, and search results.

- Session persistence: rewriting produces a contiguous log with the removed events absent, the header and inherited cut updated correctly (own history, seed interior, seed end, first message), the old Session is unchanged when the rewrite fails, and unsupported backends refuse.
- Session store and projections: a Session re-opened from the rewritten log exposes only the corrected history and a consistent inbox; the projection cache no longer restores rows past the new log.
- Host edit command: target validation, cancel-first and settle, boundary selection, inbox admission scrubbing, cache and search purge, re-open, and exactly one prompt admission; concurrent edits and deletion are refused or serialized.
- Session query and search: after the edit, the discarded text returns no hit for that Session; the corrected text does.
- Client Chat: the dialog warns about permanent deletion, a submit sends once, the Session id and sidebar row do not change, the history reloads to the corrected conversation, and a pending echo plus the durable message render as one bubble (regression for the reported double bubble).
- Web end to end: seed a Session, edit a middle message, and assert the later conversation disappears, the same row remains, exactly one edited bubble and one Turn appear, and search no longer finds the discarded text.
- Prior art: the JSONL fork/remove/recovery tests, the session-store surface tests, the Host delete and prompt-admission tests, the session-query full-text tests, the ui-chat component tests, and the existing message-actions Web e2e.

## Out of Scope

Editing assistant messages, steering messages, injected context, tool results, attachment-bearing messages or unknown content blocks. Undo, restore or any recovery of the discarded content. Deleting attachment blobs that were referenced only by discarded messages, and deleting subagent or side-conversation records created by discarded Turns. The SQLite session backend (refused rather than implemented). Re-admitting queued unsent inputs (they are discarded by decision). Changing compaction's replacement semantics or the transcript's append-origin rule for other replacement kinds. Real-time collaborative editing beyond invalidation and reload.

## Further Notes

**Why the machinery.** "No trace" targets the source of truth and its derived index, not the view: truncating only the rendered conversation or the model context would leave the content readable, exportable and searchable. That is the whole reason this change touches session storage, projection caches and full-text search.

**Accepted risk.** The append-only storage guarantee is deliberately withdrawn for this operation. The persistence contract, backend capability flags, and any released-session-data policy text must be updated in the same change, and the decision is recorded as an ADR. Backends that keep committed artifacts append-only cannot offer the feature and must say so.

**Title.** Title events after the boundary are deleted, so the conversation keeps the last title from before the edit, or regenerates a fallback title from the corrected message.

**Concurrency.** A rewrite while another process holds the Session's write lease must be refused. A client that received the rewrite event but has unsent local input must reload and must not submit the stale draft against the rewritten Session.

**Provider-side history.** Content already sent to a model provider cannot be retracted from the provider; the guarantee covers this repository's own records and derived indexes.

**Deliberate limitation.** The action is destructive by design; there is no undo, and the dialog says so.
