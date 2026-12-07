# Projects showcase evidence

Captured from the real application: one `dsh web` instance booted from the built artifacts of the base revision this ticket branches from (the dependency chain's merged state) for the before captures, and one from the ticket branch's feature revision for the after captures. The PR body names both revisions. Both ran on the same host with a fresh temporary `DSH_HOME`, the startup intro disabled by an overlay, the welcome notice acknowledged, and no model provider configured.

## Same scenario on both revisions

- The project page for the packaged `dsh-scene-laas`, reached from the Projects list.
- Desktop: 1440×900 at device pixel ratio 2, light theme, English UI, scrolled to the region below the folded gate section, which is where the Showcase section sits.
- Narrow: 390×844, light theme. The base page fits the whole viewport; the ticket page is taller, so its capture is scrolled to the Showcase card. The dark captures use 1440×900 with `prefers-color-scheme: dark`.

| Revision | Capture | What it shows |
|---|---|---|
| Base revision | [`before-project.png`](before-project.png) | The project page below the gate section: the reference thumbnails and folded gate section, with no Showcase section |
| Ticket revision | [`after-project.png`](after-project.png) | The same region with the Showcase section: the trigger phrase, its Copy control, and the four display steps |
| Ticket revision | [`after-copied.png`](after-copied.png) | The copied toast after pressing Copy; the capture script also reads the clipboard back and requires exactly `Show dsh-scene-laas` |
| Ticket revision | [`after-project-zh.png`](after-project-zh.png) | The same section with the UI language set to Simplified Chinese: `展示 dsh-scene-laas`, the `复制` control, and the `展示` heading |
| Base revision | [`before-project-narrow.png`](before-project-narrow.png) | The whole project page at 390×844; there is no Showcase section |
| Ticket revision | [`after-project-narrow.png`](after-project-narrow.png) | The Showcase card at 390×844: the long packaged path wraps inside the card, and the trigger keeps its one line |
| Base revision | [`before-project-dark.png`](before-project-dark.png) | The project page region in the dark palette |
| Ticket revision | [`after-project-dark.png`](after-project-dark.png) | The Showcase section in the dark palette |

The first step in every capture shows the packaged base directory exactly as the scene entry renders it. The capture script asserts that the first step carries `/assets/scenes/dsh-scene-laas` and that the four steps arrive in listing order.

## No run action

The Showcase section has exactly one control, Copy, which writes the phrase and nothing else. The four display steps are read-only text; the panel starts no command, installs no package, copies no file, and opens no tab. The page component test asserts that the section contains only the copy button, that no link exists, and that `window.open` is never called.

## Reproduce

1. Build the artifacts from the checkout: `pnpm run build:artifacts`.
2. Start the changed instance: `DSH_HOME=<fresh-home> pnpm dsh web --patch evidence/projects-showcase/boot.overlay.yml --no-open --port 0`, then run `node evidence/projects-showcase/capture.mjs <printed-url> evidence/projects-showcase after`.
3. For the base pair, check out the ticket's base revision, build the same way, copy the overlay and the capture script outside the checkout (the evidence directory is introduced by this ticket), point the script's `createRequire` at this checkout's `apps/web/package.json`, and run it with `before` on a second empty home.
4. The Chinese capture comes from a second browser context whose `locale` is `zh-CN`; it uses the same running instance.

No Feishu content, account, or credential appears in the captures; the instances ran from temporary homes with no model provider configured.
