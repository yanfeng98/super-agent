---
kind: upgrade-guide
description: "Normal retry policies now keep reconnecting connection-loss failures without an attempt limit and retry `STREAM_CLOSED` by default."
---

# Connection failures reconnect instead of ending the turn

English | [中文](guide.zh.md)

## Change

A provider `retryPolicy` in `mode: normal` used to apply one finite budget to every eligible failure. Omission used five retries with 500 ms to 10 s backoff, and `STREAM_CLOSED` was not retried at all, so a weak network could exhaust the budget in about 15 seconds and end the turn with a transport error.

Normal mode now owns two budgets. Transient provider failures keep the finite `maxRetries` budget. Connection-loss failures (`TRANSPORT` and `STREAM_CLOSED`) use a separate `connection` schedule that starts at 5 seconds, caps at 60 seconds, and keeps retrying until the request succeeds, the turn is cancelled, or the plugin is disposed. `STREAM_CLOSED` joins the default `retryableCodes`.

Affected: any profile whose provider `retryPolicy` sets `mode: normal` and relies on `maxRetries` to bound network retries, and any automation that expected a `STREAM_CLOSED` failure to end a turn.

## Migration

1. To keep the former finite behavior for connection-loss failures, set the connection budget in each provider's `retryPolicy`:

   ```yaml
   retryPolicy:
     mode: normal
     connection:
       unbounded: false
       maxRetries: 5
   ```

2. To stop retrying a prematurely closed stream, remove `STREAM_CLOSED` from that policy's `retryableCodes`.
3. Confirm with a request against an unreachable endpoint: the turn stays in **Waiting to retry model request** when `unbounded` remains `true`, and ends after `maxRetries` reconnections when it is `false`.
