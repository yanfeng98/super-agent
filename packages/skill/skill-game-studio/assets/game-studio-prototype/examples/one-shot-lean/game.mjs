import { validateConfig } from './tuning.mjs'

const query = new URLSearchParams(location.search)
const response = await fetch('./assets/data/prototype.json')
if (!response.ok) throw new Error('The prototype baseline could not be loaded.')
const config = validateConfig(await response.json())
const tune = Object.fromEntries(Object.entries(config.values).map(([name, entry]) => [name, entry.value]))
const canvas = document.querySelector('#playfield')
const status = document.querySelector('#status')
const draw = canvas.getContext('2d')
const keys = new Set()
const events = []
const dt = 1 / 60
const radius = 13
const clock = { now: () => performance.now() / 1000 }
let scene = query.get('scene') === 'figures' ? 'figures' : 'title'
let state
let randomState

function rng() {
  randomState = (randomState + 0x6D2B79F5) | 0
  let value = Math.imul(randomState ^ (randomState >>> 15), randomState | 1)
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
  return ((value ^ (value >>> 14)) >>> 0) / 4294967296
}

function beacon() {
  return { x: 70 + rng() * 660, y: 70 + rng() * 300 }
}

function reset() {
  const configuredSeed = query.get('seed')
  const seed = configuredSeed !== null && /^\d{1,10}$/u.test(configuredSeed) && Number(configuredSeed) <= 0xffffffff
    ? Number(configuredSeed) : config.seed
  randomState = seed
  state = { seed, elapsed: 0, score: 0, x: 400, y: 220, beacon: beacon() }
  events.length = 0
}

function command(code) {
  if (document.querySelector('dialog[open]')) return
  if (code === 'Enter' && (scene === 'title' || scene === 'result')) {
    reset()
    scene = 'play'
    events.push({ type: 'start', seed: state.seed })
  } else if (code === 'KeyP') {
    if (scene === 'play') scene = 'pause'
    else if (scene === 'pause') scene = 'play'
  }
}

function step() {
  if (scene !== 'play' || document.querySelector('dialog[open]')) return
  state.elapsed += dt
  const x = Number(keys.has('ArrowRight')) - Number(keys.has('ArrowLeft'))
  const y = Number(keys.has('ArrowDown')) - Number(keys.has('ArrowUp'))
  const length = Math.hypot(x, y) || 1
  state.x = Math.max(radius, Math.min(canvas.width - radius, state.x + x * tune.speed * dt / length))
  state.y = Math.max(radius, Math.min(canvas.height - radius, state.y + y * tune.speed * dt / length))
  if (Math.hypot(state.beacon.x - state.x, state.beacon.y - state.y) < 28) {
    state.score++
    events.push({ type: 'collect', score: state.score })
    state.beacon = beacon()
  }
  if (state.score >= tune.target || state.elapsed >= tune.duration) {
    scene = 'result'
    events.push({ type: 'complete', score: state.score })
  }
}

function circle(x, y, size, color) {
  draw.fillStyle = color
  draw.beginPath()
  draw.arc(x, y, size, 0, Math.PI * 2)
  draw.fill()
}

function paint() {
  const tint = tune.palette === 'amber' ? '#ffbd63' : '#65e4bc'
  draw.fillStyle = '#142429'
  draw.fillRect(0, 0, canvas.width, canvas.height)
  draw.strokeStyle = '#233b40'
  for (let x = 40; x < canvas.width; x += 40) draw.strokeRect(x, 0, 0.5, canvas.height)
  for (let y = 40; y < canvas.height; y += 40) draw.strokeRect(0, y, canvas.width, 0.5)
  if (scene === 'figures') {
    circle(320, 210, radius, '#f4f7f3')
    circle(480, 210, 18, tint)
    circle(480, 210, 6, '#163139')
  } else {
    circle(state.x, state.y, radius, '#f4f7f3')
    circle(state.beacon.x, state.beacon.y, 16, tint)
    circle(state.beacon.x, state.beacon.y, 6, '#163139')
  }
  const message = scene === 'title' ? 'Enter to start' : scene === 'pause' ? 'Paused · P to resume'
    : scene === 'result' ? 'Result · Enter to retry' : scene === 'figures' ? 'Player and beacon' : ''
  if (message) {
    draw.fillStyle = '#0b1216d9'
    draw.fillRect(0, 175, canvas.width, 85)
    draw.fillStyle = '#fff'
    const headingSize = Math.max(27, Math.ceil(24 * canvas.width / (canvas.clientWidth || canvas.width)))
    draw.font = 'bold ' + headingSize + 'px system-ui'
    draw.textAlign = 'center'
    draw.fillText(message, 400, 225)
  }
  const label = `Beacons ${state.score}/${tune.target} · ${Math.max(0, Math.ceil(tune.duration - state.elapsed))}s`
  if (status.textContent !== label) status.textContent = label
}

addEventListener('keydown', event => {
  if (document.querySelector('dialog[open]')) return
  if (event.code.startsWith('Arrow')) event.preventDefault()
  if (!event.repeat) {
    keys.add(event.code)
    command(event.code)
  }
})
addEventListener('keyup', event => keys.delete(event.code))
addEventListener('blur', () => keys.clear())

reset()
let autoPlay = true
// Development replay start
if (query.get('manual') === '1') {
  autoPlay = false
  window.game = {
    press: command,
    hold(code, enabled) { if (enabled) keys.add(code); else keys.delete(code) },
    step(count = 1) { for (let i = 0; i < count; ++i) step(); paint() },
    snapshot() { return structuredClone({ scene, ...state, events }) },
  }
}
// Development replay end
if (autoPlay) {
  let last = clock.now()
  let accumulated = 0
  function frame() {
    const now = clock.now()
    accumulated += Math.max(0, Math.min(now - last, 0.25))
    last = now
    while (accumulated >= dt) { step(); accumulated -= dt }
    paint()
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}
// Development panel start
if (query.has('tune') && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
  const { openTuning } = await import('./tune.mjs')
  openTuning(config, tune)
}
// Development panel end
paint()
