import { useEffect, useRef, useState } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
// Type-only: pulls the ui-conversation SlotMap merge (the input.persistent seat
// and its {locked} owner share).
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
// Type-only: pulls the `persistent` SessionProjectionMap merge for useProjection.
import type {} from '@deepseek-ai/dsh-persistent-mode/client'
import type { PersistentChipInjected } from './index.ts'
import css from './PersistentChip.module.css'

/** Full persistent-seat component props: runtime share (standard kit + locked owner prop) & injected share & the locale seat. */
export type PersistentChipProps =
  PropsRuntime<'conversation.input.persistent'> & InjectFace<PersistentChipInjected> & PropsLocale<'persistent'>

/**
 * Persistent-mode status over the host-computed `persistent` projection. The
 * chip renders while the mode is active or a switch is still in flight; an
 * admitted click executes /persistent off, and the projection alone decides
 * when the chip goes away.
 */
export function PersistentChip({ useProjection, locked, exitPersistentMode, t }: PersistentChipProps) {
  const persistent = useProjection('persistent')
  const [leaving, setLeaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const aliveRef = useRef(true)

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
    }
  }, [])

  if (persistent === undefined) return null
  // Capability absent and the settled default state both leave the seat empty.
  if (!persistent.active && !persistent.pending) return null

  const pending = persistent.pending

  const off = (): void => {
    // No leaving/locked guard: every path that could dispatch is disabled.
    setLeaving(true)
    setError(null)
    void exitPersistentMode().then((failure) => {
      if (!aliveRef.current) return
      setLeaving(false)
      setError(failure)
    }, (reason: unknown) => {
      if (!aliveRef.current) return
      setLeaving(false)
      setError(reason instanceof Error ? reason.message : String(reason))
    })
  }

  return (
    <span className={css.wrap}>
      <button
        type="button"
        className={pending ? `${css.chip} ${css.pending}` : css.chip}
        aria-label={pending ? t('chip.pending.aria') : t('chip.active.aria')}
        title={pending ? t('chip.pending.title') : t('chip.active.title')}
        aria-busy={pending ? 'true' : undefined}
        disabled={locked || pending || leaving}
        onClick={off}
      >
        <span className={css.glyph} aria-hidden>∞</span>
        {t('chip.label')}
      </button>
      {error !== null && <span className={css.error} role="status" title={error}>{t('chip.exitFailed')}</span>}
    </span>
  )
}
