# Game Studio combat evidence

This fixture procedurally builds an eight-joint skinned character and exports a binary GLB with an attack animation. Three.js loads the GLB buffer back through GLTFLoader before the browser accepts input. The blocks make the animated joints easy to see. The browser samples the palm at the contact frame and lights the marker when the palm is within reach. Human review of animation quality and testing on a production mesh remain open.

## Play

Open the packaged [standalone fixture](../../packages/skill/skill-game-studio/assets/game-studio-combat/examples/threejs-combat/README.md). From that directory run `npm ci --ignore-scripts` and `npm start`. Open the loopback URL on port 8765. Space starts an attack. V switches the view.

## Verify

Run `npm ci --ignore-scripts` from the fixture directory. Provision the matching Playwright Chromium with `npx playwright install chromium` when it is missing, then run `npm run smoke`. The verifier starts a temporary loopback server and closes the server and browser when the check ends.

The browser loads the exported GLB with eight joints and the attack clip, observes a changed pose during anticipation with zero hits, registers one hit at 0.44 seconds, rejects overlapping input, returns to idle, and accepts a second attack. It checks two hit records, one miss against a distant marker, and zero page exceptions. The GLB has 167 blended sleeve vertices. The sampled sleeve deforms during anticipation, returns to its original pose, and both feet stay planted at contact. The deterministic smoke supplies elapsed time explicitly. Normal play uses the frame clock.

## Superagent rehearsal

Copy the whole packaged fixture into the approved game repository. Run `node verify-threejs.mjs --head` as the browser step of a named Superagent check after installing the locked dependencies. The marker includes the reviewed commit ID. The runner refuses on modified or untracked fixture inputs.

The isolated native rehearsal uses actual Chromium and the production Ticket merge path. It introduces a delayed 0.64-second hit, observes the failed timing check blocking the reviewed commit, and hands the Ticket back. It also blocks an enlarged reach that incorrectly hits a distant marker. The corrected timing and reach pass before merge. Workers and the review action are scripted stand-ins. To repeat on the test host, install the fixture's locked dependencies into the npm cache and provision Chromium as above, then run the Superagent handoff rehearsal with `DSH_GAME_STUDIO_BROWSER_REHEARSAL=1`.

[Contact view](contact.png) · [Side view](contact-side.png)


## Articulated step attack

The bundled Three.js example exports a ten-joint character with a hips translation track and two articulated legs. Open the committed step with the bundled attack contract. At 0.44 seconds the hips move 0.4197 preview units and the maximum measured support sole drift through contact is 0.000137 units against a 0.01-unit tolerance. One near strike hits and the distant strike misses. The hips track returns to the idle pose through the recovery blend.

The support point is on the shin in this sample. The scripted evidence samples anticipation and the exact contact pose. The block character demonstrates the motion with a procedural rig. A production character still needs camera and skinning review.

[Front contact frame](step-contact.png) and [second camera angle](step-contact-side.png).
