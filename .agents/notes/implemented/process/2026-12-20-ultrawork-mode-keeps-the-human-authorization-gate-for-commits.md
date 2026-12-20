# Agent Note: Ultrawork mode keeps the human authorization gate for commits

Status: implemented

English | [中文](2026-12-20-ultrawork-mode-keeps-the-human-authorization-gate-for-commits.zh.md)

## Problem

The confirmed behavior set for ultrawork mode includes committing each verified increment. The inspiration, oh-my-openagent, treats typing the keyword as that authorization and commits on its own. DSH's authorization policy requires a person's agreement before a commit. Auto-committing would grant the mode new authority, contradicting the confirmed decision that the mode grants none, and would bypass the repository's human authorization gate. The spec must say what committing an increment means under that constraint.

## Decision

While ultrawork mode is active, the agent prepares each verified increment as a commit proposal carrying the real-surface evidence that proved it, and asks the person to approve it through the existing authorization gate. The mode never performs a commit itself and changes no sandbox, approval, tool, or workspace-scope configuration. Its completion action turns the mode off; it does not authorize any pending commit. The ultrawork directive states this limit explicitly.

## Alternatives considered

Auto-commit each verified increment on mode entry, as oh-my-openagent does: rejected because it grants the mode commit authority and bypasses the human gate. Drop the increment-commit behavior entirely: rejected because it removes a confirmed behavior and the evidence-backed review it enables. Ask for blanket approval once at mode entry: rejected because it is equivalent to auto-commit for the rest of the session and still bypasses per-commit authorization.

## Consequences

A person must approve each increment, so ultrawork cannot run unattended through commits; this is the intended trade-off. Each proposal carries its evidence, so approval reviews proven behavior instead of a blind confirmation. The directive and its tests must show that no commit occurs without approval, and that disabling the mode leaves pending proposals unaffected. The choice keeps ultrawork consistent with the other log-only modes, which grant no authority.
