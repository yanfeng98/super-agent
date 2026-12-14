# Agent Note: Remove Game Studio's alias commands

Status: implemented

English | [中文](2026-12-14-remove-game-studio-alias-commands.zh.md)

## Problem

The [one-entry fusion](../process/2026-12-13-one-model-visible-game-studio-entry.md) kept the twenty-nine non-entry Game Studio bodies user-invocable so their published `/game-studio-*` and `threejs-*` commands kept working. The owner wants only the new entry: the compatibility commands keep twenty-nine old names in every enabled profile's command menu and split a documented surface that the fusion collapsed into one.

## Decision

`game-studio` is the bundle's only invocable skill. The other twenty-nine bodies declare `user-invocable: false` beside their existing `disable-model-invocation: true`, so they remain registered as the entry's packaged references while the command catalog and the model catalog each list one skill. The entry, routing record, providers, vendored attribution and parity accounting are unchanged; a selected workflow is still read from its packaged `SKILL.md`.

## Alternatives considered

**Keep the compatibility commands.** The fusion chose this for people who knew the old names, but the owner's request is one entry, and the aliases are the surface that keeps twenty-nine names in the menu.

**Unregister the twenty-nine bodies.** The merged catalog would list one skill, but the providers would stop validating the packaged bodies and the vendored-family records (`dsh-game-studio-craft` and `dsh-game-studio-implementation`) would name providers that no longer publish anything. Reference-only registration keeps both.

**Inline every procedure into the entry.** One always-loaded body would carry all twenty-nine procedures instead of reading them on demand, which is the cost the fusion's reference reads avoid.

## Consequences

People lose the old commands: `/game-studio-combat` and its siblings are ordinary prose now, and composing a workflow means invoking `/game-studio`. The model still sees one skill. Every procedure keeps one packaged copy, a missing or invalid body is still reported at load, and the vendored attribution stays in the catalog data. The registry keeps twenty-nine non-invocable skills, which is the price of retaining the bodies under the providers that own their attribution and validation.
