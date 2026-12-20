# Ultrawork mode

## Problem Statement

A person facing a complex task must restate the same working rules in every prompt: read the codebase before editing, plan the steps, delegate independent work, and prove the result on the real surface instead of trusting a green test suite. Ordinary single-turn runs stop at a plausible-looking partial result. oh-my-openagent offers this as `ultrawork`/`ulw`, a keyword that injects a thorough-execution directive, but DSH has no equivalent, so the user has to re-explain the contract each time. DSH already has the pieces: log-only per-agent modes (`/plan`, `/persistent`), in-process subagent delegation with categories, superagent Ticket and worktree handoff, and real-surface verification. What is missing is one opt-in mode that binds those pieces into a single working contract, without importing the keyword detector, model routing, auto-commit, or opaque mode names of the upstream project.

## Solution

Add an opt-in, per-agent, log-only work mode entered with `/ultrawork`. While active, each model request carries a bundled ultrawork directive that instructs the main agent to read the codebase before editing, keep detailed todos, delegate independent work through DSH's existing subagent and Ticket handoff, prove every step with real-surface or command evidence, prepare each verified increment as a commit proposal carrying that evidence for the person's approval, and keep working until the task is genuinely done. Deployment configuration may append policy text to the directive but cannot replace its bundled body. Entry, exit, and state are logged per agent and recover across resume, fork, and compaction. `/ultrawork off` and the `ultrawork_done` completion action both exit the mode. The mode grants no new authority: sandbox mode, approval policy, tool access, and workspace scope are unchanged, model routing is unchanged, and commits keep the existing human authorization gate. While plan mode is active, the ultrawork directive is not injected and persistent continuation follows plan mode's existing pause. There is no keyword detection and no light/heavy tiering.

## User Stories

1. As a person with a hard task, I want one command to enter a thorough work mode, so that I do not restate working rules in every prompt.
2. As a person, I want entry to be an explicit command rather than a word inside my prompt, so that discussing the mode never starts it by accident.
3. As a person, I want to turn the mode off at any time with the same command family, so that I remain in control.
4. As a person, I want the command to report status when I send it bare, so that I know whether the directive is in force.
5. As a person, I want the agent to declare completion through a dedicated action, so that done is an explicit checkable event rather than prose.
6. As a person, I want the agent to keep working until the task is truly done, so that a plausible partial result does not end the run.
7. As a person, I want the mode to make no permission changes, so that enabling it cannot widen what the agent can do.
8. As a person, I want commits to keep requiring my approval, so that the agent cannot commit on its own.
9. As a person, I want each commit proposal to carry the evidence that proved the increment, so that I approve real behavior rather than an intention.
10. As a person, I want the mode to survive resume, fork, and compaction, so that a long task does not lose its working contract.
11. As a person, I want a mode switch made during an open turn to settle at the next accepted step, so that it cannot be lost or applied mid-step.
12. As a person using plan mode, I want ultrawork to yield to plan mode, so that a read-only planning phase stays read-only.
13. As a person using persistent continuation, I want the existing plan-mode pause to keep holding, so that the two modes do not fight over the next step.
14. As a person, I want my model and reasoning effort unchanged, so that entering the mode does not silently reroute me.
15. As a Chinese-speaking person, I want the command and status described in Chinese, so that I can use the mode without English documentation.
16. As an agent, I want the directive present in my request while the mode is active, so that I know the working rules without a restated brief.
17. As an agent, I want the directive absent when the mode is off or plan mode owns the request, so that conflicting instructions never appear together.
18. As an agent, I want to read the codebase before editing, so that changes fit the existing design.
19. As an agent, I want to maintain detailed todos, so that multi-step work stays tracked.
20. As an agent, I want to delegate independent work through the existing subagent tool or Ticket handoff, so that parallel tracks finish sooner.
21. As an agent, I want delegation categories and presets to stay unchanged, so that child guidance still works as before.
22. As an agent, I want to verify each step on the real surface and capture evidence, so that a green suite alone does not count as done.
23. As an agent, I want to prepare a commit proposal with evidence per verified increment and ask for approval, so that no commit bypasses the gate.
24. As an agent, I want the completion action disclosed from first entry for the rest of the session, so that the tool catalog stays stable between steps.
25. As an agent, I want the completion action to fail clearly when the mode is inactive, so that a stray call cannot be mistaken for a successful exit.
26. As an operator, I want to append deployment policy to the bundled directive, so that site-specific rules apply without editing shipped text.
27. As an operator, I want an invalid or missing configuration value to fail at plugin load, so that a broken directive is never silently served.
28. As a maintainer, I want mode state in the existing session log and projection, so that replay and recovery work without a new persistence path.
29. As a maintainer, I want the directive text in one canonical place, so that the prompt, documentation, and tests cannot drift apart.
30. As a maintainer, I want verification on the assembled model request and logged state, so that behavior is tested at the highest seam.
31. As a reviewer, I want evidence that no authority changed, so that I can trust the mode's safety claim.
32. As a person, I want no new settings screen, so that the mode remains a command and a prompt section.

## Implementation Decisions

- Own the mode as a per-agent, log-only whole-value session event, folded into a projection exposing `{ active, pending }`. Follow the existing selection-and-pre-step append used by plan and persistent continuation modes: a selection made between turns commits immediately; one made during an open turn settles at the next accepted in-turn step. Resume, fork, and compaction restore the mode from the log.
- Register `/ultrawork [off|message]`. Bare enables the mode or reports status; `off` disables it and cancels a pending entry; a non-empty message enables it and submits that text through the existing steer path as the next ordinary logged user message. Command output stays outside model history.
- Ship one canonical bundled directive describing the six confirmed behaviors and the commit-authorization limit, rendered as a system-prompt section only while the mode is active and not suppressed by plan mode. Its body is the feature content; adapting it does not import upstream model-specific variants or model availability gates. Tool and concept names in it use DSH vocabulary.
- Add optional deployment configuration whose `section` text is appended after the bundled directive. A missing, blank, or non-string value, or any unknown key, fails at plugin load rather than being ignored.
- Add one model-facing completion action, disclosed progressively from the first mode entry and kept for the rest of the Session. It turns ultrawork mode off; unlike a persistent completion declaration it does not merely end a run. Calling it with no active mode fails with a typed error.
- Add no delegation tool and no routing: the directive directs the agent to existing in-process subagent delegation, delegation categories, and superagent Ticket handoff. The child's model, provider, tools, preset, permissions, and continuation behavior stay unchanged.
- Keep the human authorization gate. Each verified increment is prepared as a commit proposal with its captured evidence; committing still requires the person's approval. The mode never commits and never changes sandbox, approval, tool, or workspace-scope configuration.
- Coexist with plan mode by suppressing the ultrawork directive while plan mode is active; persistent continuation keeps its existing pause under plan mode. No other mode interaction is introduced.
- Do not add keyword detection, light/heavy tiering, custom or overriding directives, model routing, reasoning-effort changes, changes to delegation tools or categories, or new UI screens and settings.

## Testing Decisions

A good test asserts externally observable behavior: the directive section present or absent in an assembled model request, the logged mode state after entry and exit, recovery after resume and fork, the completion action's typed failure outside the mode, and the command's status output. Tests do not assert internal flags, private fields, or how the projection is implemented. The primary seam is the assembled model request, the highest existing seam: it covers entry, exit, plan-mode suppression, and recovery in one place. The secondary seam is the logged mode state read back through replay. Prior art is the plan-mode and persistent-continuation request-section and command tests, the delegation-categories tool-schema tests, and keyless recorded-session snapshots for model-visible text. A dedicated test asserts that an approved commit proposal does not become a commit without the person's approval.

## Out of Scope

Keyword or `ulw` detection and any intent-gate regex; model, provider, or reasoning-effort routing; new authority of any kind, including auto-commit or changed sandbox, approval, tools, and workspace scope; light/heavy task tiering; user-defined, overriding, or replacing directives beyond appended deployment policy; upstream-specific agents, memory layers, and opaque category names; changes to existing delegation tools, delegation categories, plan mode, or persistent continuation beyond the suppression and pause already stated; new UI screens, settings cards, analytics, or localization beyond the command and status text.

## Further Notes

The behavior set is adapted from the public oh-my-openagent repository's ultrawork directive (snapshot commit 72ffec44f422d846720a672c3e9d9fc50096e6c4). The interview kept six behaviors and explicitly excluded tiering; the trigger was changed from keyword injection to an explicit command; auto-commit was replaced with evidence-carrying proposals under the existing authorization gate. The glossary defines ultrawork mode, ultrawork directive, ultrawork completion, and verified increment. An ADR records why the human commit-authorization gate is retained. Feature slug: `ultrawork-mode`.
