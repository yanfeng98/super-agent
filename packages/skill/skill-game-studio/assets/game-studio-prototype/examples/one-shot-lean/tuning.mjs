/** Validate the one-shot's shared baseline and proposed tuning changes. */
function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function numeric(entry) {
  return Number.isFinite(entry.min) && Number.isFinite(entry.max) && Number.isFinite(entry.step)
    && entry.min <= entry.max && entry.step > 0
}

/** Return whether a runtime value satisfies the configured options or numeric grid. */
export function fits(entry, value) {
  if (Array.isArray(entry.options)) return typeof value === 'string' && entry.options.includes(value)
  if (!numeric(entry) || !Number.isFinite(value) || value < entry.min || value > entry.max) return false
  const steps = (value - entry.min) / entry.step
  return Number.isSafeInteger(Math.round(steps)) && Math.abs(Math.round(steps) - steps) < 1e-8
}

/** Check the portable baseline before running the prototype or committing tuning. */
export function validateConfig(config) {
  if (!record(config) || !Number.isInteger(config.seed) || config.seed < 0 || config.seed > 0xffffffff || !record(config.values)) {
    throw new Error('Expected a 32-bit unsigned seed and a values map.')
  }
  const entries = Object.entries(config.values)
  if (!entries.length || entries.length > 64) throw new Error('Expected between 1 and 64 tunable values.')
  for (const [name, entry] of entries) {
    if (!/^[a-z][a-z0-9_-]{0,47}$/u.test(name) || ['constructor', 'prototype'].includes(name) || !record(entry)) {
      throw new Error('Unexpected tuning key or definition.')
    }
    if (Array.isArray(entry.options) &&
        (entry.options.length < 2 || entry.options.length > 12 || new Set(entry.options).size !== entry.options.length
          || entry.options.some(option => typeof option !== 'string' || !option.trim() || option.length > 48))) {
      throw new Error(`Invalid options for ${name}.`)
    }
    if (!fits(entry, entry.value)) throw new Error(`Invalid baseline for ${name}.`)
  }
  for (const name of ['speed', 'duration', 'target']) {
    const value = config.values[name]
    if (!record(value) || !numeric(value) || value.options !== undefined || value.min <= 0
        || (name === 'target' && ![value.value, value.min, value.max, value.step].every(Number.isSafeInteger))) {
      throw new Error(`Expected a positive numeric definition for ${name}.`)
    }
  }
  const palette = config.values.palette?.options
  if (!Array.isArray(palette) || palette.some(option => option !== 'teal' && option !== 'amber')) {
    throw new Error('Expected the teal and amber palette choices.')
  }
  return config
}

/** Produce a patch carrying the baseline each changed value was edited against. */
export function buildPatch(config, selected) {
  const changes = []
  for (const [name, entry] of Object.entries(config.values)) {
    const value = selected[name]
    if (!fits(entry, value)) throw new Error(`Invalid selection for ${name}.`)
    if (value !== entry.value) changes.push({ name, before: entry.value, after: value })
  }
  return { version: 1, changes }
}

/** Apply all proposals in memory after checking every baseline and value. */
export function applyPatch(config, patch) {
  validateConfig(config)
  if (!record(patch) || patch.version !== 1 || !Array.isArray(patch.changes) || !patch.changes.length || patch.changes.length > 64) {
    throw new Error('Expected a version 1 tuning patch with changes.')
  }
  const changes = new Map()
  for (const change of patch.changes) {
    if (!record(change) || typeof change.name !== 'string' || !Object.hasOwn(config.values, change.name) || changes.has(change.name)) {
      throw new Error('The tuning patch has an unknown or repeated key.')
    }
    const entry = config.values[change.name]
    if (entry.value !== change.before) throw new Error(`Baseline changed for ${change.name}. Export the tuning again.`)
    if (change.before === change.after || !fits(entry, change.after)) throw new Error(`Invalid proposed value for ${change.name}.`)
    changes.set(change.name, change.after)
  }

  return { ...config, values: Object.fromEntries(Object.entries(config.values).map(([name, entry]) =>
    [name, changes.has(name) ? { ...entry, value: changes.get(name) } : entry])) }
}
