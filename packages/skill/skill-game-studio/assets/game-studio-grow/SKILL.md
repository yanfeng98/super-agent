---
name: game-studio-grow
description: "Evolve an approved browser prototype into a maintainable Web game with repeatable playtests."
user-invocable: false
disable-model-invocation: true
---

Inspect the prototype and preserve an untouched reference or an approved version-control checkpoint. Record the current gameplay with a deterministic input sequence. Propose the smallest Web project structure that preserves the game, typically Vite and TypeScript with the tunable values in a separate data module.

## References

Another Game Studio skill named in this body is a packaged file, not a skill to load: read its `SKILL.md` and the heading this body names. Resolve a packaged reference path against this body's base directory: the catalog entry reports it when this body is loaded as a skill, and it is the directory containing this file when the body is read as a reference. Project paths under `design/`, `docs/` or `production/` resolve against the selected game workspace. Do not call the `skill` tool for another Game Studio skill. A reference that does not resolve is a missing reference: report the path and stop the workflow, and do not substitute a shorter flow or a guessed skill.

After scope approval, migrate one slice at a time. Keep input, simulation, rendering and game content separable. Compare the seeded run against the reference after each slice. Keep a tuning panel behind an explicit development option and exclude it from release builds. Read `../game-studio-story/SKILL.md` (`game-studio-story`) for further features and
`../game-studio-release/SKILL.md` (`game-studio-release`) for release readiness.

For the [one-shot starter](../game-studio-prototype/examples/one-shot-lean/README.md), open the loopback preview with `?tune` and attach the exported patch to the Ticket. Validate the patch against the Ticket baseline, apply it in the Ticket worktree, and rerun the agreed seeded input. Commit the baseline so Superagent can check the reviewed Git snapshot with `node tune-config.mjs --check --head`.

After approval, use the installed grow runner in the workspace root. Its paths are relative to the Ticket worktree.

```sh
node "/path/to/skill-game-studio/assets/game-studio-grow/grow-one-shot.mjs" guard --source prototypes/beacon-field --dest game
node "/path/to/skill-game-studio/assets/game-studio-grow/grow-one-shot.mjs" create --source prototypes/beacon-field --dest game
```

The runner copies the approved Beacon Field one-shot inputs into a fresh Vite and TypeScript directory. It records the source Git commit and path. Styling, tuning data, the brief, and the replay plan carry over. For a customized runtime, port the gameplay to `src/simulation.ts` under an approved implementation Ticket before using the replay check. The bundled migration recognizes the starter runtime exactly.

On the Executor, add the growth check for the relevant deployment or Ticket workflow. The check materializes the reviewed Git files in a temporary project and runs type checks, unit tests, and both Vite builds. Chromium compares complete active and passive traces against a fresh replay of the source commit and checks the release build loads with the ordinary controls.

```text
grow-replay: cd game && node "/path/to/skill-game-studio/assets/game-studio-grow/verify-growth.mjs" --playwright "/path/to/playwright/index.mjs"
```

Use `--offline` when the cache already contains the locked dependencies. After review, continue iteration in the Vite project and use the approved Ticket flow for new gameplay changes.

### Accept an intentional replay change

After the user approves the change in a playable build, commit the gameplay change in the Ticket. Then capture its replay before committing the acceptance record.

```sh
node "/path/to/skill-game-studio/assets/game-studio-grow/accept-replay.mjs" --commit FULL_SHA --note "The approved playtest accepted the new movement speed." --playwright "/path/to/playwright/index.mjs"
```

Run the command from the grown game directory. It builds the nominated commit and writes `one-shot-accepted.json` with its active and passive traces. Commit that record and route it through Superagent review. The merge check replays the nominated commit and verifies the recorded traces before using them as the new baseline. Later Tickets compare against those committed traces, including when Superagent used a squash merge.
