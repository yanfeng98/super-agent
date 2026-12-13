# Godot topics

Tier A. Read only the guide section the task names; the topic directory also holds the upstream
`references/`, `scripts/` and `assets/` files.

| Topic | Guide | Summary |
|---|---|---|
| `godot-2d-movement` | [`guide.md`](./godot-2d-movement/guide.md) | Godot 4.7 CharacterBody2D movement in GDScript: platformer run and jump, top-down 8-direction motion, slopes and one-way platforms, with a headless landing test. |
| `godot-3d-essentials` | [`guide.md`](./godot-3d-essentials/guide.md) | Godot 4.7 3D scene setup: Camera3D, lights, WorldEnvironment (sky, ambient, tonemap, fog), StandardMaterial3D, GridMap and local vs global transforms, with a headless ... |
| `godot-animation` | [`guide.md`](./godot-animation/guide.md) | Godot 4.7 animation APIs: AnimationPlayer, AnimationTree state machines, AnimatedSprite2D and create_tween() Tweens, with a headless state test. |
| `godot-audio` | [`guide.md`](./godot-audio/guide.md) | Godot 4.7 audio APIs: AudioStreamPlayer 2D and 3D, the bus layout, AudioServer volume and mute, polyphony, looping imports and playback position for beat sync. |
| `godot-csharp` | [`guide.md`](./godot-csharp/guide.md) | C# and .NET in Godot 4.7: partial node classes, the PascalCase lifecycle, [Export] and [Signal], signals as C# events, the .csproj and calling GDScript. |
| `godot-export` | [`guide.md`](./godot-export/guide.md) | Exports Godot 4.7 projects: templates, export_presets.cfg for desktop, Web and Android, command-line exports and web COOP/COEP headers. |
| `godot-gdscript` | [`guide.md`](./godot-gdscript/guide.md) | GDScript 2.0 for Godot 4.7: static typing, @export and @onready, await and coroutines, and porting 3.x code. |
| `godot-gdscript-headless-testing` | [`guide.md`](./godot-gdscript-headless-testing/guide.md) | Runs Godot 4.7 GDScript tests with godot --headless and a SceneTree runner that exits non-zero on failure, so CI can gate merges. |
| `godot-multiplayer` | [`guide.md`](./godot-multiplayer/guide.md) | Godot 4.7 high-level multiplayer: ENet host and join, @rpc with rpc_id(), MultiplayerSpawner and MultiplayerSynchronizer, with a two-instance headless test. |
| `godot-nodes-scenes` | [`guide.md`](./godot-nodes-scenes/guide.md) | Godot 4.7 scene-tree structure: reusable .tscn scenes, instantiate(), autoloads and a checker for broken res:// paths and uids. |
| `godot-physics` | [`guide.md`](./godot-physics/guide.md) | Godot 4.7 physics API in 2D and 3D: body and Area types, collision_layer and mask bits, Area signals for hurtboxes, RayCast and space queries, and Jolt (3D default sin... |
| `godot-resources` | [`guide.md`](./godot-resources/guide.md) | Godot 4.7 data-driven design with custom Resources: class_name and @export fields, .tres files, shared references vs duplicate_deep(), uids and threaded loading. |
| `godot-shaders` | [`guide.md`](./godot-shaders/guide.md) | Godot 4.7 Shading Language syntax and pipeline: canvas_item, spatial and particle shaders, built-ins, ShaderMaterial wiring, a headless compile check and 3.x porting. |
| `godot-signals-groups` | [`guide.md`](./godot-signals-groups/guide.md) | Godot 4.7 signals and node groups: typed signals, connect() with Callables, one-shot and deferred connections, event-bus autoloads and call_group broadcasts. |
| `godot-tilemap` | [`guide.md`](./godot-tilemap/guide.md) | Godot 4.7 tile maps with TileMapLayer and TileSet: atlas sources, data layers, terrain autotiling and set_cell or local_to_map at runtime. |
| `godot-ui-control` | [`guide.md`](./godot-ui-control/guide.md) | Godot 4.7 Control-node API for menus and HUDs: anchors, Containers, Theme and StyleBox, focus neighbours and stretch settings, with a headless layout check. |
