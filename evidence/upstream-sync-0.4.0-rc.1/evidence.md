# Upstream sync 0.4.0-rc.1: application captures

Four pairs of captures of the Web application, same pages, viewport, theme and isolated state, on the two
revisions this sync joins:

- **Before:** pre-sync `main` at the `0.3.0-rc.4` line, captured from an independent worktree at the sync base
  revision; its sidebar marker shows the `0.3.0-rc.4` release line and the base build revision.
- **After:** the merge commit on the `dsh-v0.4.0-rc.1` sync branch; its sidebar marker shows the `0.4.0-rc.1`
  release line and the merge build revision with a `-dirty` suffix. The suffix reflects the untracked evidence
  directory at capture time, not a source edit. The exact base revision and merge commit are recorded in
  `logs/00169-同步上游0.4.0-rc.1.md`.

Scenario for every pair: a fresh isolated `DSH_HOME`, the shipped Web profile launched from its checkout on a
dedicated port, the startup intro ended with Escape, the one-time Preview Notice dismissed, then the same states
captured at 1440x900, 1x device scale, default light theme, English UI, after the same waits and clicks:

- `before-home.png` / `after-home.png` — the landing surface with the sidebar.
- `before-version-marker.png` / `after-version-marker.png` — crop the sidebar marker at native resolution so the
  release line and build revision are legible.
- `before-settings.png` / `after-settings.png` — the Settings dialog opened from the sidebar footer's Account menu,
  showing the General page and its section navigation.
- `before-plugins.png` / `after-plugins.png` — the Plugins page with the built-in settings, the Integrated
  capabilities group, the Game Studio row and the experimental plugin list.

What the comparison shows:

- The release line moves from `0.3.0-rc.4` to `0.4.0-rc.1`, and the build suffix from the sync base revision to
  the merge commit.
- **The Plugins page adds upstream's Built-in "Session titles" row**; the local Integrated capabilities group and
  its Game Studio row, the built-in entries and the experimental list remain in place.
- Everything else in these pages is unchanged: the sidebar's local entries (Superagent, IM bots, Projects,
  Automation tasks), the landing composer, and the Settings navigation with WorkBuddy, Startup intro and
  Integrated capabilities.

Changes this Linux host cannot render are not captured: the Computer use switch that the built-in plugin settings
group carries on macOS and Windows only, the account greeting on the blank home (the isolated harness home is
signed out), and interaction-only fixes such as the model-menu placement. The merge and the passing targeted
suites record them.

No private Session, Feishu, credential or workspace content appears in the captures: every one comes from an empty
isolated DSH harness home that contains only the shipped profile and built-in local plugins.
