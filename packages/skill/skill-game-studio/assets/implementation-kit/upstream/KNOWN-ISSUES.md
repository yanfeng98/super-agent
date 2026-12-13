# Known issues in the vendored kit

Status after the 2026-12-13 corrections: K1-K7 and C1-C4 are fixed in the shipped kit; C5 remains a
disclosed snapshot drift. Nothing here is silently passed: a topic with an open finding is not reported
as verified, and a checker that cannot run reports exit 2 or a skip instead of a pass.

| ID | Severity | Topic | Finding | Status |
|---|---|---|---|---|
| K1 | high | check_godot_project.py | A missing `preload()` target reported WARNING and exit 0 while the engine blocks the build | fixed: the checker reports an error; `load()` stays a warning |
| K2 | high | disciplines/save-systems | `DirAccess.rename_absolute` return value discarded before the main save is overwritten | fixed: the backup rename is checked and aborts on failure |
| K3 | high | disciplines/game-feel | `ignore_rotation = false` never assigned, so the camera roll is a no-op | fixed: `_ready()` sets it |
| K4 | high | disciplines/create-game-assets | Manifest lacked state/variant/collision/palette/generation fields; brief path missing; `source.kind` could not answer Steam's split | fixed: schema 2, corrected brief path, `origin` plus `generation_timing` |
| K5 | high | create-game-assets asset_report.py | Fully transparent PNG passed size and alpha checks | fixed: empty content bounds fail the report |
| K6 | high | engines/unity/unity-input-system | `simulate_key` example missed the required `key`; `--query` is not a documented command | fixed: positional key, `unity command runtime` for discovery, versions updated |
| K7 | high | workflows/steam-publish | Permission paragraph contradicted itself about the build account | fixed: the account that posts Coming Soon or releases needs Manage pricing and discounts |
| C1 | medium | engines/godot/godot-ui-control | New-project stretch default documented as the old behaviour | fixed: names the 4.7 default and older projects |
| C2 | medium | disciplines/audio-design | Attack time prose contradicted the code range | fixed: 20-2000 microseconds, 2 ms maximum |
| C3 | medium | genres/card-game | Deckbuilder map generation was not handed to `procedural-gen` | fixed: explicit handoff |
| C4 | medium | engines/unity/* | Input System, pipeline and one API claim were behind or wrong | fixed: 1.20.2, pipeline 1.1.0, `Physics2D.OverlapCollider` kept |
| C5 | medium | several Version notes | The snapshot predates Godot 4.8 (2026-12-10), Phaser 4.3.0 (2026-12-10) and newer PixiJS releases | open: the project's own pin wins; re-check release notes when the project updates |

The snapshot's version baseline: Godot 4.7.2, Unity 6.3 LTS, Unreal 5.8, Ebitengine 2.10.6, Phaser 4.2.1,
PixiJS 8.23, three.js r187, Bevy 0.20, pygame-ce 2.5.8, LOVE 11.5, Defold 1.14.1, Luau 0.748.
