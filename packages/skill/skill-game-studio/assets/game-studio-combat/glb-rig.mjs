/** Shared GLB input and mapped arm rig validation. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

export const glbLimit = 32 * 1024 * 1024
const positiveIndex = n => Number.isSafeInteger(n) && n >= 0
const component = new Map([
  [5121, { bytes: 1, denominator: 255, read: (buffer, offset) => buffer.readUInt8(offset) }],
  [5123, { bytes: 2, denominator: 65535, read: (buffer, offset) => buffer.readUInt16LE(offset) }],
  [5126, { bytes: 4, denominator: 1, read: (buffer, offset) => buffer.readFloatLE(offset) }],
])
const widths = new Map([['SCALAR', 1], ['VEC3', 3], ['VEC4', 4], ['MAT4', 16]])

export function snapshot(committed) {
  const root = realpathSync('.')
  const git = (...args) => execFileSync('git', args, { cwd: root, maxBuffer: glbLimit + 1024, stdio: ['ignore', 'pipe', 'pipe'] })
  const head = committed ? git('rev-parse', '--verify', 'HEAD').toString().trim() : undefined
  const expected = process.env.DSH_SUPERAGENT_CHECK_HEAD
  if (committed && expected !== undefined) assert.equal(head, expected, 'The selected Ticket revision changed')
  const prefix = committed ? git('rev-parse', '--show-prefix').toString().trimEnd() : ''
  return {
    head,
    read(file, limit) {
      assert.ok(typeof file === 'string' && !isAbsolute(file) &&
        file.split('/').every(part => part && part !== '.' && part !== '..' && !/[:\\\p{Cc}]/u.test(part)),
      'Expected a regular workspace-relative path')
      if (head) {
        assert.match(git('ls-tree', head, '--', file).toString(), /^100(?:644|755) blob /u, 'Missing committed input ' + file)
        const object = head + ':' + prefix + file
        const size = Number(git('cat-file', '-s', object).toString())
        assert.ok(Number.isSafeInteger(size) && size <= limit, 'Input exceeds the audit size budget: ' + file)
        return git('cat-file', 'blob', object)
      }
      const path = join(root, file)
      const info = lstatSync(path)
      assert.ok(info.isFile() && realpathSync(path) === path && info.size <= limit, 'Invalid audit input ' + file)
      return readFileSync(path)
    },
  }
}

export function parseCharacter(buffer) {
  assert.ok(buffer.length >= 28 && buffer.readUInt32LE(0) === 0x46546c67 &&
    buffer.readUInt32LE(4) === 2 && buffer.readUInt32LE(8) === buffer.length, 'Expected a valid glTF 2.0 GLB')
  const jsonSize = buffer.readUInt32LE(12)
  assert.ok(buffer.readUInt32LE(16) === 0x4e4f534a && jsonSize % 4 === 0 && 28 + jsonSize <= buffer.length, 'Invalid GLB JSON chunk')
  const doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(20, 20 + jsonSize)))
  const bin = 20 + jsonSize
  assert.ok(buffer.readUInt32LE(bin + 4) === 0x004e4942 &&
    buffer.readUInt32LE(bin) + bin + 8 === buffer.length, 'Expected one embedded GLB binary chunk')
  const body = buffer.subarray(bin + 8)
  assert.ok(doc?.asset?.version === '2.0' && doc.buffers?.length === 1 && doc.buffers[0].uri === undefined &&
    positiveIndex(doc.buffers[0].byteLength) && body.length >= doc.buffers[0].byteLength &&
    body.length <= doc.buffers[0].byteLength + 3, 'Expected one embedded glTF buffer')
  return { doc, body: body.subarray(0, doc.buffers[0].byteLength) }
}

export function channels({ doc, body }, index, type, permitted) {
  const a = doc.accessors?.[index]
  const view = doc.bufferViews?.[a?.bufferView]
  const kind = component.get(a?.componentType)
  const lanes = widths.get(type)
  const element = kind?.bytes * lanes
  assert.ok(a && view && !a.sparse && a.type === type && permitted.includes(a.componentType) &&
    positiveIndex(a.count) && a.count > 0 && view.buffer === 0, 'Unreadable or unsupported accessor ' + index)
  const viewStart = view.byteOffset ?? 0
  const accessorStart = a.byteOffset ?? 0
  const stride = view.byteStride ?? element
  assert.ok([viewStart, accessorStart, view.byteLength, stride].every(positiveIndex) &&
    stride >= element && stride % kind.bytes === 0 &&
    viewStart + view.byteLength <= body.length && (viewStart + accessorStart) % kind.bytes === 0 &&
    accessorStart + (a.count - 1) * stride + element <= view.byteLength,
  'Accessor exceeds its GLB buffer view: ' + index)
  return {
    count: a.count,
    code: a.componentType,
    normalized: a.normalized === true,
    value(row, lane = 0) {
      const number = kind.read(body, viewStart + accessorStart + row * stride + lane * kind.bytes)
      return a.normalized ? number / kind.denominator : number
    },
  }
}

export function readRules(buffer) {
  const rules = JSON.parse(buffer.toString('utf8'))
  const joints = rules?.joints
  assert.ok(rules?.version === 1 && typeof rules.clip === 'string' && rules.clip.trim() &&
    rules.clip.length <= 128 && typeof rules.contact === 'number' && Number.isFinite(rules.contact) && rules.contact > 0 &&
    joints && typeof joints === 'object' && !Array.isArray(joints), 'Expected a version 1 GLB attack contract')
  const roles = Object.keys(joints)
  assert.ok(['root', 'torso', 'upperArm', 'forearm'].every(role => Object.hasOwn(joints, role)) &&
    roles.length <= 24 && roles.every(role => /^[a-z][A-Za-z0-9]{0,31}$/u.test(role) &&
      typeof joints[role] === 'string' && joints[role].trim() && joints[role].length <= 128) &&
    new Set(Object.values(joints)).size === roles.length, 'Joint roles must name distinct bones, including root, torso, upperArm and forearm')
  assert.ok(Array.isArray(rules.rotationTracks) && rules.rotationTracks.length > 0 &&
    new Set(rules.rotationTracks).size === rules.rotationTracks.length && rules.rotationTracks.every(role => roles.includes(role)) &&
    rules.rotationTracks.includes('upperArm') && rules.rotationTracks.includes('forearm'), 'Map attack rotation channels for both arm joints')
  const translationTracks = rules.translationTracks ?? []
  assert.ok(Array.isArray(translationTracks) && new Set(translationTracks).size === translationTracks.length &&
    translationTracks.every(role => roles.includes(role)), 'Map distinct translation tracks to the contract joint roles')
  const translationScale = rules.translationScale ?? 1
  assert.ok(Number.isFinite(translationScale) && translationScale > 0 && translationScale <= 100,
    'Expected a positive translationScale of at most 100')
  const minimum = rules.minMixedVertices ?? 1
  assert.ok(Number.isSafeInteger(minimum) && minimum >= 0, 'Invalid minimum blended vertex count')
  return { ...rules, minimum, translationTracks, translationScale }
}

export function resolveRig(doc, rules) {
  assert.ok(Array.isArray(doc.nodes) && doc.nodes.length <= 4096 && Array.isArray(doc.skins), 'No inspectable skeleton in the GLB')
  const parents = new Map()
  for (const [index, node] of doc.nodes.entries()) {
    for (const child of node.children ?? []) {
      assert.ok(positiveIndex(child) && child < doc.nodes.length && !parents.has(child), 'Invalid glTF node hierarchy')
      parents.set(child, index)
    }
  }
  function descendant(root, child) {
    const visited = new Set()
    let contains = false
    for (let parent = parents.get(child); parent !== undefined; parent = parents.get(parent)) {
      assert.ok(!visited.has(parent), 'Cycle in glTF joint hierarchy')
      visited.add(parent)
      contains ||= parent === root
    }
    return contains
  }

  const matches = []
  for (const [index, skin] of doc.skins.entries()) {
    if (!Array.isArray(skin.joints) || !skin.joints.length || new Set(skin.joints).size !== skin.joints.length) continue
    const roles = new Map()
    for (const [role, name] of Object.entries(rules.joints)) {
      const joints = skin.joints.filter(id => positiveIndex(id) && doc.nodes[id]?.name === name)
      if (joints.length === 1) roles.set(role, joints[0])
    }
    if (roles.size === Object.keys(rules.joints).length) matches.push({ index, skin, roles })
  }
  assert.equal(matches.length, 1, 'Expected one skin with the uniquely mapped role joints: ' + Object.values(rules.joints).join(', '))
  const found = matches[0]
  assert.ok(found.skin.joints.every(id => positiveIndex(id) && id < doc.nodes.length), 'Skin contains an invalid joint index')
  const { roles } = found
  for (const [root, child] of [['root', 'torso'], ['torso', 'upperArm'], ['upperArm', 'forearm']]) {
    assert.ok(descendant(roles.get(root), roles.get(child)), 'Unexpected joint hierarchy for ' + root + ' → ' + child)
  }
  return { ...found, parents }
}

export function inspectSkin(character, found) {
  const { doc } = character
  const { skin, index, roles } = found
  if (skin.inverseBindMatrices !== undefined) {
    const matrices = channels(character, skin.inverseBindMatrices, 'MAT4', [5126])
    assert.equal(matrices.count, skin.joints.length, 'Skin inverse bind matrices are incomplete')
    for (let row = 0; row < matrices.count; row++) {
      for (let lane = 0; lane < 16; lane++) assert.ok(Number.isFinite(matrices.value(row, lane)), 'Non-finite inverse bind matrix')
    }
  }
  const upper = skin.joints.indexOf(roles.get('upperArm'))
  const lower = skin.joints.indexOf(roles.get('forearm'))
  let vertices = 0
  let mixed = 0
  let arm = 0
  for (const node of doc.nodes.filter(node => node.skin === index)) {
    const primitives = doc.meshes?.[node.mesh]?.primitives
    assert.ok(Array.isArray(primitives) && primitives.length, 'The selected skin is missing a mesh primitive')
    for (const { attributes } of primitives) {
      const positions = channels(character, attributes?.POSITION, 'VEC3', [5126])
      const jointSets = Object.keys(attributes).filter(name => /^JOINTS_\d+$/u.test(name)).sort()
      const weightSets = Object.keys(attributes).filter(name => /^WEIGHTS_\d+$/u.test(name))
      assert.ok(jointSets[0] === 'JOINTS_0' && jointSets.length <= 4 && jointSets.length === weightSets.length, 'Missing skin weight attributes')
      const sets = jointSets.map(name => ({
        joints: channels(character, attributes[name], 'VEC4', [5121, 5123]),
        weights: channels(character, attributes[name.replace('JOINTS', 'WEIGHTS')], 'VEC4', [5121, 5123, 5126]),
      }))
      for (const { joints, weights } of sets) {
        assert.ok(positions.count === joints.count && positions.count === weights.count &&
          !joints.normalized && (weights.code === 5126 ? !weights.normalized : weights.normalized), 'Invalid skin accessor counts or normalization')
      }
      vertices += positions.count
      assert.ok(vertices <= 1_000_000, 'The skin exceeds the vertex inspection budget')
      const tolerance = sets.some(set => set.weights.code === 5121) ? 0.015 : 0.001
      for (let row = 0; row < positions.count; row++) {
        assert.ok(Number.isFinite(positions.value(row, 0)) && Number.isFinite(positions.value(row, 1)) &&
          Number.isFinite(positions.value(row, 2)), 'Non-finite skinned vertex position')
        let total = 0
        let upperWeight = 0
        let lowerWeight = 0
        for (const { joints, weights } of sets) {
          for (let lane = 0; lane < 4; lane++) {
            const weight = weights.value(row, lane)
            const joint = joints.value(row, lane)
            assert.ok(Number.isFinite(weight) && weight >= 0 && weight <= 1 &&
              (weight === 0 || joint < skin.joints.length), 'Invalid vertex weight or skin joint index')
            total += weight
            if (joint === upper) upperWeight += weight
            if (joint === lower) lowerWeight += weight
          }
        }
        assert.ok(Math.abs(total - 1) <= tolerance, 'Skin weights do not sum to one')
        if (upperWeight || lowerWeight) arm++
        if (upperWeight > 0.01 && lowerWeight > 0.01) mixed++
      }
    }
  }
  assert.ok(vertices > 0 && arm > 0, 'The selected skeleton does not deform an inspectable attacking arm')
  return { vertices, mixed }
}

export function clipTrack(character, clip, target, path, role) {
  const matches = clip.channels?.filter(channel => channel.target?.node === target && channel.target.path === path) ?? []
  assert.equal(matches.length, 1, 'Missing or duplicate attack ' + path + ' track for ' + role)
  const sampler = clip.samplers?.[matches[0].sampler]
  const interpolation = sampler?.interpolation ?? 'LINEAR'
  assert.ok(sampler && ['LINEAR', 'CUBICSPLINE'].includes(interpolation), 'Expected interpolated attack ' + path + ' for ' + role)
  const times = channels(character, sampler.input, 'SCALAR', [5126])
  const width = path === 'rotation' ? 4 : 3
  const values = channels(character, sampler.output, 'VEC' + width, [5126])
  const cubic = interpolation === 'CUBICSPLINE'
  assert.ok(!times.normalized && !values.normalized && times.count >= 2 && times.count <= 30_000 &&
    values.count === times.count * (cubic ? 3 : 1), 'Invalid time or ' + path + ' count for ' + role)
  return { times, values, width, cubic, interpolation }
}

export function inspectClip(character, found, rules) {
  const { doc } = character
  const clips = (doc.animations ?? []).filter(clip => clip.name === rules.clip)
  assert.equal(clips.length, 1, 'Expected one named attack clip: ' + rules.clip)
  const clip = clips[0]
  let duration = 0
  for (const [path, roles] of [['rotation', rules.rotationTracks], ['translation', rules.translationTracks]]) {
    for (const role of roles) {
      const { times, values, width, cubic } = clipTrack(character, clip, found.roles.get(role), path, role)
      const lanes = Array.from({ length: width }, (_, lane) => lane)
      let previous = -1
      let first
      let moves = false
      for (let i = 0; i < times.count; i++) {
        const time = times.value(i)
        assert.ok(Number.isFinite(time) && time >= 0 && time > previous, 'Non-increasing attack key times for ' + role)
        const center = cubic ? 3 * i + 1 : i
        const frame = lanes.map(lane => values.value(center, lane))
        assert.ok(frame.every(Number.isFinite), 'Non-finite attack ' + path + ' for ' + role)
        if (cubic) {
          for (const tangent of [center - 1, center + 1]) {
            assert.ok(lanes.every(lane => Number.isFinite(values.value(tangent, lane))), 'Non-finite attack tangent')
          }
        }
        if (path === 'rotation') {
          const length = Math.hypot(...frame)
          assert.ok(Math.abs(length - 1) <= 0.015, 'Invalid attack quaternion for ' + role)
          const unit = frame.map(value => value / length)
          first ??= unit
          const dot = unit.reduce((total, next, lane) => total + next * first[lane], 0)
          moves ||= Math.abs(dot) < 0.999
        } else {
          first ??= frame
          moves ||= Math.hypot(...frame.map((value, lane) => value - first[lane])) > 1e-6
          if (cubic && i > 0) moves ||= lanes.some(lane => values.value(center - 1, lane) !== 0 || values.value(center - 2, lane) !== 0)
        }
        previous = time
      }
      assert.ok(moves && times.value(0) <= rules.contact && previous > rules.contact,
        'Attack ' + path + ' track does not move through the contact frame for ' + role)
      duration = Math.max(duration, previous)
    }
  }
  return duration
}
