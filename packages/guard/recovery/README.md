---
description: "Failure-recovery guard that appends logged corrective context after malformed tool arguments, invalid edits, stale hash anchors, or rejected patches, for users and maintainers composing or debugging the plugin."
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-recovery

English | [中文](README.zh.md)

## Summary

Use `dsh-tool-recovery` to give the model one concise corrective message after a model-direct tool call fails because it sent malformed JSON arguments, violated a tool schema, used a stale edit or hash anchor, or submitted a rejected patch. The tool result stays unchanged; the advice rides an appended, logged context message so the model can fix the call instead of repeating it. The plugin has no configuration and is enabled in the `dsh` base bundle.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The `dsh` base bundle already mounts the guard. Mount it by name in a custom composition when model-direct tool failures should carry targeted recovery advice:

```yaml
- name: '@deepseek-ai/dsh-tool-recovery'
```

### When to choose it

Choose it when models occasionally send invalid JSON or schema-mismatched arguments, mismatch edit or hash-anchored edit text, or resubmit stale patches, and you want the next model step guided toward the remedy. Avoid it when failure feedback is already handled by another policy that replaces the result content; this guard only appends advice and delegates the result unchanged.

### What you get

After a failed model-direct call, the conversation gains one user-role notice attributed to `tool-recovery`:

- **Malformed JSON arguments:** tells the model arguments must be a single valid JSON object and to correct syntax or top-level type before retrying.
- **Invalid schema arguments:** tells the model to fix the fields named in the error and keep the declared types and required fields.
- **Edit and hash-anchored edit failures:** a mismatched `old_string` asks for a re-read and unique context; stale `LINE#HASH` anchors point to the updated anchors in the mismatch output or a re-read; identical content asks for differing replacement lines.
- **Rejected patches:** asks the model to re-read affected files and regenerate the patch instead of reusing the rejected text.

Nested program calls, calls without an Agent, successful results, and unrelated failures receive no added context.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains how the guard selects an advice message and delivers it; the observable behavior is covered in [Use this package](#use-this-package).

### Design philosophy

- **Advice only, never rewrite.** The listener delegates with `next()` and returns the downstream decision with one prepended `additionalContexts` entry. The `tool/result` event keeps the tool's own failure and structured code.
- **Error code first.** Recovery advice keys off `result.error.info.code` (`INVALID_ARGS`, `FS_EDIT_NOT_FOUND`, `FS_AMBIGUOUS_EDIT`, `HASHLINE_*`, `PATCH_SYNTAX`, `FS_PATCH_MISMATCH`) and the raw-string argument fallback for malformed JSON, so the guard does not guess from free-form prose.
- **Model-direct only.** Calls with `exec.parent` are program-internal and receive no extra context; calls without an Agent have no model to advise.
- **Logged and reconstructable.** The notice uses `additionalContexts` with source `{kind: 'tool-recovery', form: 'notice', summary}`, which the loop appends as a normal `user/message` after the step's tool results instead of adding a new session event.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: `name`/`inject`/`apply`, failure classification, advice text, post-execute listener |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the package-level contract is not enough:

- [Tools subsystem reference](../../../docs/subsystems/tools.md) — the `tools/post-execute` waterfall and `additionalContexts` delivery.
- [dsh-tools](../../core/tools/README.md) — argument repair and validation before execution.
- [dsh-tool-fs](../../fs/tool-fs/README.md) — the `edit`, `apply_patch`, and `hashline_edit` tools whose failures receive advice.
- [guard group map](../README.md) — the sibling guard packages.

-----

<a id="model-experience"></a>
## Model Experience

### Failure-recovery context message

#### What the model sees

After a qualifying failed model-direct tool call, the agent receives one nested notice below. No tool schema or successful-call text is added.

##### Example recovery notice

```markdown
The edit did not match the file's current content. Re-read the file, copy the exact text you want to replace (include enough surrounding context to make the match unique, or set replace_all), then retry instead of repeating the same old_string.
```

#### Token effect

Zero tokens for successful calls and ignored failures; each advice notice is bounded fixed text retained in that agent's history.

#### KV Cache effect

Append-only; newly visible content follows the reusable request prefix and does not invalidate existing KV-cache entries.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define the guard's scope. They are current constraints, not a task backlog.

- **Appends advice instead of retrying.** The guard never re-executes a call or modifies its arguments; the model must send a corrected call.
- **Error-code driven.** Custom tools that throw unstructured errors without an `INVALID_ARGS` or edit/patch code receive no tailored advice.
- **One message per failed call.** It does not track repeated failures beyond the existing repeat-tool reminder.
- **No program-internal advice.** Calls inside a PTC program are left to the program's own error handling.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
