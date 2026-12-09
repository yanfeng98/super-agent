/** Transfer an approved attack animation between mapped, already-skinned GLB characters. */
import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { editBinary, publishGlb } from './glb-editor.mjs'
import { clipTrack, glbLimit, inspectClip, inspectSkin, parseCharacter, readRules, resolveRig, snapshot } from './glb-rig.mjs'

const identity = [0, 0, 0, 1]
const inverse = ([x, y, z, w]) => [-x, -y, -z, w]
function multiply([x, y, z, w], [a, b, c, d]) {
  return [w * a + x * d + y * c - z * b, w * b - x * c + y * d + z * a,
    w * c + x * b - y * a + z * d, w * d - x * a - y * b - z * c]
}
function unit(value, label) {
  assert.ok(Array.isArray(value) && value.length === 4 && value.every(Number.isFinite), 'Invalid quaternion for ' + label)
  const length = Math.hypot(...value)
  assert.ok(Math.abs(length - 1) <= 0.02, 'Non-unit quaternion for ' + label)
  return value.map(lane => lane / length)
}

function restTransforms({ doc }, { parents }) {
  const worlds = new Map()
  const base = { rotation: identity, scale: 1 }
  function local(id) {
    const node = doc.nodes[id]
    assert.ok(node.matrix === undefined, 'Export decomposed joint transforms before retargeting: ' + (node.name ?? id))
    const scale = node.scale ?? [1, 1, 1]
    assert.ok(Array.isArray(scale) && scale.length === 3 &&
      scale.every(value => Number.isFinite(value) && value > 0 && Math.abs(value / scale[0] - 1) < 0.0001),
    'Retargeting requires positive uniform scale in the joint hierarchy: ' + (node.name ?? id))
    return { rotation: unit(node.rotation ?? identity, node.name ?? id), scale: scale[0] }
  }
  function world(id) {
    const chain = []
    const visited = new Set()
    let cursor = id
    while (cursor !== undefined && !worlds.has(cursor)) {
      assert.ok(!visited.has(cursor), 'Cycle in the rest-pose hierarchy')
      visited.add(cursor)
      chain.push(cursor)
      cursor = parents.get(cursor)
    }
    let transform = worlds.get(cursor) ?? base
    for (const node of chain.reverse()) {
      const rest = local(node)
      transform = { rotation: multiply(transform.rotation, rest.rotation), scale: transform.scale * rest.scale }
      assert.ok(Number.isFinite(transform.scale) && transform.scale > 0, 'Invalid accumulated rest-pose scale')
      worlds.set(node, transform)
    }
    return transform
  }
  function translation(id) {
    assert.ok(doc.nodes[id].matrix === undefined, 'Export decomposed joint transforms before retargeting: ' + (doc.nodes[id].name ?? id))
    const position = doc.nodes[id].translation ?? [0, 0, 0]
    assert.ok(Array.isArray(position) && position.length === 3 && position.every(Number.isFinite),
      'Invalid rest-pose translation: ' + (doc.nodes[id].name ?? id))
    return position
  }
  return { local, world, translation, parent: id => world(parents.get(id)) }
}

function transfer(source, target, sourceRules, targetRules) {
  const from = resolveRig(source.doc, sourceRules)
  const to = resolveRig(target.doc, targetRules)
  inspectClip(source, from, sourceRules)
  const skin = inspectSkin(target, to)
  assert.ok(skin.mixed >= targetRules.minimum, 'Target elbow blend is below its contract minimum')
  assert.ok(Math.abs(sourceRules.contact - targetRules.contact) < 0.000001,
    'Use the original contact time when transferring this clip')
  const base = source.doc.animations.find(item => item.name === sourceRules.clip)
  const animations = target.doc.animations ??= []
  assert.ok(!animations.some(item => item.name === targetRules.clip), 'Choose a new clip name. The target already contains ' + targetRules.clip)
  const basis = unit(targetRules.sourceToTarget ?? identity, 'sourceToTarget')
  const sourceRest = restTransforms(source, from)
  const targetRest = restTransforms(target, to)
  const result = { name: targetRules.clip, channels: [], samplers: [] }
  const binary = editBinary(target)

  function appendTrack(role, path, fromNode, toNode, remap) {
    const { times, values, width, interpolation, cubic } = clipTrack(source, base, fromNode, path, role)
    const keys = Buffer.alloc(times.count * 4)
    const frames = Buffer.alloc(values.count * width * 4)
    for (let key = 0; key < times.count; key++) keys.writeFloatLE(times.value(key), key * 4)
    const lanes = Array.from({ length: width }, (_, lane) => lane)
    for (let row = 0; row < values.count; row++) {
      const frame = lanes.map(lane => values.value(row, lane))
      const mapped = remap(frame, cubic && row % 3 !== 1)
      for (const [lane, scalar] of mapped.entries()) frames.writeFloatLE(scalar, (row * width + lane) * 4)
    }
    const input = binary.append('SCALAR', 5126, times.count, keys, { min: [times.value(0)], max: [times.value(times.count - 1)] })
    const output = binary.append('VEC' + width, 5126, values.count, frames)
    const sampler = result.samplers.push({ input, output, interpolation }) - 1
    result.channels.push({ sampler, target: { node: toNode, path } })
  }

  for (const role of targetRules.rotationTracks) {
    assert.ok(sourceRules.rotationTracks.includes(role), 'The source contract does not supply rotation for ' + role)
    const fromNode = from.roles.get(role)
    const toNode = to.roles.get(role)
    // Conjugate the source bind-relative rotation into the target bone's rest basis.
    const axes = multiply(multiply(inverse(targetRest.world(toNode).rotation), basis), sourceRest.world(fromNode).rotation)
    const before = multiply(multiply(targetRest.local(toNode).rotation, axes), inverse(sourceRest.local(fromNode).rotation))
    const after = inverse(axes)
    appendTrack(role, 'rotation', fromNode, toNode, (frame, tangent) => {
      const rotated = multiply(multiply(before, frame), after)
      return tangent ? rotated : unit(rotated, role)
    })
  }

  for (const role of targetRules.translationTracks) {
    assert.ok(sourceRules.translationTracks.includes(role), 'The source contract does not supply translation for ' + role)
    const fromNode = from.roles.get(role)
    const toNode = to.roles.get(role)
    const fromParent = sourceRest.parent(fromNode)
    const toParent = targetRest.parent(toNode)
    const fromOffset = sourceRest.translation(fromNode)
    const toOffset = targetRest.translation(toNode)
    const axes = multiply(multiply(inverse(toParent.rotation), basis), fromParent.rotation)
    const undo = inverse(axes)
    const scale = fromParent.scale / toParent.scale * targetRules.translationScale
    assert.ok(Number.isFinite(scale) && scale > 0, 'Invalid translation scale for ' + role)
    appendTrack(role, 'translation', fromNode, toNode, (frame, tangent) => {
      // Translation keys use parent-space rest offsets. Tangents transform as vectors.
      const delta = tangent ? frame : frame.map((value, lane) => value - fromOffset[lane])
      const converted = multiply(multiply(axes, [...delta, 0]), undo).slice(0, 3)
      return converted.map((value, lane) => value * scale + (tangent ? 0 : toOffset[lane]))
    })
  }

  animations.push(result)
  const output = binary.finish()
  const reloaded = parseCharacter(output)
  inspectClip(reloaded, resolveRig(reloaded.doc, targetRules), targetRules)
  return { output, tracks: result.channels.length }
}

try {
  const { values } = parseArgs({ options: {
    source: { type: 'string' }, 'source-contract': { type: 'string' }, target: { type: 'string' },
    contract: { type: 'string' }, output: { type: 'string' },
  } })
  const { source, target, contract, output } = values
  assert.ok(source && values['source-contract'] && target && contract && output,
    'Provide --source, --source-contract, --target, --contract and --output.')
  const input = snapshot(false)
  const sourceRules = readRules(input.read(values['source-contract'], 32 * 1024))
  const targetRules = readRules(input.read(contract, 32 * 1024))
  const result = transfer(parseCharacter(input.read(source, glbLimit)), parseCharacter(input.read(target, glbLimit)), sourceRules, targetRules)
  publishGlb(output, result.output)
  console.log('GAME_STUDIO_RETARGET_OK ' + JSON.stringify({ output, clip: targetRules.clip, tracks: result.tracks, contact: targetRules.contact,
    ...(targetRules.translationTracks.length ? { translationTracks: targetRules.translationTracks } : {}) }))
} catch (error) {
  console.error('GAME_STUDIO_RETARGET_FAILED ' + error.message.split('\n')[0])
  process.exitCode = 1
}
