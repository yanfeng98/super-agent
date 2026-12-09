# Your Path

Here's your path at rigor `[value]`. Every skill still runs at any rigor; rigor changes
what's required, not what's allowed.

**`minimal`: 4 steps to running code**
1. `game-studio-engine`: choose and configure the engine (web, unless you name another)
2. `game-studio-start`: write the one-page `design/game-brief.md`
3. `game-studio-story`: turn the brief's Features list into stories (no epics or sprint plan needed)
4. `game-studio-story`: the first line of game code

With no engine set, `game-studio-prototype` builds the brief as a playable browser game: list it
straight after `game-studio-start`, as the recommended next step, and `game-studio-engine` after it.

**`standard`** (studio mode)
- Concept: `game-studio-engine` → `game-studio-start` → `game-studio-prototype` → `game-studio-content` → `game-studio-review` →
  `game-studio-review`. With no engine set, `game-studio-engine` moves after `game-studio-prototype`: the playable
  first, the engine last
- Systems Design: `game-studio-design` (once per system) → `game-studio-review` → `game-studio-review`
- Architecture: `game-studio-review` → `game-studio-production` (once per decision) →
  `game-studio-production` → `game-studio-review` → `game-studio-content` (accessibility and
  interaction patterns) → `game-studio-polish` → `game-studio-review`
- Pre-Production: `game-studio-content` (HUD and key screens) → `game-studio-production` → `game-studio-story` →
  `game-studio-production` → `game-studio-review`
- Production: `game-studio-story`

Each `game-studio-review` moves the project one stage, and only when it passes.

**`full`** (studio mode): everything in `standard`, plus `game-studio-content` and `game-studio-polish`
in Pre-Production and `game-studio-review` after each GDD.

**Path D with existing work** (stage `Systems Design` or later, or code on disk) gets this instead.
Print only the steps that apply, and for the brief only the one source that applies. When Phase 3
named `game-studio-prototype` from their design documents, list it first, before the numbered steps; with an
engine other than `web`, add `game-studio-prototype --path html` after step 1 as the fast option. At
`minimal`:
1. `game-studio-production`: what stage the project is at and what is missing
2. `game-studio-engine`: whether the existing files are in the format the skills read
3. `game-studio-engine`: only when no engine is set; leave it out when `engine` names one
4. The brief, only if `concept` is absent: `game-studio-review design [code_root]` when the code
   root holds 10 or more source files (it writes the brief from the game), and then do not mention
   `game-studio-start` at all; `game-studio-start` only when it holds fewer

At `standard` and `full`, steps 1 to 3, then `game-studio-design retrofit [path]`,
`game-studio-production retrofit [path]`, `game-studio-production` and `game-studio-review`.

`minimal` is the documented floor, not a lesser mode. Its trade: no GDDs, so design
problems show up in code.
