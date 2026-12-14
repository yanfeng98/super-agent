---
name: threejs-debug-profiler
description: "Debug and profile Three.js browser games: blank canvases, HDR bloom NaN blackouts, composer/depth feedback bugs, render and runtime errors, asset and audio loading, animation/retargeting bugs, resize, mobile input, plus performance profiling of draw calls, triangles, textures, memory, shader/VFX/post-processing cost, and bundle size. Use when diagnosing defects or optimizing frame times; not for greenfield feature authoring."
user-invocable: false
disable-model-invocation: true
---

# Three.js Debug Profiler

Find root causes and optimize measured bottlenecks without breaking playability.

## Game Studio route

This entry is Game Studio's Web craft route for triage and performance, not a second studio: Game Studio owns project scope, stage, design documents, review, QA verdicts and release, and this entry owns how that part of the Web build is made.

## Skill base directory

The catalog entry reports this skill's base directory. When the body is read as a file reference, its base directory is the directory containing this file. `references/` resolve under it; prepend the reported base directory to every relative path this file shows, so `<base>/references/...` names the packaged file. A sibling craft body sits beside this entry at `<base>/../<sibling-name>/SKILL.md`: read that file and the heading it names instead of loading the sibling as a skill, and do not call the `skill` tool for it. Run a packaged script by absolute path under the base directory that owns it; the packaged skill tree is read-only, so write project output into the current game workspace. A reference that does not resolve is a missing reference: report the path and stop the workflow, and do not substitute a guessed skill.

Follow the changed behavior's scope. Reuse the lead's existing reproduction and evidence; verify the affected path after a fix. A passing focused check only needs broader testing when shared behavior changed or an unresolved risk warrants it. Return measurements and defects to the lead for the consolidated verification pass.

## Reference

`references/debug-playbook.md` — ordered triage for blank canvas, asset and audio loading, loop/animation/physics, input and mobile, the profiling sequence, and the `__THREE_GAME_DIAGNOSTICS__` shape. Read it when debugging or profiling anything non-obvious.

## Debug

Reproduce first, with the same command and URL the user had, and read the console, page, and network errors. Find the module that owns the failure (renderer, loop, camera, scene, assets, audio, input, physics, UI, or base path), fix the root cause there, and retest the exact broken path. The playbook's triage order covers the common causes, such as more than one active loop, a canvas whose display size doesn't match its drawing buffer, and wrong delta units.

## Profile

Profile the production preview when user-facing performance matters. Baseline one fixed scenario, classify the bottleneck (CPU, GPU draw, fragment, vertex, memory, or network), change one thing, and re-measure the same scenario, confirming visuals and playability held. The playbook lists the metrics to baseline and the optimizations in order of payoff.

## Report

Lead with the root cause or the measured bottleneck. Then files changed, baseline and post metrics, commands, screenshots, the broken path retested, and residual risks.
