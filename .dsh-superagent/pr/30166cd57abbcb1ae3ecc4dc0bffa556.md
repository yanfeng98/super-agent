# Show a Feishu `设计：` request in the Web conversation

## Summary

A `设计：` request admitted from Feishu opened its design Ticket without ever appearing as a readable row in the Web
conversation. The host delivered only a background notice carrying the model-facing receipt (`design_ticket` JSON), and
a notice is injected **without waking the Session**: the person saw nothing until an unrelated message happened to start
a turn, and even then an opaque injected-context row instead of their own words. That is the reported symptom — messages
sent in Feishu not showing in the Web GUI.

A design Ticket opened for a request from a Source other than the panel now relays that request into the conversation as
an ordinary source-labelled message. The Ticket receipt stays the model-facing body of that relay, so the orchestrator
still knows not to record or implement the request twice. The panel's own design conversation keeps its notice, because
the person already wrote the request in it.

### Smallest view

`src/app/notices.ts` splits the receipt into `designReceipt` (shared model-facing body) and `designOrigin` (does another
Source own this request?), gains `designRelay` (the person's message as a relay with `origin` and `summary`), and stops
emitting the notice for a request from another Source. `src/app/runtime.ts` relays `designRelay` on `ticket.created`
under the existing `!this.quiet` gate.

## Evidence

Same scenario, same viewport (760×300 at device scale 2, light theme), same Chat components. Only the durable source
differs. Both captures are production-component renders driven by the exact source payloads the two hosts produce, not
mockups; the harness is committed with them.

- **Before:** `evidence/feishu-design-request/before.png` — baseline revision `34b12fe37b`. The row reads
  `上下文注入 / dsh-superagent / Design Ticket f102… opened`; the person's request text is absent.
- **After:** `evidence/feishu-design-request/after.png` — this branch. The person's message
  `设计：https://github.com/img2threejs/img2threejs 将这个项目合并进这个项目…` in a bubble with a `飞书` source label
  and its time.

| | Baseline (`34b12fe37b`) | Changed |
| --- | --- | --- |
| Source | `{"kind":"dsh-superagent","form":"notice",…}` | `{"kind":"dsh-superagent","form":"relay","origin":"feishu","summary":"设计：…"}` |
| Row | Request text absent | The person's message with a `飞书` label and its time |

Method in `evidence/feishu-design-request/evidence.md`; the generator is
`packages/client/ui-chat/tests/capture-feishu-design-request.spec.tsx`.

Tests actually run:

- `apps/web/native/dsh-superagent` full suite: 85 files, 1564 tests passed.
- The new case in `tests/design-intake.spec.ts` fails on the baseline and passes with the fix.
- `tsc --noEmit` on the plugin's `tsconfig.json`.

## Merge Danger

- **Door:** one-way. Only the host's design-receipt delivery changes (`src/app/notices.ts`, `src/app/runtime.ts`) plus
  its spec; no schema, wire, or persisted-format change, no new dependency, and no public API change.
- **Blast Radius:** a design Ticket whose request came from a non-local Source now produces a `relay` instead of a
  `notice`. Its model-facing content is the same receipt plus the request, so the orchestrator's instructions are
  unchanged; the panel's own design flow is untouched. `eventNotice` keeps its signature and its other caller.
