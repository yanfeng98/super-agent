---
name: game-studio-prototype
description: "Implement a playable game prototype from an approved game brief and collect browser or engine evidence."
user-invocable: true
---

Read the approved brief and current game files. If approval is missing, load `game-studio-start` and stop before implementation. Use an isolated prototype directory when creating a new throwaway build. Preserve an existing game's entry point and assets.

Build the smallest version that exercises the entire gameplay loop. Keep tunable values easy to edit. Where randomness affects gameplay, accept a reproducible seed. Use original or authorized assets.

Run `game-studio-verify` on the actual build and report each brief item as verified, missing, broken, or unverified. Provide launch steps and state what requires a human playtest.

For a dependency-free browser prototype, copy [the one-shot starter](examples/one-shot-lean/README.md) into the selected workspace. Its seeded replay, capture scene and tuning patch contract can serve as acceptance inputs in a Superagent Ticket.

When asked for a playtest build, use the starter’s committed export and record its source Git revision and build manifest in the Ticket. Open the exported build in the target browser before sharing it.

For the packaged starter, use `verify-playtest.mjs --head` as a Superagent check when the agreed acceptance covers the browser loop. Attach the replay and screenshots when review needs them.
