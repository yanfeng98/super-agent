---
kind: upgrade-guide
description: "`@deepseek-ai/dsh-skill-game-studio` now publishes only the `game-studio` skill to the model; the other twenty-nine bodies stay user-invocable commands."
---

# Game Studio publishes one model-visible skill

English | [中文](guide.zh.md)

## Change

An enabled Game Studio bundle used to register thirty model-invocable skills: nineteen studio workflows, ten Three.js craft skills and one implementation entry. The model chose among them from separate descriptions. Now exactly one is model-visible — the `game-studio` entry — and its description names the seven stages. The entry selects one workflow for the recorded stage and reads that workflow's packaged body as a file reference.

The other twenty-nine bodies remain registered and user-invocable. Their frontmatter sets `disable-model-invocation: true`, their published `/game-studio-*` and `threejs-*` commands load the same complete procedures as before, and their bodies, attribution and parity accounting are unchanged. Disabling the bundle still removes the entry, the aliases and their references together.

Affected: profiles that enable `@deepseek-ai/dsh-skill-game-studio`, and prompts, presets or automation that expect the model to discover one of the hidden skills by name.

## Migration

1. Replace instructions that expect the model to load a hidden skill on its own, such as `game-studio-combat`, with `/game-studio` or the published alias command. The entry routes to the same body; a direct command keeps injecting that body.
2. Change no `cordis.yml` key or configuration value. A profile that overrides a bundled body must keep `disable-model-invocation: true` in its frontmatter; removing the flag re-exposes the body to the model catalog.
3. Start a Session with the bundle enabled and confirm the available-skills list contains `game-studio` as the only Game Studio entry while `/game-studio-combat` still loads its procedure. Disable the bundle and confirm the entry, every alias and its references are gone.
