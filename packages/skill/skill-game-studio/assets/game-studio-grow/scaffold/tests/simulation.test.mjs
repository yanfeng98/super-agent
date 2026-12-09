import assert from 'node:assert/strict'
import { test } from 'node:test'
import { simulation } from '../src/simulation.ts'

test('a seeded run collects once and preserves state while paused', () => {
  const tune = { speed: 220, duration: 18, target: 5, palette: 'teal' }
  const game = simulation(262, tune, 800, 440)
  game.press('Enter')
  game.hold('ArrowRight', true)
  for (let frame = 0; frame < 24; frame++) game.step()
  game.hold('ArrowRight', false)
  assert.equal(game.snapshot().score, 1)

  game.press('KeyP')
  const paused = game.snapshot()
  game.step()
  assert.deepEqual(game.snapshot(), paused)
  game.press('KeyP')
  for (let frame = 0; frame < 3700; frame++) game.step()
  assert.equal(game.snapshot().scene, 'result')
  assert.deepEqual(game.snapshot().events.map(event => event.type), ['start', 'collect', 'complete'])
})
