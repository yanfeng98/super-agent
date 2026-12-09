/** Inspect committed skinning and attack data in a GLB 2.0 character. */
import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { glbLimit, inspectClip, inspectSkin, parseCharacter, readRules, resolveRig, snapshot } from './glb-rig.mjs'

try {
  const { values } = parseArgs({ options: { asset: { type: 'string' }, contract: { type: 'string' }, head: { type: 'boolean' } } })
  assert.ok(values.asset && values.contract, 'Provide --asset <character.glb> and --contract <rig-contract.json>.')
  const input = snapshot(values.head)
  const rules = readRules(input.read(values.contract, 32 * 1024))
  const character = parseCharacter(input.read(values.asset, glbLimit))
  const rig = resolveRig(character.doc, rules)
  const skin = inspectSkin(character, rig)
  assert.ok(skin.mixed >= rules.minimum, 'Elbow blend has ' + skin.mixed + ' vertices; required ' + rules.minimum)
  const duration = inspectClip(character, rig, rules)
  console.log('GAME_STUDIO_GLB_RIG_OK ' + JSON.stringify({
    asset: values.asset, ...input.head ? { head: input.head } : {}, joints: rig.skin.joints.length,
    ...skin, clip: rules.clip, contact: rules.contact, duration, tracks: rules.rotationTracks,
    ...(rules.translationTracks.length ? { translationTracks: rules.translationTracks } : {}),
  }))
} catch (error) {
  console.error('GAME_STUDIO_GLB_RIG_FAILED ' + error.message.split('\n')[0])
  process.exitCode = 1
}
