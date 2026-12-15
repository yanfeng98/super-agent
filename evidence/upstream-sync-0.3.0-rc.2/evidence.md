# Upstream sync 0.3.0-rc.2: application captures

Three pairs of captures of the Web application, same pages, viewport, theme and isolated state, on the two revisions
the sync joins:

- **Before:** `main` at this sync's base `2cb0509e9f`, built in an independent worktree at that revision; the sidebar
  marker shows `0.3.0-rc.1-2cb0509`.
- **After:** this branch's merge commit `9de2ecedb9` on the `dsh-v0.3.0-rc.2` line; the marker shows
  `0.3.0-rc.2-9de2ece`. The Ticket's PR body names both exact revisions.

Scenario for every pair: a fresh isolated `DSH_HOME`, the shipped Web profile launched from its checkout on a dedicated
port, the startup intro ended with Escape, the one-time Preview Notice dismissed with **Continue**, then the same states
captured at 1440x900, 1x device scale, default light theme, English UI, after the same waits and clicks:

- `before-home.png` / `after-home.png` — the landing surface with the sidebar.
- `before-version-marker.png` / `after-version-marker.png` crop the sidebar marker at 3x so the release line and build
  revision are legible.
- `before-settings.png` / `after-settings.png` — the Settings dialog opened from the sidebar footer menu, showing the
  General page and its section navigation.
- `before-plugins.png` / `after-plugins.png` — the Plugins page with the built-in settings, the integrated Game Studio
  row and the experimental plugin list.

What the comparison shows:

- The release line moves from `0.3.0-rc.1` to `0.3.0-rc.2`, and the build suffix from the sync base revision to the
  merge commit.
- **Auto authorization review** now has a row on the main Experimental plugins list, between **Custom plugin indexes**
  and **Change requests & worktrees**. Upstream 0.3.0-rc.2 moved that bundle from the secondary **More** list into
  `EXTENSION_BUNDLES`; the previous sync recorded the opposite move for `0.3.0-rc.1`.
- Everything else in these pages is unchanged: the sidebar's local entries (**Superagent**, **IM bots**, **Projects**),
  the **Integrated capabilities** Game Studio row, the built-in settings group, Settings navigation, and the landing
  composer.

Changes this Linux host cannot render are not captured: the Computer use switch that the built-in plugin settings group
now carries on macOS and Windows only, the account greeting on the blank home (the isolated harness home is signed out),
the model-menu placement fixes (interaction-only), and the Session panel fold behavior (needs a Session). The merge and
the passing targeted suites record them.

No private Session, Feishu, credential or workspace content appears in the captures: every one comes from an empty
isolated harness home that contains only the shipped profile and built-in local plugins.
