# Full result relay to the orchestration session

## Problem Statement

A person coordinates all work in the orchestration session, but when a Ticket finishes — whether a design Ticket or an implementation Ticket — that session shows only a short summary cut off at 600 characters plus a pointer to the Ticket's stored result. The detailed outcome stays in the Ticket's own separate conversation. The person has to jump between the orchestration session and each Ticket's conversation to follow what happened. Worse, when they try to act on the result by replying 合并 from the orchestration session, acting in the wrong conversation or before the handoff is ready makes it look as though the merge cannot complete, even though the orchestration session handles that command correctly. Coordination and the full outcome should live in one place.

## Solution

When any Ticket ends, the orchestration session receives that Ticket's complete result as the message body, not a truncated teaser. For a design Ticket this includes the spec's key points, the confirmed slice plan and its frontier, and the exact 合并 / 按清单做 next steps. For an implementation Ticket it includes the full report, the changed files and a diff summary. The pointer to the Ticket's stored result stays as a deep link for anyone who wants the original detail. Merge and import keep their current semantics and remain explicit actions the requester takes in the orchestration session; the design session still does not merge and still writes its artifacts to its own branch. The Ticket's worktree, branch and review model are unchanged.

## User Stories

1. As the operator, when a design Ticket finishes, I want its full result — spec points, slice plan, frontier and next steps — delivered into the orchestration session, so that I can review everything where I coordinate work.
2. As the operator, I want the delivered design result to include the exact 合并 and 按清单做 prompts, so that I know how to hand off without opening the Ticket's conversation.
3. As the operator, when an implementation Ticket finishes, I want its full report, changed files and diff summary in the orchestration session, so that I can judge the work without switching conversations.
4. As the operator, I want the result message to carry the complete text, not a 600-character cut-off, so that nothing important is hidden behind a read-more pointer.
5. As the operator, I want the read-more pointer kept, so that I can open the Ticket's full stored result when I need the original detail.
6. As the operator whose result is long, I want all of it readable in the orchestration session, so that I don't have to reconstruct it from several places.
7. As the operator, I want a design Ticket's slice count and frontier stated in the delivered result, so that I can see what can start first.
8. As the operator, I want merge and import to keep working exactly as before, so that better visibility does not change how work is authorized.
9. As the operator, I want to reply 合并 in the orchestration session and have it land the design artifacts, so that the handoff completes where I asked for it.
10. As the operator, I want a clear reply when a merge or import cannot run, so that I am never left guessing why 合并 did nothing.
11. As the operator, I want the design session to keep not merging by itself, so that artifacts only land on my explicit request.
12. As the operator, I want design artifacts still written to the design Ticket's branch, so that the work keeps its review and retry history.
13. As the operator, I want every Ticket's result — design and implementation — delivered the same way, so that I have one consistent place to follow work.
14. As the operator, I want the result delivered as a normal message body that I can scroll and search, so that I can refer back to it later.
15. As the operator, I want my interview questions and the final result in the same orchestration session, so that the whole design conversation stays in one thread.
16. As the operator, I want a design result that explicitly says the design is complete and what the next actions are, so that I know the handoff is waiting on me.
17. As the operator, I want the full result to reach the orchestration session regardless of which Source the Ticket came from, so that Feishu and local work behave alike.
18. As the operator, I want no change to Ticket worktrees, branches or review gates, so that this visibility fix carries no merge risk.
19. As the operator, I want routine progress reports to stay internal as before, so that only final outcomes are delivered in full.
20. As the operator, I want a Ticket's question or attention to keep its full text, so that the interview stays readable in the orchestration session.

## Implementation Decisions

The change lands at one seam: the host function that formats a worker report into the message the orchestration session receives. It is changed so the result message body carries the complete result text instead of truncating at 600 characters; the pointer to the Ticket's stored result is retained.

For a design Ticket, the ready report's conclusion remains the handoff line, but the delivered body adds the artifact summary drawn from the host-written manifest and artifacts: spec key points, the slice list in dependency order, the frontier, and the 合并 / 按清单做 next steps.

For an implementation Ticket, the delivered body carries the full report plus the changed files and diff summary the host already collects when the Ticket ends.

Merge and import stay host-owned exact commands in the orchestration session. Command recognition, actor and thread matching, and the design-artifact merge path are unchanged.

There is no change to the Ticket model, worktree, branch, review, checks or merge gates, and no change to which reports are relayed — routine progress stays internal.

Questions and attention relays already carry their full text; they need no change. The relay is model-visible content, and it is logged, so what reaches the model request stays reconstructable from the session log.

## Testing Decisions

A good test asserts the observable message delivered into the orchestration session for a finished Ticket: the complete result text is present, there is no 600-character cut-off, the stored-result pointer is present, and the artifact summary is present — not the internal formatting of the report.

The single seam under test is the relay formatter; tests call it directly with representative reports. Cover a long design result with spec points, slices, frontier and next steps, a long implementation result with changed files and diff summary, a short result below the old limit, and a routine progress report that must still be suppressed.

Regression tests cover the orchestration session's intake of the 合并 and 按清单做 replies, confirming that merge and import still run with unchanged semantics and that an unavailable handoff still produces a clear answer.

Prior art is the existing suites around the result relay, the design handoff conclusion and the chat handoff tools; extend those rather than adding a new harness.

Manual verification finishes one design Ticket and one implementation Ticket, confirms the full results appear in the orchestration session with the read-more pointer, then replies 合并 and 按清单做 and confirms the handoff behaves as before.

## Out of Scope

Changing merge or import semantics, command recognition, actor and thread matching, or the design-artifact merge path. Changing the Ticket model, worktree, branch, review, checks or merge gates. Running the design session itself in the orchestration session or removing the design Ticket's own conversation. Delivering routine progress reports in full. Implementation Ticket review and check behavior, and Feishu Source policy. Any product code change.

## Further Notes

The design session that produced this spec was itself hosted in a design Ticket, so the visibility problem was experienced firsthand: the person saw only the brief interview relays in the orchestration session while the detailed work stayed in the design Ticket's conversation.

Merge already works in the orchestration session; the appearance that it could not complete came from acting in the wrong conversation or before the handoff was ready. Making the full result and its explicit next steps visible where the person coordinates addresses both.

The 600-character cut-off bounded the orchestration session's context. This change deliberately accepts larger orchestration-session messages in exchange for the person seeing the complete outcome in one place.
