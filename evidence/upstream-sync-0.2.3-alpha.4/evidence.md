# Upstream sync 0.2.3-alpha.4: application captures

Two captures of the Web application, same page, viewport, theme and isolated state, on the two revisions the sync joins:

- **Before:** the shared checkout on its pre-merge revision, the `dsh-v0.2.3-alpha.3` line (2026-11-28 upstream merge). Sidebar build marker: `0.2.3-alpha.3` with the pre-merge revision suffix.
- **After:** this branch's merge commit. Sidebar build marker: `0.2.3-alpha.4` with the merge-commit suffix.

Scenario: a fresh isolated `DSH_HOME`, the shipped Web profile launched from the checkout, the startup intro disabled with an evidence-only Loader overlay (the intro is an interactive local feature present on both revisions), the one-time Preview Notice dismissed, then the sidebar entry **Projects**. Both captures are 1440x900 at 1x device scale, default light theme, after the same wait and clicks.

The Projects page is a local feature: the card, its manifest description, preview image and upstream source line are identical on both revisions, which shows the sync preserved it. The visible difference is the sidebar build marker: the merged branch reports the new release line and the merge commit while the same application surface renders unchanged.

No private Session, Feishu, credential or workspace content is included: every capture comes from an empty isolated harness home that contains only the packaged scene library.

The remaining check results and the merge record are in the Ticket's worker report; this file records only the visual comparison.
