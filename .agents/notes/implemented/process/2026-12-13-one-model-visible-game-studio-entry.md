# Agent Note: One model-visible Game Studio entry

Status: implemented

English | [中文](2026-12-13-one-model-visible-game-studio-entry.zh.md)

## Problem

Game Studio registers thirty skills in one bundle. The model must choose among them, while a project advances through seven stages and each stage needs one procedure. The two axes disagree: the skills are grouped by discipline, verification and delegation are spread across several bodies, and the Web craft director and the studio entry both claim routing. The person asked for one fused entry and one flow.

## Decision

Keep all thirty skills registered so published commands keep working, but make only the studio entry model-invocable. The other twenty-nine become user-invocable, model-hidden aliases whose bodies are the entry's references. The entry owns stage detection, workflow selection and the one flow; a packaged routing record maps each of the 78 workflows to its owner, stage step and reference. Stage and gate facts stay with the artifact tool. The craft and implementation families are internal references, not entries.

## Alternatives considered

Seven stage entries plus a router: keeps skill-level loading but still asks the model to choose among eight, and the discipline ownership remains. Nineteen entries with sharper descriptions and a routing table: the smallest catalog change, but nineteen choices and the overlapping owners remain. One body carrying every procedure: one file, but the always-loaded body is large; reference reads keep the entry small. Delete the twenty-nine skills: the cleanest catalog, but it breaks published commands and the bodies people cite.

## Consequences

The model sees one entry and one flow; routing ambiguity collapses and the catalog budget is spent on one description. Hidden skills cannot be loaded by the model, so every cross-skill reference becomes a file read and a missing path is a visible failure. The published commands and their bodies stay; the stage model, checks and role presets are unchanged. The cost is one extra file read per selected workflow and a routing record that must be generated and validated. The prior decision that the ten craft entries keep their published names is preserved for people and reversed for model visibility; merging their content is still out of scope. The published alias commands are superseded by [Remove Game Studio's alias commands](../simplification/2026-12-14-remove-game-studio-alias-commands.md); the bodies remain packaged references.
