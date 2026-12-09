import * as THREE from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const scene = new THREE.Scene()
scene.background = new THREE.Color('#172a29')
const camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 0.1, 50)
const renderer = new THREE.WebGLRenderer({ antialias: true })
document.body.append(renderer.domElement)
function resize() {
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
}
addEventListener('resize', resize)
resize()

const key = new THREE.DirectionalLight('#fff1be', 2.6)
key.position.set(4, 7, 3)
scene.add(key, new THREE.HemisphereLight('#fff5dc', '#5b8788', 2))
const stage = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 0.16, 64), new THREE.MeshStandardMaterial({ color: '#355655' }))
stage.position.y = -0.09
scene.add(stage)
const markerMaterial = new THREE.MeshStandardMaterial({ color: '#e1a356' })
const marker = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 1.45, 24), markerMaterial)
marker.position.set(1.19, 0.73, 0)
scene.add(marker)

const thighLength = 0.46
const shinLength = 0.45
const soleHeight = -0.78

function legPose(x, y) {
  const cosine = (x * x + y * y - thighLength ** 2 - shinLength ** 2) / (2 * thighLength * shinLength)
  const shin = -Math.acos(THREE.MathUtils.clamp(cosine, -1, 1))
  const thigh = Math.atan2(x, -y) - Math.atan2(shinLength * Math.sin(shin), thighLength + shinLength * Math.cos(shin))
  return [thigh, shin]
}

// Rigid armor parts keep their silhouette. The elbow sleeve blends the upper and lower arm.
function createRig(stepped = false) {
  const shapes = []
  const bones = []
  function weightedGeometry(geometry, bone, color, parent = bone) {
    bone.updateWorldMatrix(true, false)
    const positions = geometry.attributes.position
    const indices = new Uint16Array(positions.count * 4)
    const weights = new Float32Array(positions.count * 4)
    const colors = new Float32Array(positions.count * 3)
    const tint = new THREE.Color(color)
    const joint = bones.indexOf(bone)
    const neighbor = bones.indexOf(parent)
    for (let i = 0; i < positions.count; i++) {
      const weight = parent === bone ? 1 : THREE.MathUtils.smootherstep(-positions.getY(i), -0.12, 0.12)
      indices[i * 4] = joint
      indices[i * 4 + 1] = neighbor
      weights[i * 4] = weight
      weights[i * 4 + 1] = 1 - weight
      tint.toArray(colors, i * 3)
    }
    geometry.applyMatrix4(bone.matrixWorld)
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(indices, 4))
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4))
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    shapes.push(geometry)
  }

  function segment(name, parent, joint, center, size, color) {
    const bone = new THREE.Bone()
    bone.name = name
    bone.position.set(...joint)
    if (parent) parent.add(bone)
    bones.push(bone)
    weightedGeometry(new THREE.BoxGeometry(...size).translate(...center), bone, color)
    return bone
  }

  const root = segment('hips', null, [0, 0.9, 0], [0, 0, 0], [0.46, 0.28, 0.34], '#496c8a')
  const chest = segment('chest', root, [0, 0.21, 0], [0, 0.25, 0], [0.54, 0.61, 0.34], '#51aa98')
  segment('head', chest, [0, 0.69, 0], [0, 0.02, 0], [0.32, 0.35, 0.32], '#e8bf8d')
  const shoulder = segment('shoulder', chest, [0.29, 0.44, 0], [0, -0.21, 0], [0.18, 0.43, 0.20], '#51aa98')
  const forearm = segment('forearm', shoulder, [0, -0.42, 0], [0, -0.18, 0], [0.15, 0.38, 0.16], '#e8bf8d')
  weightedGeometry(new THREE.CylinderGeometry(0.106, 0.091, 0.24, 12, 8), forearm, '#3f796e', shoulder)
  segment('leftArm', chest, [-0.29, 0.43, 0], [0, -0.33, 0], [0.17, 0.68, 0.18], '#51aa98')
  const articulatedLegs = []
  for (const [name, x, z] of [['left', -0.13, 0.12], ['right', 0.13, -0.12]]) {
    if (stepped) {
      const thigh = segment(name + 'Leg', root, [x, -0.13, z], [0, -thighLength / 2, 0],
        [0.19, thighLength + 0.035, 0.24], '#496c8a')
      const shin = segment(name + 'Shin', thigh, [0, -thighLength, 0], [0, -shinLength / 2, 0],
        [0.17, shinLength + 0.025, 0.22], '#496c8a')
      articulatedLegs.push([thigh, shin])
    } else {
      segment(name + 'Leg', root, [x, -0.13, z], [0, -0.39, 0], [0.19, 0.78, 0.24], '#496c8a')
    }
  }

  const geometry = mergeGeometries(shapes)
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }))
  mesh.add(root)
  mesh.bind(new THREE.Skeleton(bones))
  const [thighAngle, shinAngle] = legPose(0, soleHeight)
  for (const [thigh, shin] of articulatedLegs) {
    thigh.rotation.z = thighAngle
    shin.rotation.z = shinAngle
  }
  shoulder.rotation.z = 0.14
  forearm.rotation.z = 0.12
  mesh.frustumCulled = false
  return mesh
}

// Sample eased joint tracks before GLB export so the curve survives round-tripping.
function sampleTrack(keys, encode) {
  const times = []
  const values = []
  for (let frame = 0; frame <= 120; frame++) {
    const time = frame / 120
    const endIndex = keys.findIndex(([at]) => at >= time)
    const [end, ...target] = keys[endIndex]
    const [start, ...from] = keys[Math.max(0, endIndex - 1)]
    const ratio = start === end ? 1 : THREE.MathUtils.smoothstep(time, start, end)
    const frameValues = from.map((value, axis) => THREE.MathUtils.lerp(value, target[axis], ratio))
    times.push(time)
    values.push(...encode(frameValues))
  }
  return [times, values]
}
function rotationTrack(bone, keys) {
  const sampled = sampleTrack(keys, angles => new THREE.Quaternion().setFromEuler(new THREE.Euler(...angles)).toArray())
  return new THREE.QuaternionKeyframeTrack(bone + '.quaternion', ...sampled)
}
function positionTrack(bone, keys) {
  return new THREE.VectorKeyframeTrack(bone + '.position', ...sampleTrack(keys, frame => frame))
}
const attack = new THREE.AnimationClip('attack', 1, [
  rotationTrack('chest', [[0, 0, 0, 0], [0.16, 0, -0.34, 0.07], [0.42, 0, 0.16, -0.12], [0.61, 0, 0.11, -0.08], [1, 0, 0, 0]]),
  rotationTrack('head', [[0, 0, 0, 0], [0.18, 0, 0.25, -0.04], [0.47, 0, -0.12, 0.06], [1, 0, 0, 0]]),
  rotationTrack('shoulder', [[0, 0, 0, 0.14], [0.21, 0.31, 0, -0.52], [0.44, 0, 0, 1.45], [0.61, 0.03, 0, 1.18], [1, 0, 0, 0.14]]),
  rotationTrack('forearm', [[0, 0, 0, 0.12], [0.25, 0.11, 0, 0.64], [0.45, 0, 0, 0.06], [0.63, 0, 0, 0.25], [1, 0, 0, 0.12]]),
  rotationTrack('leftArm', [[0, 0, 0, 0], [0.17, 0.12, 0, 0.22], [0.46, -0.11, 0, -0.16], [1, 0, 0, 0]]),
])
const query = new URLSearchParams(location.search)
const imported = query.has('asset')
const steppedExport = query.has('step-export') && !imported
let profile
let binary
if (imported) {
  document.querySelector('h1').textContent = 'Character attack preview'
  const [model, contract] = await Promise.all([fetch('./scene/character.glb'), fetch('./scene/rig.json')])
  if (!model.ok || !contract.ok) throw new Error('The reviewed GLB and its contract must be served together.')
  profile = await contract.json()
  binary = await model.arrayBuffer()
} else {
  const fixture = new THREE.Group()
  const mesh = createRig(steppedExport)
  fixture.add(mesh)
  let clip = attack
  if (steppedExport) {
    const path = [[0, 0, 0], [0.22, -0.09, 0.08], [0.44, 0.42, 0], [0.62, 0.4, 0], [1, 0.22, 0]]
    const hips = mesh.skeleton.getBoneByName('hips').position
    const advanceHips = positionTrack('hips', path.map(([time, amount]) => [time, hips.x + amount, hips.y, hips.z]))
    const legs = ['left', 'right'].flatMap(side => ['Leg', 'Shin'].map((part, index) => {
      const [times, values] = sampleTrack(path, ([amount, lift]) => {
        const lead = side === 'right'
        const [thigh, shin] = legPose(amount * (lead ? 0.15 : -1), soleHeight + (lead ? lift : 0))
        const angle = index === 0 ? thigh : shin
        return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), angle).toArray()
      })
      return new THREE.QuaternionKeyframeTrack(side + part + '.quaternion', times, values)
    }))
    clip = new THREE.AnimationClip('step-attack', 1, [...attack.tracks, advanceHips, ...legs])
  }
  binary = await new GLTFExporter().parseAsync(fixture, { binary: true, animations: [clip] })
}

const viewOptions = profile?.preview ?? {}
function vector(value, fallback, name) {
  const selected = value ?? fallback
  if (!Array.isArray(selected) || selected.length !== 3 || !selected.every(Number.isFinite)) throw new Error('Invalid preview vector ' + name)
  return new THREE.Vector3(...selected)
}
function number(value, fallback, low, high, name) {
  const selected = value ?? fallback
  if (!Number.isFinite(selected) || selected < low || selected > high) throw new Error('Invalid preview value ' + name)
  return selected
}
const palmOffset = vector(viewOptions.palmOffset, [0, -0.38, 0], 'palmOffset')
const recoveryBlend = imported ? number(viewOptions.recoveryBlend, 0.18, 0.04, 1, 'recoveryBlend') : 0
marker.position.copy(vector(viewOptions.target, [1.19, 0.73, 0], 'target'))
const authoredModel = new THREE.Group()
authoredModel.position.copy(vector(viewOptions.translation, [0, 0, 0], 'translation'))
authoredModel.scale.setScalar(number(viewOptions.scale, 1, 0.001, 100, 'scale'))
authoredModel.rotation.y = number(viewOptions.yaw, 0, -Math.PI * 2, Math.PI * 2, 'yaw')
const loaded = await new GLTFLoader().parseAsync(binary, '')
authoredModel.add(loaded.scene)
scene.add(authoredModel)
authoredModel.updateWorldMatrix(true, true)
const names = profile?.joints ?? { upperArm: 'shoulder', forearm: 'forearm' }
const rigs = []
loaded.scene.traverse(node => {
  if (node.isSkinnedMesh && Object.values(names).every(name => node.skeleton.bones.some(bone => bone.name === name))) rigs.push(node)
})
if (!rigs.length) throw new Error('The GLB did not load the mapped skinned mesh')
const mixer = new THREE.AnimationMixer(loaded.scene)
const clip = loaded.animations.find(item => item.name === (profile?.clip ?? (steppedExport ? 'step-attack' : 'attack')))
if (!clip) throw new Error('The named attack clip did not load')
const action = mixer.clipAction(clip)
action.setLoop(THREE.LoopOnce, 1)
action.clampWhenFinished = true
const shoulder = rigs[0].skeleton.bones.find(bone => bone.name === names.upperArm)
const forearm = rigs[0].skeleton.bones.find(bone => bone.name === names.forearm)
const movingRoles = profile?.translationTracks ?? []
if (!Array.isArray(movingRoles) || new Set(movingRoles).size !== movingRoles.length ||
  !movingRoles.every(role => typeof role === 'string' && Object.hasOwn(names, role))) throw new Error('Invalid preview translation roles')
const mappedBone = role => rigs[0].skeleton.bones.find(bone => bone.name === names[role])
const movingJoints = new Map(movingRoles.map(role => [role, mappedBone(role)]))
const expectedDisplacements = viewOptions.contactDisplacements ?? {}
if (typeof expectedDisplacements !== 'object' || !expectedDisplacements || Array.isArray(expectedDisplacements) ||
  !Object.keys(expectedDisplacements).every(role => movingJoints.has(role))) throw new Error('Expected contact displacement for a mapped translation role')
const displacementTolerance = number(viewOptions.displacementTolerance, 0.02, 0.001, 1, 'displacementTolerance')
const reviewedDisplacements = Object.fromEntries(Object.entries(expectedDisplacements).map(([role, value]) =>
  [role, vector(value, undefined, 'contactDisplacements.' + role).toArray()]))
const restingPositions = new Map([...movingJoints].map(([role, joint]) => [role, joint.getWorldPosition(new THREE.Vector3())]))
const displacement = () => Object.fromEntries([...movingJoints].map(([role, joint]) =>
  [role, joint.getWorldPosition(new THREE.Vector3()).sub(restingPositions.get(role)).toArray()]))
const planted = viewOptions.plantedFeet ?? {}
if (typeof planted !== 'object' || !planted || Array.isArray(planted) ||
  !Object.keys(planted).every(role => Object.hasOwn(names, role))) throw new Error('Expected planted feet to use mapped joint roles')
const supportFeet = Object.fromEntries(Object.entries(planted).map(([role, spec]) => {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw new Error('Invalid planted foot ' + role)
  return [role, {
    bone: mappedBone(role),
    offset: vector(spec.offset, undefined, 'plantedFeet.' + role),
    maxDrift: number(spec.maxDrift, 0.02, 0.001, 0.5, 'plantedFeet.' + role),
  }]
}))
function supportPositions() {
  return Object.fromEntries(Object.entries(supportFeet).map(([role, foot]) => [role, foot.bone.localToWorld(foot.offset.clone()).toArray()]))
}
let contactSupport
let contactDisplacements
const feet = imported ? [] : ['leftLeg', 'rightLeg'].map(name => loaded.scene.getObjectByName(name))
let mixedVertices = 0
let normalizedWeights = true
let sleeve
let closest = Infinity
for (const rig of rigs) {
  const weights = rig.geometry.getAttribute('skinWeight')
  const indices = rig.geometry.getAttribute('skinIndex')
  for (let i = 0; i < weights.count; i++) {
    const values = [weights.getX(i), weights.getY(i), weights.getZ(i), weights.getW(i)]
    const joints = [indices.getX(i), indices.getY(i), indices.getZ(i), indices.getW(i)]
    if (Math.abs(values.reduce((sum, weight) => sum + weight, 0) - 1) > 0.015) normalizedWeights = false
    const upper = joints.indexOf(rig.skeleton.bones.indexOf(shoulder))
    const lower = joints.indexOf(rig.skeleton.bones.indexOf(forearm))
    if (upper >= 0 && lower >= 0 && values[upper] > 0 && values[lower] > 0) {
      mixedVertices++
      const balance = Math.abs(values[upper] - values[lower])
      if (balance < closest) {
        sleeve = { rig, i }
        closest = balance
      }
    }
  }
}
const palm = () => forearm.localToWorld(palmOffset.clone())
const sleevePosition = () => sleeve ? sleeve.rig.localToWorld(sleeve.rig.getVertexPosition(sleeve.i, new THREE.Vector3())).toArray() : null
const rest = shoulder.quaternion.clone()
const status = document.querySelector('#status')
const clock = new THREE.Timer()
clock.connect(document)
let phase = 'idle'
let elapsed = 0
let hits = 0
let view = 0
const impact = 0.44
const contact = profile?.contact ?? impact
if (!Number.isFinite(contact) || contact <= 0 || contact >= clip.duration) throw new Error('Contact is outside the attack clip')
const reachRadius = number(viewOptions.reach, 0.32, 0.01, 4, 'reach')
const reachHeight = number(viewOptions.verticalReach, 0.83, 0.01, 4, 'verticalReach')
const focus = new THREE.Vector3(0.38, 1, 0)
let cameraScale = 1
if (imported) {
  const model = new THREE.Box3().setFromObject(authoredModel)
  if (!model.isEmpty()) {
    model.getCenter(focus)
    cameraScale = THREE.MathUtils.clamp(model.getSize(new THREE.Vector3()).y / 1.8, 0.45, 4)
  }
}
const events = []
function updateStatus() {
  status.textContent = phase + ' · hits ' + hits
}
function setView() {
  camera.position.set(...(view ? [4.72, 1.1, 1.4] : [1.12, 1.2, 5.2])).multiplyScalar(cameraScale).add(focus)
  camera.lookAt(focus)
}
setView()
updateStatus()

function startAttack() {
  if (phase !== 'idle') return
  phase = 'anticipation'
  elapsed = 0
  contactDisplacements = undefined
  contactSupport = undefined
  events.push({ type: 'start' })
  action.reset().setEffectiveWeight(1).play()
  mixer.update(0)
  updateStatus()
}
function advance(delta) {
  if (phase !== 'idle') {
    const previous = elapsed
    elapsed += delta
    if (previous < contact && elapsed >= contact) {
      mixer.update(contact - previous)
      const hand = palm()
      if (movingJoints.size) contactDisplacements = displacement()
      if (Object.keys(supportFeet).length) contactSupport = supportPositions()
      const distance = Math.hypot(hand.x - marker.position.x, hand.z - marker.position.z)
      const reach = (imported ? distance <= reachRadius && Math.abs(hand.y - marker.position.y) <= reachHeight
        : distance <= 0.32 && Math.abs(hand.y - marker.position.y) <= 0.83)
      phase = 'recovery'
      if (reach) {
        hits++
        markerMaterial.emissive.setHex(0xb54c19)
      }
      events.push({ type: reach ? 'hit' : 'miss', time: contact })
      mixer.update(elapsed - contact)
    } else {
      mixer.update(delta)
    }
    if (imported && elapsed >= clip.duration) {
      action.setEffectiveWeight(1 - THREE.MathUtils.smoothstep(elapsed, clip.duration, clip.duration + recoveryBlend))
      mixer.update(0)
    }
    if (elapsed >= clip.duration + recoveryBlend) {
      if (imported) action.stop()
      phase = 'idle'
      events.push({ type: 'complete' })
      markerMaterial.emissive.setHex(0)
    }
    updateStatus()
  }
  renderer.render(scene, camera)
}
addEventListener('keydown', event => {
  if (event.repeat) return
  if (event.code === 'Space') {
    event.preventDefault()
    startAttack()
  }
  if (event.code === 'KeyV') {
    view = 1 - view
    setView()
    renderer.render(scene, camera)
  }
})
const manual = query.has('manual')
if (manual) {
  window.fixtureState = () => ({
    phase, hits, events: structuredClone(events), angle: shoulder.quaternion.z,
    joints: rigs[0].skeleton.bones.length, clip: action.getClip().name, bytes: binary.byteLength,
    mixedVertices, normalizedWeights, sleeve: sleevePosition(), palm: palm().toArray(),
    tracks: action.getClip().tracks.length, imported, contact, duration: clip.duration, recoveryBlend,
    shoulderMotion: shoulder.quaternion.angleTo(rest), target: marker.position.toArray(),
    displacement: displacement(), contactDisplacements, reviewedDisplacements, displacementTolerance,
    supportPositions: supportPositions(), contactSupport, maxFootDrift: Object.fromEntries(Object.entries(supportFeet)
      .map(([role, foot]) => [role, foot.maxDrift])),
    feet: feet.map(bone => bone.localToWorld(new THREE.Vector3(0, -0.78, 0)).toArray()),
  })
  window.fixtureGlb = () => {
    const bytes = new Uint8Array(binary)
    let text = ''
    for (let offset = 0; offset < bytes.length; offset += 32768) {
      text += String.fromCharCode(...bytes.subarray(offset, offset + 32768))
    }
    return btoa(text)
  }
  window.advanceFixture = advance
  window.moveFixtureTarget = (x, z) => { marker.position.x = x; marker.position.z = z }
}
renderer.setAnimationLoop(timestamp => {
  clock.update(timestamp)
  if (!manual) advance(clock.getDelta())
})
renderer.render(scene, camera)
