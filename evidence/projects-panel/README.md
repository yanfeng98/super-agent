# Projects panel evidence

Captured from the real application: two isolated `dsh web` instances from the same built artifacts of the ticket branch `agent/projects-panel-2890b3f08c67`, each with its own temporary `DSH_HOME`. The baseline instance runs that build with the new client row disabled by an overlay (`- id: ui-projects` with `disabled: true`), so it renders the interface before this Ticket's feature: the sidebar has no Projects entry and the main column has no Projects page. The changed instance runs the same build with the row enabled. Every other panel, profile row, viewport, and theme is identical between the two, which is what makes the comparison direct.

## Same scenario on both revisions

- Fresh `DSH_HOME` with no Session content, one workspace named `superagent`.
- Viewport 1440×900 at device pixel ratio 2, light theme, English UI, boot animation disabled, welcome notice acknowledged.
- The changed instance opens the Projects entry; the baseline has no entry to open.

| Revision | Capture | What it shows |
|---|---|---|
| Baseline (same build, `ui-projects` disabled) | [`before-window.png`](before-window.png) | The sidebar ends at **IM bots**, then **More**; the main column shows the New Session view |
| Ticket branch | [`after-window.png`](after-window.png) | **Projects** sits between **IM bots** and **More**, selected, and the main column lists the packaged `dsh-scene-laas` card with its preview image |
| Baseline | [`before-panels.png`](before-panels.png) | The global panel list crop: Plugins, Superagent, Automation tasks, IM bots, More |
| Ticket branch | [`after-panels.png`](after-panels.png) | The same crop with Projects before More |
| Ticket branch | [`after-rail.png`](after-rail.png) | The collapsed rail: the folder glyph for Projects with its "Projects" tooltip |
| Ticket branch | [`after-dark.png`](after-dark.png) | The same page in the dark palette |
| Ticket branch | [`after-narrow.png`](after-narrow.png) | A 620px window: one full-width card, description clamped to three lines |
| Ticket branch | [`after-empty.png`](after-empty.png) | A scene library whose manifest declares no scene: the localized empty state |

## Other states

The error state with Retry is covered by the client composition test with a scripted Remote failure. A shipped Host composition cannot produce a failed listing for a valid manifest, because a scene library that fails validation stops the threejs row itself.

Card hover and selection are not part of this Ticket; the cards are not selectable yet.

## Reproduce

1. Build the artifacts from the ticket checkout: `pnpm run build:artifacts`.
2. Start the changed instance: `DSH_HOME=<changed-home> pnpm dsh web --patch <overlay> --no-open --port 0`, where `<overlay>` disables `ui-boot-animation`, acknowledges the welcome notice, and selects the light theme; read the printed `?token=` URL.
3. Capture it: `node evidence/projects-panel/capture.mjs <url> after feature light 1440 900`.
4. Start the baseline instance from the same checkout with a second home and the same overlay plus an entry disabling `ui-projects`, then capture it: `node evidence/projects-panel/capture.mjs <url> before baseline light 1440 900`.
5. For the empty state, add an overlay that points the `skill-threejs` row's `assetRoot` at a copy of the packaged assets whose `scenes/manifest.json` declares no scene, and capture in `feature` mode.
6. Use the `rail` mode for the collapsed-rail tooltip, `dark` for the palette, and `620 900` for the narrow window.

No Feishu content, account, or credential appears in the captures; the instances ran from temporary homes with no model provider configured.
