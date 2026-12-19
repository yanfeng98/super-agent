# Agent Note: Fallback chains are selectable model choices that reset each turn

Status: implemented

English | [中文](2026-12-19-fallback-chains-are-selectable-model-choices-that-reset-each-turn.zh.md)

## Problem

Users can retry a failing model in place or switch models by hand, but in-place retries cannot move to another provider and manual switches interrupt the failed step and depend on the person noticing the outage. A global fallback list would silently apply to models the user meant to run alone, and a per-model next-model mapping leaves the meaning of selecting a middle model ambiguous. Fallback needs an explicit choice with a predictable reset.

## Decision

Let a person configure named, ordered fallback chains and select one as a session's model choice or as the default model. A chain resolves its first entry at every new turn; within one turn it stays on an entry after switching and advances in order only on availability failures. Selecting an ordinary model ends the chain choice. The saved chain identity is durable while the active entry is turn-scoped; a missing or deleted chain keeps the saved choice and fails visibly. Chain edits apply at the next new turn.

## Alternatives considered

A global fallback list applied after any model; a per-model next-model mapping; hidden routing inside a synthetic provider; automatic fallback only at turn boundaries.

## Consequences

Every model choice surface, including the session picker, default model, and supported subagent selectors, must understand both ordinary models and chains. Session history must record the chain choice and fallback switches. Fallback is explicit and fresh each turn, but a recovered primary is not used again until the next turn, and removing a chain makes a session using it fail until the person selects another model.
