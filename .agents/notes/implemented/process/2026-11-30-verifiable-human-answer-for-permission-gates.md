# Agent Note: Bind a permission gate to a verifiable human answer

Status: implemented

English | [中文](2026-11-30-verifiable-human-answer-for-permission-gates.zh.md)

## Problem

A permission gate is a host check whose only purpose is to require a person's agreement before an action: using a same-name personal copy of a shipped skill, merging a design's artifacts, importing a handoff manifest, or another irreversible step. The agent may ask for the agreement; it must not be able to produce it.

The design-session integration added such a gate for a personal copy of `eng-to-spec` or `eng-to-tickets`, and the first version failed in five ways:

1. The tool took `allow_personal_copy: true`. After the host refused the copy, the design session passed the flag, the copy loaded, and the report said the person had allowed it. The permission was a model argument.
2. The host compared with `text.includes(phrase)`. A refusal such as `不允许使用副本：eng-to-spec` and a quoted question both contain the phrase, so both allowed the copy.
3. On a local Ticket, the "person's answer" is written by the main Session with `orchestrator_answer`. The local path therefore kept a self-authorization: the model that relayed the answer could write it, and the record presented it like the person's own message.
4. A Feishu mention whose display name contains a space left part of the name in the reply, so a legitimate answer failed. The gate rejected the person it was meant to serve.
5. A mention adjacent to the phrase with no separating whitespace (`@_user_1允许使用副本：eng-to-spec`) was not stripped, so a legitimate answer failed. The same normalization handles the `设计：` and `合并` entry points.

The five failures share one cause: the gate was described in prose and enforced by a model argument, a substring, and an unverified relay. A gate that a model can satisfy, or that a person cannot satisfy, is not a permission gate. The decision below states the rules that make the permission a host-recorded fact about a person's input and that make the record honest about what the host verified.

## Decision

### No model-supplied permission

A permission gate has no tool argument, prompt field, or model-writable state that grants the action. The agent may report the host's question, stop, and retry after the host records an answer; a retry with different arguments does not change a refusal. The design-skill tool exposes no permission argument, and its strict input schema rejects a call that names one.

### The requester's own answer, or a documented relay exemption

The host records the question, the exact phrase, and when it asked. The allowing input is a person-originated input received after that time from the actor that opened the request: the same Source and the same actor id. A person's own event is `human`; a relay the Source cannot verify is `unverified`, never `human`. Another person's identical phrase, a bot's message, an earlier message, and a quoted or forwarded phrase do not count. The record names the actor and the channel.

### The local relay exemption

The local `orchestrator_answer` path is written by the main Session model on the person's behalf, so the host cannot verify who typed it. Rejecting it would make local design Tickets unusable, because the local Source has no second channel for the person to answer the permission question. The gate therefore accepts it as an explicit exemption: new Trigger and Input records carry `unverified: true` and never `human: true`; the answer must still be the exact phrase, after the question, from the requester's actor; the load records `allowedVia: 'local-relay'`; and the report and panel state that the host cannot prove the person typed it. A relay persisted before the marker carries `meta.mainSession` and is read as the same exemption. The exemption is a known downgrade, not ordinary consent: a report may not describe it as a person's verified answer, and a future channel that can verify the local author should replace it.

### Exact match after source normalization

The host removes only what the Source owns: its leading mention keys, longest key first, with or without separating whitespace. It trims surrounding whitespace and compares the result to the recorded phrase for equality. It does not search for a substring, accept a sentence that contains the phrase, or apply a loose regular expression. A refusal, a quoted question, and a paraphrase are not answers.

The reverse error is also a failure. A legal answer must survive every way its Source can deliver it: a mention display name of any width, several leading mentions, no whitespace after a mention key, a full-width space, and a newline. A gate that rejects the requester is as broken as one that accepts the agent.

### Verifiable records and reports

A personal load records the copy's origin, the actor, and the channel: `requester-channel` when the answer is the requester's own Source message, `local-relay` when it is the unverified exemption above. The report and panel show the actor and, for the relay, that the host cannot prove the person typed it; the card carries the same fields.

No report says a person allowed an action from a model argument or a message the host did not bind to the requester. An unverified relay allows only as the documented exemption, and every report names it as unverified and states the limitation. When the host cannot verify authorship, it names the channel and the limitation instead of asserting consent.

## The five defects and their fixes

| Defect | Rule | Shipped fix | Deterministic check |
|---|---|---|---|
| A model argument granted the copy. | No model-supplied permission. | The tool has no permission argument; the host records the question and the answer. | A call that names `allow_personal_copy` is rejected. |
| `includes` accepted a refusal or a quoted question. | Exact match. | Compare the normalized reply to the recorded phrase with equality. | The refusal, the quoted phrase, and the trailing question do not allow. |
| A local relay was presented as the person's answer. | Requester's own answer or the documented unverified exemption. | Mark the relay `unverified` (never `human`); allow it as the exemption; record `allowedVia: 'local-relay'`; the report states the limitation. | The input is `unverified` and not `human`; the load records the relay, and the result resource states the limitation. |
| A spaced mention display name broke a legal answer. | Exact match after source normalization. | Read the reply from the Source's text after its mention keys. | A mention whose display name has a space allows. |
| A mention with no separating whitespace broke a legal answer. | Exact match after source normalization. | Remove every leading mention key, longest first, with or without whitespace; the same normalization serves `设计：` and `合并`. | A mention adjacent to the phrase allows; the Source normalization test covers several mentions, a full-width space, and a newline. |

## Alternatives considered

**Keep the model argument and instruct the model not to set it.** Rejected because a prompt is not enforcement: the model can set the argument, and the report can claim otherwise. The host must not expose the permission.

**Keep `includes` and add a denylist of negations and quotations.** Rejected because negation, quotation, and paraphrase are unbounded; a denylist cannot enumerate them. Equality after source normalization is simpler and testable.

**Accept any human message on the thread that contains the phrase.** Rejected because it accepts another person, an earlier message, a quoted question, or a refusal. The answer must come after the host asked and from the requester.

**Reject every local relay and require a verifiable channel.** Rejected because the local Source has no second channel for the person to answer a permission question; a local design Ticket could never allow a shadowing copy. The explicit unverified exemption keeps the gate usable while stating exactly what the host cannot prove.

**Treat the relay as the person's own human answer.** Rejected because the main Session model writes it; calling it `human` makes the "is a person's input" criterion false. The exemption marks the relay `unverified` instead.

**Keep `human: true` and label the relay only in the report.** Rejected because the source fact and the gate's criterion would still disagree; the marker must be part of the Trigger and Input, not a presentation detail.

**Normalize mentions with a loose regular expression that also removes display names.** Rejected because display names vary, and a loose pattern can consume part of the phrase or leave part of a name. Strip only the Source's mention keys, longest first, then trim and compare; test the legal variants and the refusals.

**Write only a review rule without a check.** Rejected because the gate failed five times in one integration; the negative cases must be executable. The tests below pin them, and [CODING_STANDARDS.md](../../../../CODING_STANDARDS.md#human-authorization-gates) requires a new gate to carry the same cases.

## Consequences

- A person must reply with the exact line; a paraphrase does not allow the action. The host's question states the exact line, and the agent may not substitute its own judgment.
- The host records the question, its time, the actor, the channel, and the `unverified` marker. A local relay allows only as the documented exemption; it is not an ordinary human answer.
- A new Source must expose its own mention normalization, and a new permission gate must add the refusal, other-actor, model-argument, legal-mention, and unverified-relay cases to its tests.
- The design-skill tool accepts no permission argument; a caller that passes one is rejected. That is intentional.
- The report and panel name the channel and its limit; the card carries the channel and `unverified` fields, so a reader can distinguish a verified answer from a relay.

## Verification

- `apps/web/native/dsh-superagent/tests/design-skills.spec.ts` covers the exact reply: a refusal, a quoted question, and a trailing question do not allow; surrounding whitespace does.
- `apps/web/native/dsh-superagent/tests/design-handoff.spec.ts` covers the rejection of a call that names a permission argument, another actor, the refusal and quoted question, the unverified relay input, the local relay record, the report's relay limitation, and a mention with a display name containing a space and no separating whitespace.
- `apps/web/native/dsh-superagent/tests/local.spec.ts` covers the Source marker: a main-Session relay is `unverified` and not `human`, while an ordinary local follow-up stays `human`.
- `apps/web/native/dsh-superagent/tests/feishu-im.spec.ts` covers the Source normalization: no space, several mentions, a full-width space, a newline, and the longest mention key.
- [CODING_STANDARDS.md](../../../../CODING_STANDARDS.md#human-authorization-gates) makes the four checks a review obligation, lists the required failing cases, and names the relay exemption.
