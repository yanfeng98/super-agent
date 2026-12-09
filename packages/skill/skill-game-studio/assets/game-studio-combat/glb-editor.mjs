/** Append regular accessors and publish a new GLB beside its source assets. */
import assert from 'node:assert/strict'
import { linkSync, mkdtempSync, realpathSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { glbLimit } from './glb-rig.mjs'

function encode({ doc, body }, extra) {
  const data = Buffer.concat([body, Buffer.alloc((4 - body.length % 4) % 4), ...extra])
  doc.buffers[0].byteLength = data.length
  const json = Buffer.from(JSON.stringify(doc))
  const padded = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 32)])
  const length = 28 + padded.length + data.length
  assert.ok(length <= glbLimit, 'Edited GLB exceeds the configured size budget')
  const header = Buffer.alloc(20)
  for (const [at, value] of [[0, 0x46546c67], [4, 2], [8, length], [12, padded.length], [16, 0x4e4f534a]]) {
    header.writeUInt32LE(value, at)
  }
  const bin = Buffer.alloc(8)
  bin.writeUInt32LE(data.length, 0)
  bin.writeUInt32LE(0x004e4942, 4)
  return Buffer.concat([header, padded, bin, data])
}

export function editBinary(character) {
  const { doc, body } = character
  const extra = []
  let offset = Math.ceil(body.length / 4) * 4
  return {
    append(type, componentType, count, data, bounds = {}) {
      assert.ok(offset + data.length <= glbLimit && data.length % 4 === 0, 'Invalid GLB accessor size')
      const bufferView = doc.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: data.length }) - 1
      offset += data.length
      extra.push(data)
      return doc.accessors.push({ bufferView, componentType, count, type, ...bounds }) - 1
    },
    finish() { return encode(character, extra) },
  }
}

export function publishGlb(output, bytes) {
  assert.ok(!isAbsolute(output) && output.split('/').every(part => part && part !== '.' && part !== '..' && !/[:\\\p{Cc}]/u.test(part)),
    'Choose a fresh output file inside the current worktree.')
  const root = realpathSync('.')
  const destination = resolve(root, output)
  assert.equal(realpathSync(dirname(destination)), dirname(destination), 'The output parent must be an existing workspace directory without links.')
  const staging = mkdtempSync(join(dirname(destination), '.glb-edit-'))
  const temporary = join(staging, 'character.glb')
  try {
    writeFileSync(temporary, bytes, { flag: 'wx' })
    linkSync(temporary, destination)
  } finally {
    try { unlinkSync(temporary) } catch (error) { if (error.code !== 'ENOENT') throw error }
    rmdirSync(staging)
  }
}
