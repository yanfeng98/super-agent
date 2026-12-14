# Agent Note: Persistent continuation mode is a session mode with a dedicated continuation driver

Status: implemented

English | [中文](2026-12-14-persistent-continuation-mode-is-a-session-mode-with-a-dedicated-continuation-dri.zh.md)

## Problem

Codex's persistent mode had to be brought to DeepSeek Harness. There were several plausible homes: a model reasoning effort (Codex carries the mode in its effort selector), a hidden goal, a scheduled task, prompt text only, or a new session mode with its own continuation driver. The choice fixes the public command, session event, tools and user-visible behavior; changing it later would break recorded sessions and user expectations. The repository also already calls the PTC runtime's cross-call execution environment "persistent mode", so the new behavior needed an explicit name relationship rather than an accidental collision.

## Decision

Implement persistent continuation mode as a durable, opt-in session mode: a log-only mode event, a projection and composer control, an explicit `/persistent` command, a deployment-owned policy section plus a run-budget context, a process-local persistent run with a twelve-hour default budget and a sixty-four-continuation cap, a bounded wait tool and an explicit completion tool, and a dedicated idle continuation driver. An active goal's continuation runs first; plan mode pauses continuation; human input supersedes a pending or queued continuation. The mode grants no new permissions and ships only in Web and Desktop sessions. The design distinguishes it from the PTC runtime's persistent execution mode in naming and documentation.

## Alternatives considered

A model reasoning effort (Codex's trigger) would conflate provider capability with a product mode, and the shipped adapters advertise no persistent effort. A hidden goal would reuse objective and round semantics the requester rejected and would pollute goal state and its user controls. A scheduled task would require user authorization, appear in the Host task list and carry the wrong durability for a continuation that belongs to one request. Prompt text alone would not continue work, wait, or bound cost. An asynchronous messaging tool was rejected in favor of the existing streamed and final replies with policy-level duplicate avoidance.

## Consequences

The new required session event makes older builds refuse sessions that contain it; downgrade support is not promised. A run, its deadline and its timer are process-local, so resume, restart, fork and compaction keep the mode but never resume automatic work until the next human request. Cost is bounded by the budget and cap, but the policy is guidance, not enforcement, so an agent can still spend that budget on low-value follow-ups. Two continuation policies now need explicit precedence. The feature is unavailable outside Web and Desktop. Sharing the continuation-reservation fence keeps one implementation of the critical race logic and adds one internal module used by both drivers.
