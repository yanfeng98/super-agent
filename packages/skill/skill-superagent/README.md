---
description: "The bundled eng-to-superagent skill: the handoff manifest it produces, where it is mounted, and its user-only invocation."
kind: "package-reference"
---

# @deepseek-ai/dsh-skill-superagent

English | [中文](README.zh.md)

## Summary

This provider ships one bundled skill, `eng-to-superagent`, which turns a confirmed engineering spec and its tickets into the handoff manifest Superagent imports as tickets. The body fixes the manifest fields: feature slug, spec path, an optional source (`spec` for a feature, `retro` for a retrospective's environment entries), and one entry per ticket with a key, title, worktree name, blocking edges and acceptance criteria. The base bundle mounts the provider, so every base-backed profile (`web`, `headless`, `acp`, `sdk`) ships it. It is user-only, appearing in the composer's `/` menu marked user-only and never in a model skill catalog.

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

The base bundle inserts this provider, so no configuration is required. It registers into the global skill layer under the provider name `dsh-superagent` at the bundled skill rank (600) and declares `shipped`, so its skills group with the rest of the harness.

### What the catalog contains

| Reachable by | Skills |
|---|---|
| User only | `eng-to-superagent` |

`/eng-to-superagent` loads the body on demand. The body tells the agent to gather the confirmed spec and tickets, restate them without adding or dropping work, assign each ticket a manifest key and worktree name, and write `docs/specs/<feature>/superagent.yml` with the fixed YAML fields, beside the spec it restates. It produces the manifest only: it does not implement a ticket, create a worktree, or import the manifest.

A same-name skill from a nearer layer wins: a project `.dsh/skills`, project `.agents/skills`, configured custom directory, or user skill directory supplies the catalog entry and body instead of this provider. A project copy can therefore replace the handoff instructions without disabling this row; within one layer the bundled rank sorts last.

### Configuration

| Field | Default | Meaning |
|---|---|---|
| `assetRoot` | packaged `assets/` | Absolute directory holding the `eng-to-superagent` skill directory. Set it to serve a relocated copy, as tests do. |

```yaml
- id: skill-superagent
  name: '@deepseek-ai/dsh-skill-superagent'
  config:
    assetRoot: /opt/skills/superagent
```

A relative `assetRoot` fails at load. To remove the skill from a profile, replace the base row with `disabled: true`.

### Observable success and failures

The skill appears once in the user catalog with its description and the user-only marker applied by the composer, loads its packaged body, and resolves its resource directory against the packaged assets. It is absent from every model catalog. A missing or invalid `SKILL.md` is omitted from a complete catalog and reported once through `ctx.logger.warn`. Any other read error leaves discovery incomplete, so the registry retries it, and a load rejects rather than serving a partial body. Disposing the plugin removes the candidate.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The provider holds the skill directory name, reads `assets/<name>/SKILL.md` during discovery and again on each load, and validates the frontmatter contract before publishing a candidate. The directory name is the identity: a declared `name` that disagrees is invalid metadata. `description` is required and non-empty. `disable-model-invocation` and `user-invocable` are optional booleans and project into the registry's invocation policy; the packaged file declares both so the skill stays user-only.

The provider attaches through a deferred `skills` injection, so a profile that removes the skill registry leaves the row idle instead of reporting a pending dependency.

Failures separate two cases. `ENOENT` and `ENOTDIR` persist until the file appears, so the skill is omitted from a complete catalog and a load returns `undefined` after invalidating the catalog. YAML, field, or naming errors are also persistent. Every other read error leaves the observation incomplete and propagates from a load.

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry, frontmatter contract, provider registration, failure reporting |
| [`assets/eng-to-superagent/SKILL.md`](assets/eng-to-superagent/SKILL.md) | The handoff process, the manifest format and its field rules |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Skill subsystem reference](../../../docs/subsystems/skills.md) — the registry, provider contract, and catalog rendering this provider plugs into.
- [skill](../skill/README.md) — the registry and invocation policy types.
- [tool-skill](../tool-skill/README.md) — the catalog and loader the model uses.
- [skill-engineering](../skill-engineering/README.md) — the vendored engineering workflow skills that produce the spec and tickets this handoff consumes.
- [Superagent](../../../apps/web/native/dsh-superagent/README.md) — the ticket executor the manifest is handed to.

-----

<a id="model-experience"></a>
## Model Experience

Indirectly, through `dsh-tool-skill`, which renders the catalog entry and the loaded skill body.

#### KV Cache effect

The skill is user-only, so it adds nothing to the model session catalog or the request prefix; its body enters the conversation only when a user invokes `/eng-to-superagent`.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define what the bundled provider does not do. They are current package constraints, not a task backlog.

- **The skill text only** — this package ships the manifest format and instructions. Reading the manifest and creating Superagent tickets belong to the Superagent import, not to this provider.
- **One fixed location** — the body writes the manifest to `docs/specs/<feature>/superagent.yml`, beside the spec, because both are versioned artifacts. A project whose specs or tickets live elsewhere still writes the handoff there unless a later change makes the path configurable.
- **English only** — the skill text is English and the plugin metadata is localized; a localized skill body needs a local override.
- **No per-skill configuration** — the provider exposes one asset root and always publishes the packaged skill.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

The skill is product-owned text, not a vendored upstream copy, so it has no `upstream` label and the `/` menu groups it under the harness's built-in section. Keep it separate from `skill-engineering`: that package's assets are synchronized from `mattpocock/skills`, and adding a product-owned file there would conflict with the next upstream sync.

When the manifest format changes, update the skill body, this README, and the Superagent parser in the same change; the body is the format contract the parser reads.

</details>
