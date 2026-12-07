# Projects gallery evidence

Captured from the real application: one `dsh web` instance booted from the built artifacts of the base revision (the dependency's scene-projects-panel merge on `main`) for the before pair, and one from the built artifacts of the ticket branch for the after captures. Both ran on the same host with a fresh temporary `DSH_HOME`, the boot animation disabled by an overlay, and the welcome notice acknowledged in settings.

## Same scenario on both revisions

- Fresh `DSH_HOME` with no Session content, one workspace named `superagent`, English UI, boot animation disabled, welcome notice acknowledged.
- Desktop captures: viewport 1440×900 at device pixel ratio 2, light theme. Narrow captures: 390×844, light theme. Dark captures: 1440×900, dark palette through `prefers-color-scheme: dark`.
- The before pair shows the Projects list at the base revision, which has no project page or viewer. The after captures show the same list plus the new selected-project page, the expanded gate groups, and the viewer, reached from the same list.

| Revision | Capture | What it shows |
|---|---|---|
| Base revision | [`before-list.png`](before-list.png) | Projects list: the packaged `dsh-scene-laas` card with its preview, description, and source line; no project page exists |
| Base revision | [`before-list-narrow.png`](before-list-narrow.png) | The same list at 390×844 |
| Base revision | [`before-list-dark.png`](before-list-dark.png) | The same list in the dark palette |
| Ticket branch head | [`after-list.png`](after-list.png) | The list with the scene name rendered as the card's open control |
| Ticket branch | [`after-list-narrow.png`](after-list-narrow.png) | The list at 390×844; identical to the base because the list layout is unchanged |
| Ticket branch | [`after-project.png`](after-project.png) | Selected project: back control, scene id, full description and source line, the three reference-frame thumbnails, and the folded gate section with its count |
| Ticket branch | [`after-gates.png`](after-gates.png) | Expanded gate section: `phase-0`, `phase-1`, `phase-2` groups with their screenshots |
| Ticket branch | [`after-viewer.png`](after-viewer.png) | Full-screen viewer over the page, opened from reference frame 2: close, previous and next controls, and the `2 / 3` position |
| Ticket branch | [`after-viewer-next.png`](after-viewer-next.png) | The same viewer after ArrowRight: reference frame 3 and `3 / 3` |
| Ticket branch | [`after-project-narrow.png`](after-project-narrow.png) | Project page at 390×844: two thumbnail columns, the back control and the folded gate section all reachable |
| Ticket branch | [`after-gates-narrow.png`](after-gates-narrow.png) | Expanded gate groups at 390×844: two columns per phase |
| Ticket branch | [`after-viewer-narrow.png`](after-viewer-narrow.png) | Viewer at 390×844: the image sits between the side controls and the position caption |
| Ticket branch | [`after-focus-return.png`](after-focus-return.png) | After Escape, focus is back on the thumbnail that opened the viewer, shown by its focus ring |
| Ticket branch | [`after-project-dark.png`](after-project-dark.png) | Project page in the dark palette |
| Ticket branch | [`after-viewer-dark.png`](after-viewer-dark.png) | Viewer in the dark palette |

## Demonstration GIF

`.playwright-mcp/projects-gallery/projects-gallery.gif` (960×600, 10 fps, 14.2 s, 3.1 MiB, source interval 1.5–13.68 s) records one continuous run on the same server: open Projects, open the `dsh-scene-laas` card, expand the gate section, open reference frame 2, step with ArrowRight and ArrowLeft, close with Escape, and return to the list with the back control. It is stored outside the tracked tree because `.playwright-mcp/` is ignored. No model round or external network request ran; the demonstration is the packaged scene library served by the Host.

## Limitation

The base revision has no project page, so the before pair can only show the list. The page, the expanded gate groups and the viewer are therefore after-only states, identified above as such rather than presented as a before/after pair.

## Reproduce

1. Build the artifacts from the checkout: `pnpm run build:artifacts`.
2. Start an instance: `DSH_HOME=<fresh-home> pnpm dsh web --patch <overlay> --no-open --port 0`, where the overlay disables `ui-boot-animation`; write `ui-settings-general.welcomeNoticeVersion: '2026-09-28.1'` into that home's `settings.yaml`.
3. Run `node evidence/projects-gallery/capture.mjs <printed-url> evidence/projects-gallery`.
4. For the base pair, check out the base revision this ticket branches from, build the same way, and capture the list with `node evidence/projects-panel/capture.mjs <url> before-list feature light 1440 900`, `... before-list-narrow feature light 390 844`, and `... before-list-dark feature dark 1440 900`; move the resulting `-full.png` files into this directory under the names above.

No Feishu content, account, or credential appears in the captures; the instances ran from temporary homes with no model provider configured.
