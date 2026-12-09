import config from '../assets/data/prototype.json'
import { validateConfig } from '../tuning.mjs'
import { DT, RADIUS as radius, simulation, type Tuning } from './simulation.ts'

const query = new URLSearchParams(location.search)
const baseline = validateConfig(config) as typeof config
const tune: Tuning = Object.fromEntries(Object.entries(baseline.values).map(([key, entry]) => [key, entry.value]))
const canvas = document.querySelector<HTMLCanvasElement>('#playfield')!
const status = document.querySelector<HTMLOutputElement>('#status')!
const draw = canvas?.getContext('2d')!
if (!canvas || !status || !draw) throw new Error('The game preview needs a canvas and status label.')
const rawSeed = query.get('seed')
const seed = rawSeed !== null && /^\d{1,10}$/u.test(rawSeed) && Number(rawSeed) <= 0xffffffff ? Number(rawSeed) : baseline.seed
const game = simulation(seed, tune, canvas.width, canvas.height, query.get('scene') === 'figures')
const dialogOpen = () => Boolean(document.querySelector('dialog[open]'))

function circle(x: number, y: number, size: number, color: string) {
  draw.fillStyle = color
  draw.beginPath()
  draw.arc(x, y, size, 0, Math.PI * 2)
  draw.fill()
}

function paint() {
  const { scene, ...state } = game.frame()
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


function command(code: string) {
  if (!dialogOpen()) game.press(code)
}

function step() {
  if (!dialogOpen()) game.step()
}

addEventListener('keydown', (event) => {
  if (dialogOpen()) return
  if (event.code.startsWith('Arrow')) event.preventDefault()
  if (!event.repeat) {
    game.hold(event.code, true)
    command(event.code)
  }
})
addEventListener('keyup', event => game.hold(event.code, false))
addEventListener('blur', game.clear)

if ((import.meta.env.MODE === 'development' || import.meta.env.MODE === 'replay') && query.get('manual') === '1') {
  Object.assign(window, { game: {
    press: command,
    hold: game.hold,
    step(count = 1) { for (let frame = 0; frame < count; frame++) step(); paint() },
    snapshot: game.snapshot,
  } })
} else {
  let last = performance.now() / 1000
  let accumulated = 0
  function frame() {
    const now = performance.now() / 1000
    accumulated += Math.max(0, Math.min(now - last, 0.25))
    last = now
    while (accumulated >= DT) { step(); accumulated -= DT }
    paint()
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

if (import.meta.env.MODE === 'development' && query.has('tune') && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
  const { openTuning } = await import('../tune.mjs')
  openTuning(baseline, tune)
}
paint()
