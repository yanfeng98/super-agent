# Game Studio Godot engine smoke

The [packaged combat fixture](../../packages/skill/skill-game-studio/assets/game-studio-engine/examples/godot-combat/project.godot) defines an original two-bone Godot practice character with a weighted arm mesh with a target and an attack animation. In the visible scene, Space starts an attack. A second press during the same attack is ignored.

The smoke ran in WSL Ubuntu on the official Linux x86-64 Godot `4.7.2.stable.official.ed1daf0bf`. The archive was verified against the release API's SHA-256 digest `cadd3204e728a35d3f13adb7fd0d7902636b79f6b95c40c265eb73b6c35329e4`. [Official release](https://github.com/godotengine/godot-builds/releases/tag/4.7.2-stable)

Copy the fixture directory to a writable workspace. Set `GODOT_BIN` to the Godot executable and `GAME_PROJECT` to the copied directory. Run the harness:

```sh
"$GODOT_BIN" --headless --path "$GAME_PROJECT" -- --verify-studio
```

Expected exit status is zero and expected output is `GAME_STUDIO_GODOT_OK bones=2 attacks=2 hits=2`. The fixture checks native skin registration, blended elbow weights and transformed points, a moved shoulder pose during anticipation, one hit per attack, rejection of the repeated input, and recovery to the original pose before another attack. It exercises Godot's Skeleton3D and AnimationPlayer with an authored test rig. Superagent's named check also reports the Godot version and the reviewed Git commit. A real-engine rehearsal moved the contact to 0.64 seconds, which blocked merge, then restored 0.44 seconds and passed after review. The worker and approval were scripted, and Godot ran the actual scene headless. Human playtesting, imported production meshes, export packaging, and Godot .NET remain unverified.
