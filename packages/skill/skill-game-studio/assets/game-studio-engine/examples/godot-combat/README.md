# Godot combat starter

This Godot 4.7 project demonstrates a two-bone Skeleton3D, an original weighted arm mesh and an AnimationPlayer attack. The elbow blends both bone influences. The target flashes at the contact frame. Press Space to attack in a normal editor play session.

Copy the example to a writable game workspace. Add the entries in `gitignore.example` to the game's ignore rules. From that directory, run `node verify.mjs` with Godot on PATH or set `GODOT_BIN` to a compatible Godot executable.

The headless check verifies native skin registration, the blend weights at the elbow, movement of points computed with the native bone and bind transforms, one hit after the contact frame, and a return to rest before a second attack. Check rendered deformation and animation feel in a normal editor play session. [Godot skin binding API](https://docs.godotengine.org/en/stable/classes/class_meshinstance3d.html)

For a Superagent Ticket in a repository that adopts the fixture, add `godot-combat: node verify.mjs --head` as a named Execution check. It reports the installed engine version and the verified commit. Review the recorded outcome alongside the approved scope.
