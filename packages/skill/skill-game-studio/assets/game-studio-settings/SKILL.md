---
name: game-studio-settings
description: "Inspect and change the current game's settings and verify its Studio workflows."
user-invocable: true
---

Call `game_studio_artifacts` with `view: settings` in the selected workspace to show effective values, their sources, and malformed or ignored settings. For an approved change, read the specific source file, preserve unrelated keys, and update `project.yaml` or `project.local.yaml`. Use the tool's local override list for personal changes. Keep phase changes in the project review workflow and route engine changes through game-studio-engine. Rerun the view and verify the effective value. DSH still owns model permissions and approvals.

For skill verification, inspect the skill metadata, allowed workspace paths, stated prerequisites and expected output. Use a disposable DSH workspace with a scripted input where practical. Check that the skill asks when approval is required, reports missing tools, and produces the promised artifact. Improve only a reproduced behavior, keep its test and record the results.
