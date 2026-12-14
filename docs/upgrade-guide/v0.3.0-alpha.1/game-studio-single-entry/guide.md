---
kind: upgrade-guide
description: "`@deepseek-ai/dsh-skill-game-studio` no longer publishes the twenty-nine `/game-studio-*` and `/threejs-*` commands; `/game-studio` is the only Game Studio command."
---

# Game Studio publishes one command

English | [中文](guide.zh.md)

## Change

An enabled Game Studio bundle used to register thirty skills: nineteen studio workflows, ten Three.js craft skills and one implementation entry. Only `game-studio` was model-visible, while the other twenty-nine stayed invocable by people through their `/game-studio-*` and `threejs-*` commands.

Now the bundle publishes exactly one command, `/game-studio`. The twenty-nine procedures remain packaged bodies that the entry reads as files when a workflow is selected; they are no longer skills a person can invoke or the model can load. Their text, attribution and parity accounting are unchanged.

Affected: profiles that enable `@deepseek-ai/dsh-skill-game-studio`, and people, prompts, presets or automation that name one of the removed commands.

## Migration

1. Replace a removed command such as `/game-studio-combat` or `/threejs-game-director` with `/game-studio` in prompts, presets, scripts and habits; the entry routes to the same procedure for the recorded stage.
2. Change no `cordis.yml` key or configuration value. A profile that mounts the bundle keeps mounting it; disabling it still removes the entry and every packaged body.
3. Start a Session with the bundle enabled and confirm the command catalog and the model catalog each list only `game-studio`. Confirm the text `/game-studio-combat` now stays ordinary prose.
