/** Bind one unskinned GLB mesh using artist-provided landmarks in mesh coordinates. */
import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { editBinary, publishGlb } from './glb-editor.mjs'
import { channels, glbLimit, parseCharacter, snapshot } from './glb-rig.mjs'

const vector = value => Array.isArray(value) && value.length === 3 &&
  value.every(number => Number.isFinite(number) && Math.abs(number) <= 1e6)
const subtract = (a, b) => a.map((value, lane) => value - b[lane])
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

function readLandmarks(buffer, nodes) {
  const { version, mesh, blendDistance, joints } = JSON.parse(buffer.toString('utf8'))
  assert.ok(version === 1 && typeof mesh === 'string' && mesh.trim() && mesh.length <= 128 &&
    Number.isFinite(blendDistance) && blendDistance >= 0.00001 && blendDistance <= 1e6 &&
    Array.isArray(joints) && joints.length >= 2 && joints.length <= 128, 'Expected version 1 mesh landmarks')
  const occupied = new Set(nodes.map(node => node.name))
  const indexes = new Map()
  const bones = joints.map((joint, index) => {
    const { name, parent, head, tail } = joint
    assert.ok(typeof name === 'string' && name.trim() && name.length <= 128 && !occupied.has(name) &&
      (index === 0 ? parent === null : indexes.has(parent)) && vector(head) && vector(tail),
    'Give each joint a unique name, finite coordinates and a parent listed earlier (root first)')
    occupied.add(name)
    indexes.set(name, index)
    const direction = subtract(tail, head)
    const lengthSquared = dot(direction, direction)
    assert.ok(lengthSquared >= 1e-10, 'Joint segment is too short: ' + name)
    return { name, parent: indexes.get(parent), head, direction, lengthSquared, neighbors: [] }
  })
  for (const [index, bone] of bones.entries()) {
    if (bone.parent === undefined) continue
    bone.neighbors.push(bone.parent)
    bones[bone.parent].neighbors.push(index)
  }
  return { mesh, blendDistance, bones }
}

function writeWeights(positions, bones, blendDistance) {
  const joints = Buffer.alloc(positions.count * 8)
  const weights = Buffer.alloc(positions.count * 16)
  const distances = new Float64Array(bones.length)
  let mixed = 0
  for (let row = 0; row < positions.count; row++) {
    const point = [positions.value(row, 0), positions.value(row, 1), positions.value(row, 2)]
    assert.ok(vector(point), 'The mesh contains an invalid position')
    let nearest = 0
    for (const [index, { head, direction, lengthSquared }] of bones.entries()) {
      const x = point[0] - head[0]
      const y = point[1] - head[1]
      const z = point[2] - head[2]
      const projected = (x * direction[0] + y * direction[1] + z * direction[2]) / lengthSquared
      const t = Math.min(1, Math.max(0, projected))
      distances[index] = Math.hypot(x - t * direction[0], y - t * direction[1], z - t * direction[2])
      if (distances[index] < distances[nearest]) nearest = index
    }
    const influences = [{ index: nearest, weight: 1 }]
    for (const index of bones[nearest].neighbors) {
      const proximity = 1 - (distances[index] - distances[nearest]) / blendDistance
      if (proximity > 0) influences.push({ index, weight: proximity ** 2 * (3 - 2 * proximity) })
    }
    const selected = influences.sort((a, b) => b.weight - a.weight).slice(0, 4)
    const total = selected.reduce((sum, influence) => sum + influence.weight, 0)
    if (selected.length > 1) mixed++
    for (const [lane, { index, weight }] of selected.entries()) {
      joints.writeUInt16LE(index, row * 8 + lane * 2)
      weights.writeFloatLE(weight / total, row * 16 + lane * 4)
    }
  }
  return { joints, weights, mixed }
}

function bind(character, landmarks) {
  const { doc } = character
  assert.ok(Array.isArray(doc.nodes) && doc.nodes.length <= 3968, 'Expected an inspectable GLB node hierarchy')
  const { mesh, blendDistance, bones } = readLandmarks(landmarks, doc.nodes)
  const matches = doc.nodes.filter(node => node.name === mesh)
  assert.equal(matches.length, 1, 'Expected one node with the mesh landmark name: ' + mesh)
  const node = matches[0]
  const model = doc.meshes?.[node.mesh]
  assert.ok(node.skin === undefined && Array.isArray(model?.primitives) && model.primitives.length > 0,
    'Select an unskinned mesh node')
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  for (const [key, expected] of Object.entries({
    matrix: identity, translation: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1],
  })) {
    assert.deepEqual(node[key] ?? expected, expected, 'Apply the selected mesh node transform before exporting')
  }
  const binary = editBinary(character)
  const cloned = { ...model, primitives: [] }
  let vertices = 0
  let mixed = 0
  for (const primitive of model.primitives) {
    const attributes = { ...primitive.attributes }
    assert.ok((primitive.mode ?? 4) === 4 && !primitive.extensions?.KHR_draco_mesh_compression &&
      !Object.keys(attributes).some(name => /^(?:JOINTS|WEIGHTS)_/u.test(name)),
    'Expected uncompressed triangle primitives without existing skin attributes')
    const position = doc.accessors?.[attributes.POSITION]
    assert.ok(!doc.bufferViews?.[position?.bufferView]?.extensions?.EXT_meshopt_compression,
      'Export uncompressed mesh positions')
    const positions = channels(character, attributes.POSITION, 'VEC3', [5126])
    vertices += positions.count
    assert.ok(vertices * bones.length <= 24_000_000 && character.body.length + vertices * 24 < glbLimit,
      'Mesh binding exceeds the configured size or processing budget')
    const result = writeWeights(positions, bones, blendDistance)
    mixed += result.mixed
    attributes.JOINTS_0 = binary.append('VEC4', 5123, positions.count, result.joints)
    attributes.WEIGHTS_0 = binary.append('VEC4', 5126, positions.count, result.weights)
    cloned.primitives.push({ ...primitive, attributes })
  }

  const offset = doc.nodes.length
  const matrices = Buffer.alloc(bones.length * 64)
  for (const [index, bone] of bones.entries()) {
    const translation = bone.parent === undefined ? bone.head : subtract(bone.head, bones[bone.parent].head)
    const joint = { name: bone.name, translation }
    const children = bone.neighbors.filter(child => child !== bone.parent)
    if (children.length) joint.children = children.map(child => offset + child)
    doc.nodes.push(joint)
    const inverse = [...identity]
    for (let lane = 0; lane < 3; lane++) inverse[12 + lane] = -bone.head[lane]
    for (const [lane, number] of inverse.entries()) matrices.writeFloatLE(number, index * 64 + lane * 4)
  }
  node.children = [...(node.children ?? []), offset]
  if (doc.nodes.some(other => other !== node && other.mesh === node.mesh)) {
    node.mesh = doc.meshes.push(cloned) - 1
  } else {
    doc.meshes[node.mesh] = cloned
  }
  const skins = doc.skins ??= []
  const inverseBindMatrices = binary.append('MAT4', 5126, bones.length, matrices)
  node.skin = skins.push({ skeleton: offset, joints: bones.map((_, index) => offset + index), inverseBindMatrices }) - 1
  return { bytes: binary.finish(), vertices, mixed, joints: bones.length }
}

try {
  const { values: { asset, landmarks, output } } = parseArgs({ options: {
    asset: { type: 'string' }, landmarks: { type: 'string' }, output: { type: 'string' },
  } })
  assert.ok(asset && landmarks && output, 'Provide --asset, --landmarks and --output.')
  const input = snapshot(false)
  const { bytes, ...statistics } = bind(parseCharacter(input.read(asset, glbLimit)), input.read(landmarks, 64 * 1024))
  publishGlb(output, bytes)
  console.log('GAME_STUDIO_BIND_OK ' + JSON.stringify({ output, ...statistics }))
} catch (error) {
  console.error('GAME_STUDIO_BIND_FAILED ' + error.message.split('\n')[0])
  process.exitCode = 1
}
