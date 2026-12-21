# Agent Note: Named team definitions seed members without becoming a membership authority

Status: implemented

English | [中文](2026-12-21-named-team-definitions-seed-members-without-becoming-a-membership-authority.zh.md)

## Problem

oh-my-openagent Team Mode binds membership to a named team definition file: a team exists as a named configuration with a declared roster, and its members are drawn from that definition. DSH's Agent Teams commit to one tree identity — the subagent runtime resolves the root and discovers descendants, and Team keeps no second membership authority. Filling the 'named team definition and scope' gap by importing the upstream model would put a persistent roster beside the live tree and create two sources of membership authority. The design must offer reusable named teams without breaking the one-tree commitment.

## Decision

A named team definition is an optional preconfiguration layer. It stores member specifications (category, model, prompt) and boundaries in a user-scoped or project-scoped JSONC file, with project scope taking precedence. When a Team-enabled root session selects a named team, the definition seeds members into the current session tree through the existing subagent and subagent_fork tools. All runtime membership authority stays with the live session tree: the definition grants no assignment authority and keeps no roster. Deleting a definition is a file operation; ending a team is the session tree's normal end.

## Alternatives considered

- **Adopt upstream's named team as the membership authority.** A team would be a persistent named roster and members would come from that roster. Rejected: it duplicates the live tree, so assignment authority would need to reconcile two sources, and historical roster records already showed that persisted rosters grant no live authority.
- **Embed definitions inside cordis.yml plugin config.** Rejected: definitions are user- and project-scoped artifacts that should travel with a person or a repository, not with a deployment profile.
- **Let the definition create and own members directly.** Rejected: member creation, discovery, and teardown already belong to the subagent runtime; a second owner would split lifecycle responsibility.

## Consequences

Named teams become reusable across sessions without a second membership store. Selecting a definition seeds members but does not by itself grant them authority, so callers must still resolve members through the live tree — the same rule task assignment already uses. A definition file can be edited independently of a running team; the running tree is unaffected until a new root session selects it. The one-tree identity commitment stays intact, and the cost is that a named team cannot outlive or span session trees.
