# Agent Note: Fill six gaps pragmatically rather than pursue Team Mode feature parity

Status: implemented

English | [中文](2026-12-21-fill-six-gaps-pragmatically-rather-than-pursue-team-mode-feature-parity.zh.md)

## Problem

team-mode-capability-verification.zh.md found nine capability gaps between DSH's Agent Teams and oh-my-openagent Team Mode. Some are genuine DSH gaps; others are deliberate DSH differences — the Web read-only task panel replaces tmux visualization, session-log persistence replaces per-message atomic files and crash recovery, and single-process shared checkout replaces per-member worktrees. The request '团队模式补齐' did not state which gaps to close or whether the goal was feature parity, so the scope and the goal were confirmed with the requester before design.

## Decision

Close six gaps: named team definitions, lifecycle tools with a shutdown handshake, team-level configurable boundaries, lead broadcast, team diagnostics, and the prompt shutdown contract. Explicitly exclude tmux visualization, per-message mailbox semantics, and per-member worktree isolation; defer worktree to an undecided future direction. Do not add team_delete, and do not pursue feature parity with oh-my-openagent Team Mode. The goal is pragmatic gap-filling that preserves DSH's architecture — one tree identity, durable session log, live-Agent authority, and shared checkout.

## Alternatives considered

- **Pursue full feature parity with oh-my-openagent Team Mode.** Rejected: it would reintroduce tmux panes, per-message atomic files with crash recovery, and per-member worktrees, each of which replaces a deliberate DSH design choice and contradicts the confirmed goal of preserving DSH's architecture.
- **Close all nine gaps with no exclusions.** Rejected: the requester confirmed that tmux and mailbox semantics are intentional DSH differences and that worktree is deferred, so forcing them in would add unwanted surface.
- **Add only the tools, skip the definition and prompt layers.** Rejected: the requester confirmed that named definitions, boundaries, diagnostics, and the prompt contract are all in scope; a tools-only change would leave lifecycle and authority coordination underspecified.

## Consequences

The delivered surface closes the six confirmed gaps while keeping DSH's coordination primitives and durability model unchanged. Users migrating from oh-my-openagent Team Mode will not get tmux panes, per-message crash recovery, or worktree isolation; those remain documented differences rather than silent omissions. Future requests for the excluded gaps must reopen scope explicitly, and the verification document plus this decision record why each exclusion was intentional.
