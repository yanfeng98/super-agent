# Coding standards

This file holds review rules for judgement calls that no deterministic check fully replaces. A mechanical rule — a banned API, an import shape, a file location — belongs in a gate; when a rule can be checked mechanically, add the check and link it here instead of extending this file.

Reviewers read this file during review, not implementation. Apply the rule to the change; the repository's gates still run.

## Human-authorization gates

A human-authorization gate is any host check whose purpose is to require a person's agreement before an action, such as using a same-name personal copy of a skill, merging a design's artifacts, importing a handoff manifest, or another irreversible step. The agent may ask for the agreement; it must not be able to produce it.

Review every new or changed gate of this kind against all four checks:

1. **No model-supplied permission.** The tool schema, arguments, prompt, and any state the model can write expose no boolean, enum, or free-form field that grants the action. The model may report the host's question, stop, and retry after the host records an answer; a retry with different arguments does not change a refusal.
2. **The requester's own answer, after the question.** The host records the question and when it asked. The allowing input is a human input received after that time from the actor that opened the request: the same Source and the same actor id. Another person, a bot, an earlier identical message, and a forwarded or quoted message do not count. A channel that cannot prove authorship must mark the relay; it must not present the relay as the person's own message.
3. **Exact match after source normalization.** The host removes only what the Source owns (its leading mention keys, longest key first, with or without separating whitespace), trims surrounding whitespace, and compares the result to the recorded phrase for equality. Substring search, `includes`, a sentence that merely contains the phrase, and loose regular expressions are rejected. A refusal, a quoted question, and a paraphrase are not answers. The legal delivery variants — a mention display name of any width, several leading mentions, no whitespace after a mention key, a full-width space, and a newline — must normalize to the same text and be accepted.
4. **Verifiable reports.** The record names the actor and the channel. A report, card, or panel entry says a person allowed the action only when the host recorded that person's input. When the channel cannot prove authorship — the local `orchestrator_answer` relay is the current case — the record marks the relay and the report states that the host cannot prove the person typed it. No report claims consent from a model argument or an unverified relay.

### Required failing cases

The gate's tests must cover the cases its inputs can receive. At minimum, they must reject:

- a refusal that contains the phrase (`不允许使用副本：eng-to-spec`);
- a quoted or discussed phrase (`回复「允许使用副本：eng-to-spec」`);
- the phrase in a longer sentence or with a trailing question;
- another actor's identical phrase;
- a model call that supplies a permission argument.

A report test must also reject a local relay presented as the person's own message. The tests must pass for the legal Source variants:

- a mention whose display name contains a space;
- several leading mentions;
- no whitespace between the mention key and the phrase;
- a full-width space or a newline after the mention;
- surrounding whitespace around the phrase.

### Current implementation

The design-skill copy gate follows this rule. Its tests are [design-skills.spec.ts](apps/web/native/dsh-superagent/tests/design-skills.spec.ts), [design-handoff.spec.ts](apps/web/native/dsh-superagent/tests/design-handoff.spec.ts), and [feishu-im.spec.ts](apps/web/native/dsh-superagent/tests/feishu-im.spec.ts). The decision and its five failure modes are in [the Agent Note](.agents/notes/implemented/process/2026-11-30-verifiable-human-answer-for-permission-gates.md).
