## Summary

Fixed four integration defects in the model fallback chain feature. A fallback switch no longer records a successful switch event and model-visible notice for a destination route that cannot serve the request; a manual model choice made during a provider retry wait now wins at that recovery boundary instead of letting the stale chain entry retry; the Models fallback-chain editor clears a reasoning effort unsupported by a newly selected model and tracks an open editor by stable chain id so a list shift cannot retarget or block its save.

### Smallest view

- `packages/core/agent-loop/src/agent.ts`: request preparation rejects a middleware-only route while a fallback switch is pending, so the switch event and notice are not committed for an unavailable destination; retry decisions re-check that the chain is still the active choice before continuing with the stale entry.
- `packages/client/ui-settings-models/src/client/FallbackChainsSection.tsx`: effort support is checked against the destination model's declared efforts without injecting the current value; the editor target stores the chain id, its index is derived from the live list, and it closes when that chain is gone.
- Five focused tests added or updated: unavailable destination, manual selection during retry backoff, effort clearing on model change, editor retargeting after a list shift, and editor closure after chain deletion.

## Evidence

- 306 fallback-related unit tests passed across 10 files (agent-loop, llm, llm-retry, agent, session/settings controllers, client settings and picker).
- Keyless session snapshot replay: 3 tests passed. SDK expected-output test: 1 passed.
- `pnpm run typecheck`: 5/5 gates passed. Oxlint on the five changed files: 0 warnings, 0 errors.
- **Not applicable:** no UI visual comparison. No CSS, JSX structure, copy, locale strings, or static rendered output changed; the client edits are event-handler and editor-identity logic, verified by the component tests. Before/After visual captures were not produced because the running GUI serves prebuilt artifacts from a separate checkout.

## Merge Danger

**Door:** two-way — ticket branch `agent/audit-fallback-chain-9ad9e79dd2aa`, commit `9f54308c49`; not pushed, not merged. Reverting restores the four defects.

**Blast Radius:** `@deepseek-ai/dsh-agent-loop` step retry/fallback commit path and `@deepseek-ai/dsh-client-ui-settings-models` Models fallback-chain editor. No wire, settings-schema, session-format, or public API change; retry-policy and compaction listeners are untouched.
