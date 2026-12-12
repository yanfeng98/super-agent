# Game Studio Web starter

This project uses the Game Studio Web scaffold from majidmanzarpour/threejs-game-skills, commit `def2d5b2525bde4cfc1a4f4be33049f7a09c60c9`. The bundled scaffold and renderer code are distributed under the accompanying MIT license.

Install locked dependencies with `npm ci`. Use `npm run dev` for local development and `npm run build` for the static release in `dist/`. Move with WASD or the arrow keys and Dash with Space or Shift; touch controls appear on narrow screens. Run `npm test` for the Chromium canvas checks and `npm run smoke` for the single boot-and-render check the studio's smoke gate runs. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to the Executor's approved Chromium executable when using a system browser. Otherwise install Chromium with `npx playwright install chromium`.

For Superagent, add `web-starter: node verify-starter.mjs --head` in the approved Execution checks from this game's directory. The check copies committed sources to a temporary directory, installs locked dependencies, builds the static release and runs the browser checks. It can use the local npm cache with `DSH_GAME_STUDIO_NPM_OFFLINE=1`.

Verification evidence from the craft route lands under `production/qa/evidence/`, and the dated `production/qa/smoke-<date>-<runId>.md` carries the verdict the studio's smoke gate grades.
