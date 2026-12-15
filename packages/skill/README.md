---
description: "The skill group map: reusable agent instructions discovered from providers and loaded through the session catalog and skill tool, for users and maintainers navigating the group."
kind: "package-group"
---

# skill/ — skill capability family

English | [中文](README.zh.md)

## Summary

The skill family lets agents and users discover and load reusable task instructions only when needed. Use `skill/` to merge provider catalogs under one name; choose `skill-filesystem` for project, custom, or user directories, `skill-office` for Word, PowerPoint, and Excel workflows. The built-in engineering skills in `skill-engineering` and the Superagent handoff skill in `skill-superagent` ship with the base bundle; `skill-rust-anything` and `skill-fast-anything` ship their named porting skills. Add `tool-skill` for a sorted session catalog, full loads through the `skill` tool, or direct `/name` invocation. All sources produce the same model-visible format; model access needs at least one.

## Table of Contents

- [Packages](#packages)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

-----

<a id="packages"></a>
## Packages

| Package | Role | ctx key |
|---|---|---|
| [`skill/`](skill/README.md) | Registry that merges skill catalogs from any provider and resolves the winning skill for a name | `ctx.skills` |
| [`skill-filesystem/`](skill-filesystem/README.md) | Discovers skills from project, custom, and user directories and watches them for changes | registers on `ctx.skills` |
| [`skill-engineering/`](skill-engineering/README.md) | Ships the built-in engineering workflow skills: grilling, specs, tickets, TDD, code review, and domain modeling | registers on `ctx.skills` |
| [`skill-superagent/`](skill-superagent/README.md) | Ships the built-in `eng-to-superagent` skill: turns a confirmed spec and its tickets into the Superagent handoff manifest | registers on `ctx.skills` |
| [`skill-office/`](skill-office/README.md) | Bundles Word, PowerPoint, and Excel workflows with structural file checks | registers on `ctx.skills` |
| [`skill-rust-anything/`](skill-rust-anything/README.md) | Ships the bundled `dsh-rust-anything` skill: the verified, unit-by-unit migration loop to Rust | registers on `ctx.skills` |
| [`skill-fast-anything/`](skill-fast-anything/README.md) | Ships the bundled `dsh-fast-anything` skill: the hot-path porting and verification loop to Rust | registers on `ctx.skills` |
| [`skill-craft-anything/`](skill-craft-anything/README.md) | Ships the bundled `dsh-craft-anything` skill: evidence-first investigation of shipped software | registers on `ctx.skills` |
| [`skill-rea/`](skill-rea/README.md) | Ships the bundled `dsh-rea` skill: the evidence-based reverse-engineering workflow over binaries, applications, and runtime behavior | registers on `ctx.skills` |
| [`skill-game-studio/`](skill-game-studio/README.md) | Opt-in game creation, specialist delegation and playtest workflows, plus one entry over a vendored implementation kit of 76 engine, discipline, genre and shipping topics | registers on `ctx.skills` |
| [`skill-threejs/`](skill-threejs/README.md) | Ships the bundled three.js capability: a router entry for scenes, procedural worlds and technique, one entry per scene in the packaged scene library, and the `dsh-img2threejs` reconstruction entry | registers on `ctx.skills` |
| [`tool-skill/`](tool-skill/README.md) | Publishes the session skill catalog and the model-facing `skill` loader tool | registers on `ctx.tools` |
| [`tool-workspace-dependencies/`](tool-workspace-dependencies/README.md) | Reports bundled Office interpreter paths and versions for Desktop and SDK carriers | registers on `ctx.tools` |

-----

<a id="related-documentation"></a>
## Related documentation

Start with the subsystem reference for the shared vocabulary, then read the Agent Notes for the design rationale.

- [Skill subsystem reference](../../docs/subsystems/skills.md) — the registry, provider contract, local discovery priority, and the catalog and tool.
- [Skill invocation policy reference](skill/README.md) — the model and user invocation controls.

-----

See [`skill-badge`](../experimental/skill-badge/README.md) for the experimental optional capability.

<a id="dev-note"></a>
## Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
