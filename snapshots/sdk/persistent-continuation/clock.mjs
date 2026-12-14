/** Pin the process clock for this isolated recorded-session process. */

const FIXED_NOW = 1792108800000
const OriginalDate = Date

/**
 * Replace `Date.now` and the no-argument `Date` constructor so both persisted
 * envelopes and payload text such as a sampled UTC instant read one instant.
 */
class SnapshotDate extends OriginalDate {
  constructor(...args) {
    super(...(args.length === 0 ? [FIXED_NOW] : args))
  }

  static now() {
    return FIXED_NOW
  }
}

export function apply(ctx) {
  ctx.effect(() => {
    globalThis.Date = SnapshotDate
    return () => { globalThis.Date = OriginalDate }
  }, 'snapshot clock')
}
