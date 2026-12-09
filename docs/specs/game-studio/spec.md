# Game Studio in DSH

English | [中文](spec.zh.md)

## Product behavior

Ship Game Studio with Superagent as an optional profile bundle. Existing profiles leave it disabled. All game-studio workflows run in DSH. Explicitly selected game workspaces own configuration, sources, design records, approvals and evidence. Enabling the bundle neither initializes a game nor modifies existing project files.

Retain a pinned upstream copy of Claude Code Game Studios with its source attribution and MIT license. Treat source definitions as migration inputs. Use DSH skills, presets, delegates, commands and tool or lifecycle events to implement the corresponding workflows. Confirm the brief and implementation scope through DSH before execution. The approved work may proceed through build and tests before review. Worktree, commit and merge operations follow the workspace's Superagent policy.

Approved game stories can use the Superagent feature handoff in their game repository. Each Ticket names the relevant DSH workflow and records reproducible evidence for game-facing acceptance. Import authorization, worktree creation, dependency gates, review and merge remain owned by Superagent.

## Acceptance

- Maintain an inventory of upstream workflows and aliases, roles, hooks, rules, templates, engine starters and test material. For each, record its DSH mapping and coverage or its remaining gap. Exercise behavior at its DSH entry point, including an oversized design-document read that returns section navigation.
- Verify that an enabled profile exposes the workflows and that disabling it removes its registrations. Verify that two game workspaces keep configuration and evidence separate, and that a declined or pending approval leaves implementation unstarted.
- Run the first end-to-end check in Three.js with a reproducible character GLB and an attack clip. Reuse the existing character pipeline where applicable. Verify loading and animation playback, anticipation and recovery, hit timing, and a repeatable browser input sequence. Keep a playable URL, screenshots and a report of what still needs human playtesting.
- Include Godot, Unity and Unreal in the compatibility inventory. Record engine version, tooling and observed results for each real-engine smoke. Identify unverified runs explicitly when the engine is unavailable.
