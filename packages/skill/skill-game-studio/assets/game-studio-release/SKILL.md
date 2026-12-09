---
name: game-studio-release
description: "Prepare a game release candidate and record launch readiness."
user-invocable: true
---

Open `game_studio_artifacts` with `view: gate` and `phase: release` to inventory release prerequisites, then check the unresolved items against the candidate build. Identify the release target and supported builds. Run the workspace's build and smoke steps, check asset attribution and expected runtime data, and collect the version, build commands and resulting artifacts. Use the worktree and review policy already selected for the project.

Use the templates view's `release-checklist-template` when preparing a release review.

Write a readiness report with verified results, unresolved blockers and human playtest status. Publishing, tag creation and store submission require separate explicit user authorization.
