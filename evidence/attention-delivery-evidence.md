# Local Ticket question delivery evidence

The Web chat before and after a local Ticket's question travels as readable relay text. Both captures are real
application screenshots of the same isolated DSH Web instance (1440×900 viewport, device scale 2, light theme, the
`superagent` workspace's orchestrator Session). Only the durable relay message differs: `before.png` is the source the
baseline host produced (`{"kind":"dsh-superagent","form":"relay"}`, model-facing JSON only), and `after.png` is the
source the changed host produces (`{"kind":"dsh-superagent","form":"relay","origin":"local","summary":"<the question>"}`).

- Baseline: the branch point of this Ticket's branch, before the change (`reportRelay` returned no display, so the Web
  chat rendered the relay as an opaque injected-context row with no readable text).
- Changed: this Ticket's branch (`reportRelay` returns the question as display provenance and the Executor report passes
  it to `Sessions.relay`; the chat renders it as a message carrying the Ticket's source).

The question is a synthetic multi-part design-interview question (the incident's Q1–Q3 shape, including its line
breaks); no live or private conversation is involved. `before.png` shows only `已注入上下文 / dsh-superagent`, with the
question absent; `after.png` shows the whole question, wrapped inside the message bubble, labelled `本地工单`.

## Reproduce

1. Build the Web client artifacts from the branch: `pnpm --filter @deepseek-ai/dsh-client-ui-chat run bundle` (and the
   usual `pnpm run build:artifacts` for a full build).
2. Start an isolated instance with its own home: `DSH_HOME=<temp home> node --import tsx/esm apps/cli/src/bin.ts web
   --port <port> --no-open`, then create one Session and send a message. The model request fails without a provider key;
   delivery needs no model.
3. Stop the instance and rewrite that Session's first `user/message` event (`seq` inside the first step) into the relay
   shape above, writing the Session log as one zstd header frame followed by one events frame.
4. Restart the instance with the same home, open the Session and capture the chat; repeat step 3 with the other source.

The JSONL backend commits the header line as exactly one zstd frame; a single frame holding the whole log is rejected as
corrupt. The temporary home and sessions were removed; only these captures remain.
