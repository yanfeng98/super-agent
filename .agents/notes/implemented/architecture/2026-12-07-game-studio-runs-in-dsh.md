# Agent Note: Game Studio runs in DSH

Status: implemented

English | [中文](2026-12-07-game-studio-runs-in-dsh.zh.md)

## Problem

Claude Code Game Studios provides game-design, prototype, implementation, and playtest workflows for a game repository. Running them unchanged would keep project settings, approvals, and tool permissions outside DSH, so a game's configuration and permission model would depend on which runtime started the work. DSH also needs the engine starters, design records, and verification commands those workflows use to stay with the selected game workspace instead of a second tool's process.

## Decision

Run Game Studio through DSH and ship it as an opt-in profile bundle. Keep the pinned upstream source as a reference for ports and future updates. Use DSH workspace selection, approvals and Superagent execution for game work. The bundle registers the game workflows as bundled skills, adds the read-only artifact and recovery tools those workflows call, and exposes its Superagent checks through the package's `./checks` entry.

## Rationale

Keeping a second runtime would make project settings, approvals and tool permissions depend on where a workflow starts. A DSH port keeps those decisions with the selected workspace and its execution host. It requires explicit adaptation for upstream behavior that depends on Claude Code discovery, tools or lifecycle events. The inventory tracks that work and distinguishes adapted behavior from tests actually run on each engine.

## Verification

Follow the [Game Studio acceptance criteria](../../../../docs/specs/game-studio/spec.md). The package's game workflows and checks carry their own tests, and the migration coverage records which upstream behaviors have a DSH route and which engine runs remain unverified.

## Alternatives considered

**Run the upstream Claude Code plugin beside DSH.** It would preserve the upstream tool grants and discovery without a port, but each game's settings, approvals, and Superagent handoff would then live outside the workspace that owns the repository. The port keeps one approval model and one execution host, and pays for that with the per-workflow adaptation the migration coverage records.

## Consequences

The game workflows, tools, and checks follow DSH's permission model and ship off by default, so an enabled profile changes no existing game workspace until a person opens it. The port owns the adaptation of upstream hooks, path rules, and templates instead of inheriting them, and the inventory stays open for engine runs that a licensed editor or host toolchain has not yet verified. Upstream updates are deliberate: the pinned snapshot is the source of record until someone ports the change.
