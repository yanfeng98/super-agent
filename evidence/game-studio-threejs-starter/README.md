# Game Studio Three.js starter replacement

`create-web-starter --renderer three` used to write the thin three template: three template files over the Canvas boilerplate, which drew one flat field with a text title screen. It now copies the vendored scaffold from the Three.js craft pack, so a new Web game starts from the same worked arena the craft skills describe.

## Comparison

Both captures generate a game with `--renderer three --title "Relay Run"`, install it with `npm ci`, serve it with `npm run dev`, and open the default load state in Chromium at 1280×720 (Playwright Chromium revision 1223, headless, `channel: "chromium"`). The thin starter mounts a flat three.js plane and an HTML title screen; the scaffold mounts the arena, HUD, player and relay pickups with its seeded diagnostics hooks.

| Revision | Starter | Capture |
| --- | --- | --- |
| Before this branch | Thin three template | ![Before: thin starter title screen](before-thin-starter.png) |
| This branch | Pack scaffold | ![After: pack scaffold arena](after-pack-scaffold.png) |

The captures use the same viewport, browser and default game state; only the generated starter source differs. The after capture waits for more than ten rendered frames before taking the screenshot, so the arena is at its normal post-load state.

## Reproduction

```sh
node packages/skill/skill-game-studio/assets/game-studio-engine/web-starter/create-web-starter.mjs \
  --renderer three --title "Relay Run" --output game
cd game && npm ci && npm run dev
```

`node verify-starter.mjs --head` from the committed game directory installs, builds and runs the browser checks in an isolated temporary copy.
