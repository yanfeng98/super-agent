# Game Studio Web starter

This project uses the Game Studio Web scaffold from Donchitos/Claude-Code-Game-Studios, commit `abc0de79d6ceb0b5d7aa693945849b3937afbe6a`. The bundled scaffold and renderer code are distributed under the accompanying MIT license.

Install locked dependencies with `npm ci`. Use `npm run dev` for local development and `npm run build` for the static release in `dist/`. Press Enter to start and use arrow keys to move. Run `npm test` for the rules tests and Chromium checks. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to the Executor's approved Chromium executable when using a system browser. Otherwise install Chromium with `npx playwright install chromium`.

For Superagent, add `web-starter: node verify-starter.mjs --head` in the approved Execution checks from this game's directory. The check copies committed sources to a temporary directory, installs locked dependencies, builds the static release and runs the rules, title-screen and deterministic input tests. It can use the local npm cache with `DSH_GAME_STUDIO_NPM_OFFLINE=1`.
