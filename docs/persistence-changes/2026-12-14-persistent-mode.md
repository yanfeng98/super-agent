---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-14-persistent-mode

English | [中文](2026-12-14-persistent-mode.zh.md)

## Summary

Adds the log-only `persistent/mode` event and the `persistent` and `persistent-mode` message sources for persistent continuation mode, together with an unbounded connection-retry record and a title-request message variant.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-14-persistent-mode
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-11-25-latest-reminder-source"
    after: "56af5d096fb9188bdbf692ee74ea3f213c7f5e24a52f8054c09b417a5d5424f6"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-11-25-latest-reminder-source"
    after: "dfe772c7d36cb1491212354251dac00e223f71c8510bd0e466016ccc9f500b57"
    decision: same-version
  - root: "event:llm/retry"
    previous: "2026-09-14-image-offload"
    after: "8dcdad8d762425088c611d90ff44df706e58b107083b0394fc4cb3b25b524cba"
    decision: same-version
  - root: "event:persistent/mode"
    previous: null
    after: "ab4b74904ddb274b60426929eded0b8659171eb36e58a2bb3630e4a67f83f0e9"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-11-25-latest-reminder-source"
    after: "f915e42878427dbaef0c0980f89f65ca8122459d1adc36551e78380fb04c784b"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-11-25-latest-reminder-source"
    after: "b83bf765f0efd741a5c080bfbae5cceeb1981f6f0b1c7ee3bba1a6db5f8ced97"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

A log without `persistent/mode` means the mode is off, so existing logs keep their meaning; a build that predates the event refuses a log that carries it instead of interpreting its required on-read declaration partially. The `persistent` and `persistent-mode` sources are new discriminants on `user/message`, `developer/message` and inbox insertions: a pre-mode build refuses such a log, while existing sources keep their meaning. The `persistent` source alone carries a positive round, and the automatic continuation is attributed to it rather than to the person. `llm/retry` may omit `maxRetries` for an unbounded connection chain; the retry record is diagnostic and no conversation state derives from the cap, so an older reader that sees the older optional field keeps its behavior. `session/title-llm-request.messages[]` gained one message variant in a log-only pre-dispatch record that is never replayed as conversation state. Keeping the Session format version is safe because every new discriminant forces refusal and no existing discriminator changed meaning; no migration or downgrade support is added.

<a id="verification"></a>
## Verification

pnpm exec vitest run --maxWorkers=2 packages/persistent/persistent-mode packages/persistent/persistent-round-driver: 135 tests passed; DSH_SNAPSHOT=replay pnpm exec vitest run --config vitest.snapshot.config.ts snapshots/sdk/sdk.snapshot.ts -t persistent-continuation: 1 test passed, covering the policy, budget context, wait and completion actions and one continuation; pnpm run verify-persistence-changes after recording, and pnpm run doc-sync for the full documentation gates.

<a id="dev-note"></a>
## Dev Note

None.
