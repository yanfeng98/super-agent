---
name: game-studio-polish
description: "Review game balance, performance, accessibility, and regressions with real playtest evidence."
user-invocable: true
---

Choose checks from the game's acceptance criteria and existing QA plan. Record the build, environment, test inputs, seeds and expected player-visible outcome. Establish a baseline before adjusting values. For performance, open the engine view of game_studio_artifacts for the committed framerate, frame time, draw-call and memory budgets. Sample a representative scene and record the platform, measurement method and observed values. If a budget is unset, record the observation and ask for a target before using it as a pass threshold. For balance, use repeatable runs with the same seeds and record the distribution, not only the average.

Load game-studio-verify for screen-visible changes. Prioritize regressions by player impact and reproducibility. Separate defects, tuning proposals, and unverified observations. Record what needs human playtesting before closing an approved story.
