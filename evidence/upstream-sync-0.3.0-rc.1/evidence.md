# Upstream sync 0.3.0-rc.1: application captures

Three pairs of captures of the Web application, same pages, viewport, theme and isolated state, on the two revisions the
sync joins:

- **Before:** `main` at this sync's base, built in an independent worktree at that revision; the sidebar build marker
  shows `0.3.0-alpha.1` with that base commit's revision suffix.
- **After:** this branch's merge commit on the `dsh-v0.3.0-rc.1` line; the sidebar marker shows `0.3.0-rc.1` with the
  merge commit's revision suffix. The Ticket's PR body names both exact revisions.

Scenario for every pair: a fresh isolated `DSH_HOME`, the shipped Web profile launched from its checkout on a dedicated
port, the startup intro ended with Escape, the one-time Preview Notice dismissed with **Continue**, then the same states
captured at 1440x900, 1x device scale, default light theme, English UI, after the same waits and clicks:

- `before-home.png` / `after-home.png` — the landing surface with the sidebar; `before-version-marker.png` /
  `after-version-marker.png` crop the sidebar marker at 2x so the release line and build revision are legible.
- `before-settings.png` / `after-settings.png` — the Settings dialog opened from the sidebar menu, showing the General
  page and its section navigation.
- `before-plugins.png` / `after-plugins.png` — the Plugins page with the built-in settings, the integrated Game Studio
  row and the experimental plugin list.

What the comparison shows:

- The release line moves from `0.3.0-alpha.1` to `0.3.0-rc.1`, and the build suffix from the sync base revision to the
  merge commit. The local sidebar entries and the local Game Studio row are unchanged.
- The experimental plugin list loses **Auto authorization review** from the main list: upstream ranks that bundle with
  the secondary More list. **Voice input**, **Read aloud**, **Custom plugin indexes**, **Change requests & worktrees**
  and **Connectors** keep their rows and copy.
- Settings navigation and the General page are unchanged: General, Models, Agent presets, IM bots, Remote connection,
  WorkBuddy and Startup intro keep their order.

Changes this Linux host cannot render are not captured: the Computer Use settings page and its operation-animation
toggle, and the Computer Use card's promotion to the main experimental list, need the Computer Use bundle, whose package
declares `darwin` and `win32` only. The retract/rewind message action is gone with its package, but showing that row needs
a Session with a sent message, so this comparison does not include it; the merged deletion of the plugin, its Remote,
slot, e2e case and catalogs, and the new upgrade guide, record it.

No private Session, Feishu, credential or workspace content appears in the captures: every one comes from an empty
isolated harness home that contains only the shipped profile and built-in local plugins.
