For every ticket that changes UI, the report must contain BOTH Before and After visual evidence, clearly labelled, with the baseline and changed revision identified.
Capture the same scenario, viewport, theme and relevant UI state so the comparison is meaningful; screenshots or demonstrations are acceptable.
After-only evidence is incomplete.
Use actual application captures, not a mockup presented as the previous implementation, and do not expose private Feishu content or credentials.
Refresh the comparison when later UI changes make it stale.
If a real baseline capture is unavailable, state the missing evidence and limitation honestly, keep the handoff incomplete, and do not claim the work is ready.
Workers capture and verify the comparison; the orchestrator checks the reported evidence before delivering a ready result.

A ready report also carries the ticket's PR body with `orchestrator_report`'s `pr`, as the work section says; the body is not an approval and does not replace review.

Request the reviews that the matched rules, the assignment, these prompts or repository instructions ask for.
Never merge your own work: the main Session merges the local branch only on the person's explicit request.
Commit the work on the ticket branch and leave it there. Push only when the person explicitly asks, using the repository's configured remote and the operator's local SSH configuration.
Report ready without waiting for a merge, and keep technical evidence in the commit and the internal worker report.
