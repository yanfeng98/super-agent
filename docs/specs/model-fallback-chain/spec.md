# Model fallback chains

## Problem Statement

When a model route is rate limited, out of quota, or failing at the server or network layer, the current turn can only retry that same model or end with an error. A person with another configured model can manually switch and resend, but that interrupts the failed step, depends on noticing the outage, and makes it easy to lose progress. Provider retries also cannot move between providers, and some retry configurations can keep trying the same unreachable route indefinitely.

A silent global fallback would instead change models the person intended to use alone and could conceal configuration, context, content, or tool errors. People need an explicit ordered set of models that is chosen like a model, moves only on service availability failures, keeps a turn moving, resets predictably, and makes every switch visible and diagnosable.

## Solution

Let a person configure named, ordered fallback chains in Models settings. Each fallback entry selects a model and optional reasoning effort, and a chain may keep an optional per-entry retry limit. Chains appear as selectable model choices in the session model picker and as choices for the default model, so selecting a chain is as deliberate as selecting a model.

Every new turn starts from the chain's first entry. If the active entry hits an availability failure, it first uses its provider retry behavior within a finite budget (quota failures move on immediately). When that budget is spent, the next entry takes over for the failed step in the same turn, and the turn stays on that entry for its remaining steps. The next turn starts again from the first entry. Each entry is tried at most once, and a failure outside the availability set never advances or skips entries.

A fallback switch is visible in the conversation and in the model picker, is recorded in the session log as a model-visible notice plus structured switch facts, and is attributed to the actual model that served each request. When the whole chain is exhausted, the turn ends with an error that summarizes every attempted entry and its failure rather than cycling or silently substituting a model.

## User Stories

1. As a DSH user with several providers, I want to define a named ordered fallback chain in Models settings, so that I can decide quality and cost priority before an outage.
2. As a DSH user, I want each fallback entry to select a model and an optional reasoning effort, so that fallback models behave the way I configured them.
3. As a DSH user, I want to add, remove, rename, and reorder entries in a fallback chain, so that I can tune priority without recreating the chain.
4. As a DSH user, I want an invalid chain (fewer than two distinct entries, duplicate model entries, blank name, or invalid retry limit) to be refused with clear field errors, so that a broken chain cannot be selected.
5. As a DSH user, I want chains to appear alongside models in the session model picker, so that selecting a chain is as familiar as selecting a model.
6. As a DSH user, I want to set a fallback chain as my default model, so that new sessions get resilience without repeating the selection each time.
7. As a DSH user, I want selecting an ordinary model to leave the chain, so that a manual model choice is never silently overridden by fallback.
8. As a DSH user, I want every new turn to start from the chain's first entry, so that a recovered preferred model is used again without a manual reset.
9. As a DSH user, I want a turn that has switched to stay on the active fallback entry for its remaining steps, so that later steps do not oscillate between models.
10. As a DSH user, I want rate-limited, quota-exhausted, server-failing, timed-out, and network-failed requests to advance to the next entry, so that a provider outage does not end my task.
11. As a DSH user, I want quota failures to advance immediately without a pointless retry wait, so that I can get an answer from a usable model sooner.
12. As a DSH user, I want transient failures to use the configured retry behavior up to a finite budget before switching, so that a brief provider blip does not unnecessarily change models.
13. As a DSH user who configured unlimited reconnection or always-retry behavior, I want a selected chain to still advance after its bounded retry budget, so that an unreachable provider cannot stall the chain forever.
14. As a DSH user, I want credential, authentication, unsupported-model, context, content, tool, and cancellation failures to be reported without switching models, so that real problems are not hidden by another model.
15. As a DSH user, I want a missing, deleted, or misconfigured chain entry to fail visibly rather than being skipped, so that I can fix the configuration instead of receiving unexplained changes.
16. As a DSH user, I want the conversation to show a clear notice when a fallback switch happens and the model picker to show the active entry, so that I know which model is answering.
17. As a DSH user, I want the model to see a logged notice of the switch, so that it understands which model produced earlier turns and that the conversation continues as one history.
18. As a DSH user, I want a fallback switch to re-prepare the request for the destination model, including its capabilities and context-pressure checks, so that the retried request is valid for that model.
19. As a DSH user, I want a failed fallback preparation, such as failed switch compaction or a missing route, to stop and report rather than trying further models, so that non-availability problems are not masked.
20. As a DSH user, I want the session to tell me every entry that was attempted and why when the whole chain fails, so that I know what to fix or which model to choose next.
21. As a DSH user, I want failed attempts and partial output from failed requests not to leak into derived conversation history, so that the successful answer comes from one coherent request.
22. As a DSH user, I want cancelling during retry or fallback to stop promptly and prevent any further switch, so that Stop remains trustworthy.
23. As a DSH user, I want edits to a chain to take effect at the next new turn, so that a turn already in progress keeps the chain it started with.
24. As a DSH user, I want a session that still references a deleted chain to keep its saved selection and report the chain unavailable, so that history is preserved and the failure is explicit.
25. As a DSH user, I want fallback chains to work wherever I can choose a session model, including supported local continuable subagents, so that every conversation gets the same behavior.
26. As a DSH operator, I want each attempt, switch, and exhaustion recorded with the actual provider and model and with accurate usage attribution, so that I can diagnose failures and audit cost.

## Implementation Decisions

### Configuration and selection
- Fallback chains are a named collection in the settings document. Each chain has a stable identifier, a display name, an ordered list of fallback entries, and an optional per-entry retry limit. A rename changes only the display name; the stable identifier stays the same so existing sessions keep working.
- An entry names a provider, a model, and an optional reasoning effort. A configured chain requires at least two distinct provider/model entries, no duplicate provider/model pairs, a unique non-empty identifier and name, and a non-negative integer retry limit when one is supplied. Invalid configuration is rejected loudly at write and load time with field-level reasons.
- Chains are created, edited, reordered, and deleted in the Models settings page through the settings/config document, with the same read-only, conflict, cancel, and validation behavior as other settings editors. Chain edits are snapshotted at the start of a turn and apply at the next new turn.
- A model choice is either an ordinary model selection or a fallback-chain selection. The durable session log records the chosen chain identifier; ordinary model selections keep their current representation and old logs remain valid without migration. A session projection exposes the selected choice plus the active entry and latest switch so the picker and transcript can render it after reload.
- A fallback-chain selection is accepted wherever a session model is chosen: the composer picker, the model command, supported subagent selectors, and the default model setting. The shared model catalog lists chains separately from provider model groups. A chain selection has no session-level reasoning-effort override; each entry uses its own configured effort or the destination adapter's default, so the picker offers no effort row for a chain.
- The active fallback entry is turn-scoped runtime state, not a new user model selection. Each new turn resolves the latest chain configuration starting at the first entry. A process restart or resume does not carry an active fallback entry into a new turn, though durable fallback records remain in history.

### Turn lifecycle and fallback switching
- At the start of a new turn, the active agent resolves its selected chain to its first entry and captures a snapshot of the chain configuration. Selecting an ordinary model or another chain replaces the chain choice and clears the active fallback position for future recovery; an in-flight request is not mutated, and the manual choice wins at the next step or recovery boundary. Re-selecting the currently active chain is a no-op within the turn.
- When an active entry fails with an availability failure and its finite retry budget is spent, the next entry becomes the model selection for retrying the failed step in the same turn and step. The agent loop re-prepares the switch for the destination entry: it refreshes model-dependent prompt context and controls, resolves destination capabilities and tools, prepares the call, and applies existing model-switch context-pressure and compaction rules before logging the new request header. A preparation failure, including failed switch compaction or an unavailable route or credential, ends the turn as an error and does not advance to a further entry.
- Availability failures are rate limiting, quota exhaustion, server failures, timeouts, transport or stream-loss failures, and equivalent normalized HTTP 429/5xx failures. Quota failures advance immediately without same-entry retry. Other availability failures use the entry's provider retry policy for its eligible codes and backoff within a finite budget: an explicit chain retry limit caps that budget, and unbounded provider retry modes (always retry or unbounded connection reconnection) are capped at the chain limit when set or at the provider policy's applicable normal finite limit when not, so they cannot prevent fallback.
- Each fallback entry has an independent retry budget, including two entries served by the same provider route; switching entries resets the attempt count for the new entry. Each entry is attempted at most once per chain walk. When the last entry exhausts its budget or immediately fails with a quota availability failure, the turn ends with a structured error summarizing every attempted entry's provider/model and failure; the chain does not loop back or repeat entries.
- Non-availability failures never advance the chain and never cause an entry to be skipped. Under default retry policies they end the turn immediately; a provider policy that explicitly retries a non-availability code keeps its own behavior but still cannot trigger fallback. Cancellation, abort, or plugin disposal stops active waits and forbids any further switch or fallback event. A chain that is missing, deleted, or invalid at turn start fails before a model request with an actionable error while preserving the saved selection.

### Durability, visibility, and attribution
- A successful fallback switch records a durable structured event before the retry, carrying the chain identifier, from and to entry positions and model selections, the failure facts, and the turn and step position. Each request header records the actual provider/model/effort that served it, and each assistant message and usage record is attributed to that actual entry.
- A fallback switch also appends one logged model-visible context notice whose source identifies the fallback and whose text names the previous and new models. This single notice serves as the conversation's visible switch notice and the model's notice of the new route; it is not duplicated. The model picker and transcript projection show the selected chain and the currently active entry, including a fallback indication when the active entry is not the chain's first entry.
- Failed request attempts remain non-model-visible failure records and never contribute partial output to derived history. The retried request is built from the same durable history plus the logged switch notice. When the chain is exhausted, the final error lists each attempted entry and failure; no further model request is made.

### UI
- Models settings gains a fallback-chain section for creating, editing, reordering entries, setting optional reasoning effort and an optional retry limit, and deleting chains. Inline validation reports refused fields, an opened editor keeps its draft, and destructive deletion follows existing settings confirmation patterns. All copy is localized through the client dictionaries with sentence-case English labels.
- The composer picker, model command, default-model selector, and supported subagent selectors display chains as a separate group from provider model groups. Selecting a chain reuses existing pending, settled, and failure behavior for model choices. When a chain is active, the picker identifies the chain and, after a switch, the active fallback entry; no reasoning-effort control is shown for a chain choice.

## Testing Decisions

Tests should assert externally observable behavior through the highest seams: the settings/config layer, the agent loop with fake providers and retry policies, the session log and projections, and the client model-selection/settings surfaces. They should avoid asserting internal listener order or private data structures; where retry-versus-fallback arbitration matters, observe provider requests, waits, and recorded events instead.

- Settings and validation tests cover creating, editing, reordering, renaming, and deleting chains; persistence through the settings layer; refusal of invalid chains with field errors; applying edits at the next turn; and preserving a deleted chain's saved selection with a clear unavailable failure.
- Agent-loop integration tests use controllable fake adapters and providers to cover every availability failure class, immediate quota fallback, finite retry budgets over bounded, unbounded-connection, and always-retry policies, independent budgets for two entries on the same provider, sequential entry order, no cycling, per-turn reset, within-turn stickiness, manual selection clearing fallback, cancellation and disposal, exhaustion summaries, failed-attempt output staying non-model-visible, actual-model request headers and usage attribution, and destination re-preparation including switch-compaction failure and unavailable routes. Use deterministic waits/fake clocks so CI does not depend on wall-clock backoff.
- Non-availability failures must have tests proving they never advance or skip entries, including missing credentials, authentication, unsupported model, context/compaction failure, content refusal, malformed or empty response, invalid tool arguments, tool failures, and cancellation. A policy that retries a non-availability code may keep retrying it but must not advance the chain.
- Session durability and projection tests cover loading old logs with ordinary model selections unchanged, recording and replaying fallback switches and the model-visible notice, rendering the active entry after reload, starting the first entry on a new turn or resume, and preserving the saved selection when the chain is gone.
- Client tests cover the fallback-chain settings editor (create, reorder, validation, save/cancel, deletion), chain entries in the composer picker and model command (separate group, pending/settled/failure behavior, no effort control, active-entry indication), the default-model selector accepting chains, localized copy, and accessibility through the existing settings and model-selection test patterns.
- Add a keyless recorded-session snapshot for a turn that falls back and continues with the destination model, showing the switch notice, event sequence, and final assistant output. Because session events and model choice change, update the TypeScript and Python SDK expected outputs in the same change. Prior art includes the request-retry integration tests, model-selection and agent-loop recovery tests, session projection/replay tests, and the model picker and Models settings client tests.

## Out of Scope

- Automatic fallback for an ordinary model selection that is not part of a selected chain; global fallback lists, per-model next-model maps, weighted routing, load balancing, or hidden provider routing.
- Background health probes or automatic return to the primary entry before the next turn; persistent degraded state shared across turns, sessions, or agents.
- Fallback for tool failures, content refusals, malformed/empty/invalid model output, context-window or compaction failures, invalid requests, authentication or credential failures, unsupported or unknown models, missing routes, cancellation, or other non-availability failures.
- Skipping or trying around a missing, deleted, misconfigured, or unavailable chain entry.
- Direct model calls that do not go through the agent-loop model choice (for example auxiliary summarization, title generation, or memory calls), except that existing model-switch context-pressure and compaction checks still apply when a fallback switch prepares its destination request.
- Changing provider retry-policy semantics for ordinary model selections; chain-scoped retry capping and arbitration apply only while a fallback chain is selected.
- Multi-chain composition, nested chains, conditional or time-based chains, or automatic chain selection from user intent.

## Further Notes

Selecting a fallback chain deliberately caps unbounded retry behavior for its entries. The documented explanation should tell users that a chain keeps the provider's backoff and retryable codes for availability failures but makes the per-entry budget finite so fallback can occur, while ordinary model selections retain their existing retry behavior.

A fallback switch follows the same destination-validation rules as a manual model switch, including context-pressure checks and compaction. If the destination cannot accept the current history or cannot be prepared, the switch fails as a turn error instead of silently skipping to another entry; the person can fix the problem or choose a different chain.

The product behavior, terminology, and decision boundaries are those confirmed in this design interview. Existing model-selection logs remain readable; new durable records should stay safely interpretable by older readers, and a session format version increases only if existing discriminators cannot prevent unsafe interpretation.
