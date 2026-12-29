# Upstream sync 0.4.1-alpha.1: application captures

Four pairs of captures of the Web application, same pages, viewport, theme and isolated state, on the two
revisions this sync joins:

- **Before:** pre-sync `main` at `68c9c5ff54` (code tree identical to built marker `29a79b2`; the sidebar marker
  shows `0.4.0-rc.1-29a79b2`).
- **After:** merge commit `b71a44702a` merging upstream `dsh-v0.4.1-alpha.1` (`c66d095128`) into the local branch;
  its sidebar marker shows `0.4.1-alpha.1-68c9c5f-dirty`. The `-dirty` suffix reflects the untracked evidence
  directory at capture time, not a source edit.

Scenario for every pair: a fresh isolated `DSH_HOME`, the shipped Web profile launched from its checkout on a
dedicated port, the startup intro ended, the one-time Preview Notice dismissed, then the same states captured at
1440x900, 1x device scale, default light theme, English UI, after the same waits and clicks:

- `before-home.png` / `after-home.png` — landing surface with the sidebar.
- `before-version-marker.png` / `after-version-marker.png` — sidebar release and build marker.
- `before-settings.png` / `after-settings.png` — Settings dialog opened from the sidebar footer's Account menu,
  showing General and its section navigation.
- `before-plugins.png` / `after-plugins.png` — Plugins page after the Built-in and Experimental lists load.

What the comparison shows:

- The release line moves from `0.4.0-rc.1` to `0.4.1-alpha.1` and the build marker from `29a79b2` to
  `68c9c5f-dirty`.
- **Settings** renames upstream's `Agent presets` section to **Session modes**, matching the merged session-mode
  settings surface; local **IM bots**, **WorkBuddy**, **Startup intro**, and **Integrated capabilities** remain
  present.
- **Plugins** keeps the Built-in list and local **Integrated capabilities → Game Studio**, while the Experimental
  entry `Auto authorization revi…` becomes **Auto permission mode** and the collapsed tail counter changes from
  `Show 9 more` to `Show 10 more`.
- The sidebar, landing surface, and remaining settings sections are unchanged.

Changes that this Linux host cannot render are not captured: the Computer use switch remains macOS/Windows-only,
and the isolated harness home is signed out. No private Session, Feishu, credential, or workspace content appears
in the captures: every one comes from an empty isolated DSH harness home containing only the shipped profile and
built-in local plugins.

Reproduce with:

```sh
node evidence/upstream-sync-0.4.1-alpha.1/capture.mjs <checkout> evidence/upstream-sync-0.4.1-alpha.1 <label>
```
