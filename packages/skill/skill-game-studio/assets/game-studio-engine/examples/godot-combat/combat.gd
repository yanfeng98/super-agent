extends Node3D

const ATTACK := &"studio_attack"
const CONTACT_TIME := 0.44
const RECOVERY_TIME := 1.0

var skeleton: Skeleton3D
var animation: AnimationPlayer
var arm: MeshInstance3D
var elapsed := 0.0
var hits := 0
var attacks := 0
var active := false
var target_material := StandardMaterial3D.new()
var status := Label.new()


func _ready() -> void:
	var key := InputEventKey.new()
	key.physical_keycode = KEY_SPACE
	InputMap.add_action(ATTACK)
	InputMap.action_add_event(ATTACK, key)
	build_scene()
	if "--verify-studio" in OS.get_cmdline_user_args():
		verify_combat.call_deferred()


func box(owner_node: Node3D, size: Vector3, center: Vector3, color: Color) -> MeshInstance3D:
	var item := MeshInstance3D.new()
	var shape := BoxMesh.new()
	shape.size = size
	item.mesh = shape
	item.position = center
	var material := StandardMaterial3D.new()
	material.albedo_color = color
	item.material_override = material
	owner_node.add_child(item)
	return item


func build_arm(teal: Color, sand: Color) -> MeshInstance3D:
	var lengths := [0.0, 0.29, 0.44, 0.59, 0.88]
	var widths := [0.105, 0.09, 0.075, 0.082, 0.067]
	var upper_weights := [1.0, 1.0, 0.5, 0.0, 0.0]
	var sides := 8
	var vertices := PackedVector3Array()
	var normals := PackedVector3Array()
	var colors := PackedColorArray()
	var binds := PackedInt32Array()
	var weights := PackedFloat32Array()
	var triangles := PackedInt32Array()
	for ring in lengths.size():
		var influence: float = upper_weights[ring]
		for side in sides:
			var angle := TAU * side / sides
			var normal := Vector3(cos(angle), 0.0, sin(angle))
			vertices.append(Vector3(0.0, -lengths[ring], 0.0) + normal * widths[ring])
			normals.append(normal)
			colors.append(sand.lerp(teal, influence))
			binds.append_array(PackedInt32Array([0, 1, 0, 0]))
			weights.append_array(PackedFloat32Array([influence, 1.0 - influence, 0.0, 0.0]))
			if ring + 1 < lengths.size():
				var current := ring * sides + side
				var next := ring * sides + (side + 1) % sides
				triangles.append_array(PackedInt32Array([current, next, current + sides, next, next + sides, current + sides]))
	var last := vertices.size() - sides
	for side in range(1, sides - 1):
		triangles.append_array(PackedInt32Array([0, side, side + 1, last, last + side + 1, last + side]))

	var arrays := []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = vertices
	arrays[Mesh.ARRAY_NORMAL] = normals
	arrays[Mesh.ARRAY_COLOR] = colors
	arrays[Mesh.ARRAY_BONES] = binds
	arrays[Mesh.ARRAY_WEIGHTS] = weights
	arrays[Mesh.ARRAY_INDEX] = triangles
	var surface := ArrayMesh.new()
	surface.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	var material := StandardMaterial3D.new()
	material.vertex_color_use_as_albedo = true
	material.cull_mode = BaseMaterial3D.CULL_DISABLED
	var instance := MeshInstance3D.new()
	instance.mesh = surface
	instance.skin = skeleton.create_skin_from_rest_transforms()
	instance.skeleton = NodePath("..")
	instance.material_override = material
	skeleton.add_child(instance)
	return instance


func build_scene() -> void:
	var teal := Color("#55ae99")
	var sand := Color("#e8bf8d")
	box(self, Vector3(7.0, 0.1, 5.0), Vector3(0.0, -0.06, 0.0), Color("#355655"))
	box(self, Vector3(0.55, 0.60, 0.35), Vector3(0.0, 1.22, 0.0), teal)
	box(self, Vector3(0.32, 0.34, 0.31), Vector3(0.0, 1.75, 0.0), sand)
	for x in [-0.15, 0.15]:
		box(self, Vector3(0.20, 0.88, 0.27), Vector3(x, 0.44, 0.0), Color("#4d738c"))
	box(self, Vector3(0.17, 0.61, 0.17), Vector3(-0.35, 1.14, 0.0), teal)
	var target := box(self, Vector3(0.20, 1.48, 0.24), Vector3(1.30, 0.74, 0.0), Color("#d48438"))
	target_material.albedo_color = Color("#d48438")
	target_material.emission = Color("#e8721d")
	target.material_override = target_material

	skeleton = Skeleton3D.new()
	skeleton.name = "Skeleton3D"
	skeleton.position = Vector3(0.33, 1.46, 0.0)
	add_child(skeleton)
	var shoulder := skeleton.add_bone("shoulder")
	var forearm := skeleton.add_bone("forearm")
	skeleton.set_bone_parent(forearm, shoulder)
	skeleton.set_bone_rest(forearm, Transform3D(Basis.IDENTITY, Vector3(0.0, -0.44, 0.0)))
	skeleton.reset_bone_poses()
	arm = build_arm(teal, sand)
	skeleton.set_bone_pose_rotation(shoulder, Quaternion(Vector3.BACK, 0.12))
	skeleton.set_bone_pose_rotation(forearm, Quaternion(Vector3.BACK, 0.08))

	animation = AnimationPlayer.new()
	animation.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
	add_child(animation)
	var clip := Animation.new()
	clip.length = RECOVERY_TIME
	add_rotation_track(clip, "shoulder", [0.12, -0.53, 1.55, 1.38, 0.12])
	add_rotation_track(clip, "forearm", [0.08, 0.55, 0.01, 0.24, 0.08])
	var library := AnimationLibrary.new()
	library.add_animation(&"attack", clip)
	animation.add_animation_library(&"", library)

	var camera := Camera3D.new()
	camera.position = Vector3(1.7, 2.0, 5.1)
	add_child(camera)
	camera.look_at(Vector3(0.38, 1.0, 0.0))
	camera.current = true
	var light := DirectionalLight3D.new()
	light.rotation_degrees = Vector3(-28, 24, 0)
	light.light_energy = 1.5
	add_child(light)
	var overlay := CanvasLayer.new()
	add_child(overlay)
	status.position = Vector2(20, 20)
	overlay.add_child(status)
	show_status()


func add_rotation_track(clip: Animation, bone_name: String, angles: Array) -> void:
	var track := clip.add_track(Animation.TYPE_ROTATION_3D)
	clip.track_set_path(track, NodePath("Skeleton3D:" + bone_name))
	var times := [0.0, 0.20, CONTACT_TIME, 0.64, RECOVERY_TIME]
	for index in times.size():
		clip.rotation_track_insert_key(track, times[index], Quaternion(Vector3.BACK, angles[index]))


func _unhandled_input(event: InputEvent) -> void:
	if event.is_action_pressed(ATTACK) and not active:
		active = true
		elapsed = 0.0
		attacks += 1
		animation.play(&"attack")
		animation.advance(0)
		show_status()


func _process(delta: float) -> void:
	if active:
		advance_attack(delta)


func advance_attack(delta: float) -> void:
	var previous := elapsed
	elapsed = minf(elapsed + delta, RECOVERY_TIME)
	animation.advance(elapsed - previous)
	if previous < CONTACT_TIME and elapsed >= CONTACT_TIME:
		hits += 1
		target_material.emission_enabled = true
	if elapsed >= RECOVERY_TIME:
		active = false
		target_material.emission_enabled = false
	show_status()


func show_status() -> void:
	var phase := "Idle"
	if active:
		phase = "Anticipation" if elapsed < CONTACT_TIME else "Recovery"
	status.text = "Space to attack | %s | Hits: %d" % [phase, hits]


func require(condition: bool, failure: String) -> bool:
	if condition:
		return true
	push_error(failure)
	get_tree().quit(1)
	return false


# Compute the blended point from the native skeleton and bind matrices. The
# headless renderer cannot read back GPU-baked skin vertices.
func sample_skin_vertex(arrays: Array, vertex_id: int) -> Vector3:
	var point: Vector3 = arrays[Mesh.ARRAY_VERTEX][vertex_id]
	var transformed := Vector3.ZERO
	for influence in 4:
		var weight: float = arrays[Mesh.ARRAY_WEIGHTS][vertex_id * 4 + influence]
		var bind: int = arrays[Mesh.ARRAY_BONES][vertex_id * 4 + influence]
		if weight > 0.0:
			var pose := skeleton.get_bone_global_pose(bind)
			transformed += (pose * (arm.skin.get_bind_pose(bind) * point)) * weight
	return transformed


func verify_combat() -> void:
	if not require(arm.get_skin_reference() != null and arm.skin.get_bind_count() == 2, "Expected two registered mesh skin binds"):
		return
	var weights: PackedFloat32Array = arm.mesh.surface_get_arrays(0)[Mesh.ARRAY_WEIGHTS]
	if not require(weights.size() == 160 and is_equal_approx(weights[64], 0.5) and is_equal_approx(weights[65], 0.5), "The elbow does not share both bone weights"):
		return
	var input := InputEventAction.new()
	input.action = ATTACK
	input.pressed = true
	var resting_pose := skeleton.get_bone_pose_rotation(0)
	var skin_arrays := arm.mesh.surface_get_arrays(0)
	var resting_elbow := sample_skin_vertex(skin_arrays, 16)
	var resting_tip := sample_skin_vertex(skin_arrays, 39)
	_unhandled_input(input)
	advance_attack(0.20)
	if not require(resting_elbow.distance_to(sample_skin_vertex(skin_arrays, 16)) > 0.10 and resting_tip.distance_to(sample_skin_vertex(skin_arrays, 39)) > 0.10, "The weighted mesh did not follow the animated bones"):
		return
	if not require(active and hits == 0 and not resting_pose.is_equal_approx(skeleton.get_bone_pose_rotation(0)), "Anticipation did not move the shoulder without a hit"):
		return
	_unhandled_input(input)
	advance_attack(0.23)
	if not require(hits == 0, "Contact fired before the 0.44s contact frame"):
		return
	advance_attack(0.02)
	if not require(attacks == 1 and hits == 1 and target_material.emission_enabled, "Contact did not emit exactly one hit"):
		return
	advance_attack(0.55)
	if not require(not active and resting_pose.is_equal_approx(skeleton.get_bone_pose_rotation(0)), "Recovery did not restore the resting pose"):
		return
	if not require(resting_tip.distance_to(sample_skin_vertex(skin_arrays, 39)) < 0.01, "Recovery did not restore the weighted mesh"):
		return
	_unhandled_input(input)
	advance_attack(1.0)
	if not require(hits == 2 and not active and attacks == 2, "A second attack did not complete"):
		return
	print("GAME_STUDIO_GODOT_OK bones=%d attacks=%d hits=%d" % [skeleton.get_bone_count(), attacks, hits])
	get_tree().quit()
