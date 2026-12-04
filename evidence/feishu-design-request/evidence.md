# Feishu 设计： request delivery evidence

A `设计：` request the host admitted from Feishu opened its design Ticket without ever appearing as a readable row in the
Web conversation. The host sent only a background notice carrying the model-facing receipt, and a notice is injected
without waking the Session, so the person saw nothing until an unrelated message started a turn — and then an opaque
injected-context row instead of their own words.

Both captures render the production Chat components with the exact durable sources the two hosts produce. They are not
mockups: `before.png` is `ContextInjectionRow` fed the baseline `notice` source, and `after.png` is `MessageItem`'s
`UserMessageNodeView` fed the changed `relay` source, via
`packages/client/ui-chat/tests/capture-feishu-design-request.spec.tsx`.

- Baseline: the Ticket's branch point (`34b12fe37b`), where `eventNotice` returned the receipt as an injected notice.
- Changed: this Ticket's branch, where `designRelay` relays the person's message with `origin` and `summary`.

| | Source | Rendered |
| --- | --- | --- |
| Before | `{"kind":"dsh-superagent","form":"notice","summary":"Design Ticket f102… opened"}` | `上下文注入 / dsh-superagent / Design Ticket f102… opened` — the person's request text is absent |
| After | `{"kind":"dsh-superagent","form":"relay","origin":"feishu","summary":"设计：https://github.com/img2threejs/img2threejs …"}` | The person's own message with a `飞书` source label and its time |

The request text is the reported one; the Ticket id is the one the live run opened. No credentials or private Feishu
content beyond that person's own request appear.

## Reproduce

1. From the checkout, run the capture spec, which writes both HTML files:
   `node node_modules/vitest/vitest.mjs run packages/client/ui-chat/tests/capture-feishu-design-request.spec.tsx`
2. Render them: `node evidence/feishu-design-request/capture.mjs` (Playwright, 760×300 at device scale 2, light theme).
3. To see the baseline row again, feed the same receipt through `ContextInjectionRow` with the `notice` source shown in
   the table; to see the changed one, feed it through `UserMessageNodeView` with the `relay` source.

The behavior itself is covered by
`apps/web/native/dsh-superagent/tests/design-intake.spec.ts` (`shows a Feishu design request in the conversation as the
person's own message with its source label`), which fails without the fix.
