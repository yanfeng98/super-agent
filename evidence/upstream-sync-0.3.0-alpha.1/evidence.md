# Upstream sync 0.3.0-alpha.1: application captures

Two pairs of captures of the Web application, same pages, viewport, theme and isolated state, on the two revisions the
sync joins:

- **Before:** `main` on the `dsh-v0.2.3-alpha.4` line (the 2026-12-05 upstream merge), built in an independent
  worktree at that revision. Sidebar build marker: `0.2.3-alpha.4` with the pre-merge revision suffix.
- **After:** this branch's merge commit on the `dsh-v0.3.0-alpha.1` line (2026-12-11). Sidebar build marker:
  `0.3.0-alpha.1` with the merge-commit suffix.

Scenario: a fresh isolated `DSH_HOME`, the shipped Web profile launched from the checkout, the startup intro disabled
with an evidence-only Loader overlay (the intro is an interactive local feature present on both revisions), the one-time
Preview Notice dismissed, then two states captured at 1440x900, 1x device scale, default light theme, English UI, after
the same wait and clicks:

- `before-home.png` / `after-home.png` — the landing surface with the sidebar.
- `before-settings.png` / `after-settings.png` — Settings → General with the section navigation.

What the comparison shows:

- The release line and revision suffix in the sidebar marker move from `0.2.3-alpha.4` to `0.3.0-alpha.1`, each
  naming its own build revision.
- Settings navigation loses the **Plugins** section: upstream 0.3 renders plugin management as its own sidebar page
  instead of a settings section. The sidebar's **Plugins** entry is present on both revisions, and the other sections —
  General, Models, Agent presets, IM bots, Remote connection, WorkBuddy — keep their order and copy.
- Every local sidebar entry (Plugins, Superagent, Automation tasks, IM bots, Projects) and the local General settings
  surface render unchanged, which shows the sync preserved them.

No private Session, Feishu, credential or workspace content is included: every capture comes from an empty isolated harness
home that contains only the packaged scene library and the built-in local plugins.

The remaining check results and the merge record are in the Ticket's worker report and
[`logs/00152`](../../logs/00152-同步上游0.3.0-alpha.1.md); this file records only the visual comparison.
