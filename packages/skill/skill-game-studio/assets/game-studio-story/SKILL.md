---
name: game-studio-story
description: "Break game work into reviewable stories and implement one approved story."
user-invocable: true
---

Start from the approved brief or system design. Write stories with an observable player outcome, dependencies, clear scope, and a small acceptance checklist. Identify the first unblocked story and get approval before starting implementation. If the session is acting inside a Superagent ticket, use that ticket's agreed scope and report there.

Use the templates view's `story` when the workspace has no established story format.

Load `game-studio-handoff` when the approved stories should become Superagent Tickets.

Use `game_studio_artifacts` with `view: qa` when choosing evidence for each story type. Preserve any explicit acceptance criteria in the approved Ticket.

For an implementation request, work only on the selected story. Run the relevant build and checks and load game-studio-verify for visible behavior. Report remaining acceptance criteria and avoid marking unfinished work complete.
