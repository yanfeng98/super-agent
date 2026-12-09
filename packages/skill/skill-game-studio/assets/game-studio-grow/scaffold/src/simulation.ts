/** Fixed-step gameplay shared by the browser and unit tests. */
export interface Tuning {
  speed: number
  duration: number
  target: number
  palette: 'teal' | 'amber'
}

interface Point {
  x: number
  y: number
}
type Scene = 'title' | 'play' | 'pause' | 'result' | 'figures'
type GameEvent = { type: 'start'; seed: number } | { type: 'collect' | 'complete'; score: number }

export const DT = 1 / 60
export const RADIUS = 13

/** Construct a fresh deterministic game with the one-shot's original coordinates and rules. */
export function simulation(seed: number, tune: Tuning, width: number, height: number, figures = false) {
  let scene: Scene = figures ? 'figures' : 'title'
  let randomState = seed
  const keys = new Set<string>()
  const events: GameEvent[] = []

  function random() {
    randomState = (randomState + 0x6D2B79F5) | 0
    let value = Math.imul(randomState ^ (randomState >>> 15), randomState | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }

  const beacon = (): Point => ({ x: 70 + random() * 660, y: 70 + random() * 300 })
  const initial = () => ({ seed, elapsed: 0, score: 0, x: 400, y: 220, beacon: beacon() })
  let state = initial()

  function press(code: string) {
    if (code === 'Enter' && (scene === 'title' || scene === 'result')) {
      randomState = seed
      state = initial()
      events.length = 0
      scene = 'play'
      events.push({ type: 'start', seed })
    } else if (code === 'KeyP') {
      if (scene === 'play') scene = 'pause'
      else if (scene === 'pause') scene = 'play'
    }
  }

  function step() {
    if (scene !== 'play') return
    state.elapsed += DT
    const x = Number(keys.has('ArrowRight')) - Number(keys.has('ArrowLeft'))
    const y = Number(keys.has('ArrowDown')) - Number(keys.has('ArrowUp'))
    const length = Math.hypot(x, y) || 1
    state.x = Math.max(RADIUS, Math.min(width - RADIUS, state.x + x * tune.speed * DT / length))
    state.y = Math.max(RADIUS, Math.min(height - RADIUS, state.y + y * tune.speed * DT / length))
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

  return {
    press,
    step,
    hold(code: string, enabled: boolean) { if (enabled) keys.add(code); else keys.delete(code) },
    clear() { keys.clear() },
    frame() { return { scene, ...state } },
    snapshot() { return structuredClone({ scene, ...state, events }) },
  }
}
