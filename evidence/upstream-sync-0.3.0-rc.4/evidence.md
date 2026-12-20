# Upstream sync 0.3.0-rc.4: application captures

Four pairs of captures of the Web application, same pages, viewport, theme and isolated state, on the two
revisions this sync joins:

- **Before:** `main` at this sync's base `c13527a9e7`, built in an independent worktree at that revision; the sidebar
  marker shows `0.3.0-rc.2-c13527a`.
- **After:** the merge commit `9a07179a07` on the `dsh-v0.3.0-rc.4` line; the sidebar marker shows
  `0.3.0-rc.4-9a07179`. The `-dirty` suffix in the capture reflects the uncommitted evidence files at capture time,
  not a source change.

Scenario for every pair: a fresh isolated `DSH_HOME`, the shipped Web profile launched from its checkout on a
dedicated port, the startup intro ended with Escape, the one-time Preview Notice dismissed, then the same states
captured at 1440x900, 1x device scale, default light theme, English UI, after the same waits and clicks:

- `before-home.png` / `after-home.png` — the landing surface with the sidebar.
- `before-version-marker.png` / `after-version-marker.png` crop the sidebar marker at native resolution so the
  release line and build revision are legible.
- `before-settings.png` / `after-settings.png` — the Settings dialog opened from the sidebar footer's Account menu,
  showing the General page and its section navigation.
- `before-plugins.png` / `after-plugins.png` — the Plugins page with the built-in settings, the integrated Game Studio
  row and the experimental plugin list.

What the comparison shows:

- The release line moves from `0.3.0-rc.2` to `0.3.0-rc.4`, and the build suffix from the sync base revision to the
  merge commit.
- **The Plugins page is redesigned** by upstream: the wide card list with inline descriptions and switches becomes a
  two-column workspace with a sticky left navigation (grouped into Built-in, Integrated capabilities and
  Experimental) and a detail pane that opens on selection. The local **Integrated capabilities** group and its Game
  Studio row are preserved in the new sidebar; the built-in settings and experimental entries remain.
- Everything else in these pages is unchanged: the sidebar's local entries (**Superagent**, **IM bots**, **Projects**),
  the landing composer, and the Settings navigation.

Changes this Linux host cannot render are not captured: the Computer use switch that the built-in plugin settings group
carries on macOS and Windows only, the account greeting on the blank home (the isolated harness home is signed out),
and interaction-only fixes such as the model-menu placement. The merge and the passing targeted suites record them.

No private Session, Feishu, credential or workspace content appears in the captures: every one comes from an empty
isolated harness home that contains only the shipped profile and built-in local plugins.
