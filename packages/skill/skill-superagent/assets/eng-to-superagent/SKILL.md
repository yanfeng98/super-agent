---
name: eng-to-superagent
description: Turn a confirmed engineering spec and its tickets, or a retrospective's environment conclusions, into the Superagent handoff manifest.
disable-model-invocation: true
user-invocable: true
---

# To Superagent

Turn the confirmed engineering spec and its tickets, or a retrospective's confirmed environment conclusions, into one handoff manifest for Superagent. The manifest is the only artifact this skill produces: it restates the confirmed work in fixed fields and creates no Superagent tickets itself.

## Process

1. Gather the confirmed spec and its tickets, or the retrospective report and its confirmed environment conclusions. Work from the conversation, or read the spec path, issue URL, ticket files, or report the user names. If the spec or a ticket is missing, ask for it; do not rebuild the work from memory.
2. Keep the work as confirmed. Use each ticket's title, acceptance criteria, and blocking edges as written. Do not add, drop, merge, split, or prioritize tickets. A source with no blocking edges gives every ticket an empty `depends_on`.
3. When the confirmed source is a retrospective, add `source: retro` at the root and take each entry from its confirmed environment conclusions: a change to `AGENTS.md`, an automated check, a coding standard, or a navigation pointer. A retrospective hands off environment work only; product changes keep the feature handoff.
4. Give each ticket a `key` and a `worktree_name` under the rules below, then check that both are unique in the manifest.
5. Write the manifest, blockers first, to `docs/specs/<feature>/superagent.yml`, creating the directory when needed. Keep it beside the spec: both are versioned artifacts. Use the YAML keys below exactly.
6. Report the manifest path and its ticket keys. Do not start a ticket, create a worktree, or import the manifest.

## Manifest format

```yaml
feature: checkout-redesign
spec: docs/specs/checkout-redesign/spec.md
tickets:
  - key: schema
    title: Add the checkout schema
    worktree_name: checkout-schema
    depends_on: []
    acceptance:
      - The migration applies to an existing database.
      - Saving and reloading an order preserves every field.
  - key: api
    title: Expose checkout through the API
    worktree_name: checkout-api
    depends_on: [schema]
    acceptance:
      - A client can create and fetch an order.
```

- `feature` — the feature's kebab-case slug; it names the `docs/specs/<feature>/` directory and keeps one manifest per feature.
- `spec` — the repository-relative path of the confirmed spec, or its URL when the tracker published it.
- `source` — optional. `spec` (the default) restates a feature spec's issue entries; `retro` restates a retrospective's environment entries, and marks every entry of the manifest. A retrospective manifest sets `source: retro` beside `feature` and `spec`.
- `tickets` — every ticket, blockers first. Each entry has exactly these fields:
  - `key` — lowercase kebab-case identifier, unique within the manifest; `depends_on` refers to it.
  - `title` — the ticket's title from the tracker or spec, unchanged.
  - `worktree_name` — 1–4 lowercase English words in kebab-case, at most 32 characters, unique within the manifest and named after the work (for example `checkout-schema`). Translate a non-English title instead of using pinyin or a generic name.
  - `depends_on` — the keys of the tickets that must finish first; `[]` when the ticket can start immediately. Never reference the ticket itself, and keep the edges acyclic.
  - `acceptance` — the ticket's acceptance criteria, one verifiable statement per item, in the ticket's order.

## Boundaries

- Do not implement, review, or estimate the tickets; this skill produces only the manifest.
- Do not add priority, assignee, estimate, status, or free-form notes. The handoff carries exactly the fields above.
- Do not write the manifest under `.scratch`; that directory holds temporary drafts, while the spec and its handoff are versioned artifacts under `docs/specs/`.
- Do not edit the spec or the tickets to fit the manifest. If they disagree, stop and ask the user which source wins.
- Do not file product work from a retrospective. Its entries change the agent environment, and a product change goes through the feature handoff.
