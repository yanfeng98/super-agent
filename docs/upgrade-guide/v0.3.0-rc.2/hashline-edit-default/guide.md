---
kind: upgrade-guide
description: "dsh-tool-fs enables hash-anchored editing by default, changing read output and adding hashline_edit."
---

# Hash-anchored editing is enabled by default

English | [中文](guide.zh.md)

## Change

`@deepseek-ai/dsh-tool-fs` now defaults `hashlineEdit` to `true`. By default, `read` renders complete lines as `LINE#HASH|content` and registers the `hashline_edit` tool. Previously `hashlineEdit` defaulted to `false`, so `read` returned plain line numbers and `hashline_edit` was unavailable.

Deployments that disable `read` must now also set `hashlineEdit: false` on the `@deepseek-ai/dsh-tool-fs` row; leaving `hashlineEdit` unset with `read: false` fails at load with `tool-fs: hashlineEdit requires read to be enabled`. Deployments that expect plain read output, only the previous tool schemas, or a read-only filesystem tool set should set `hashlineEdit: false`.

## Migration

1. To keep the previous behavior, set `hashlineEdit: false` on the `@deepseek-ai/dsh-tool-fs` row in your profile's `cordis.patch.yml`:

   ```yaml
   - id: tool-fs
     config:
       hashlineEdit: false
   ```

   If your row sets `read: false`, add `hashlineEdit: false` even if you want the new default elsewhere.
2. If you keep the new default, no change is needed.
3. Start the profile and confirm the result: with the default, `read` output includes `LINE#HASH|` anchors and `hashline_edit` is available; with `hashlineEdit: false`, read output uses plain line numbers and `hashline_edit` is absent.
