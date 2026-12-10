/** Controlled native checkbox with a caller-owned visible or hidden accessible label. */

import { useId } from 'react'
import clsx from 'clsx'
import { IconCheckOutlineRegular } from './icons/index.tsx'
import css from './Checkbox.module.css'

/**
 * Render a labeled checkbox with native keyboard and form semantics.
 * @param props.checked - current checked state.
 * @param props.onChange - receives the requested checked state.
 * @param props.label - localized visible or accessible label.
 * @param props.disabled - whether the control refuses changes.
 * @param props.title - optional localized hover text.
 * @param props.className - extra class for the label's placement.
 * @param props.modalAutofocus - designate the input for the owning Modal's initial focus without React autoFocus.
 * @param props.indeterminate - show the mixed state of a group toggle whose members are partly checked; native
 * semantics expose it as `mixed` to assistive technology.
 * @param props.hideLabel - keep the label as the accessible name while hiding its visible text.
 * @param props.description - optional localized explanation referenced by the input's accessible description.
 * @returns the label containing its checkbox.
 */
export function Checkbox({
  checked, onChange, label, disabled = false, title, className, modalAutofocus = false,
  indeterminate = false, hideLabel = false, description,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  disabled?: boolean
  title?: string | undefined
  className?: string | undefined
  modalAutofocus?: boolean
  indeterminate?: boolean
  hideLabel?: boolean
  description?: string | undefined
}) {
  const descriptionId = useId()
  return (
    <>
      <label className={clsx(css.checkbox, className)} title={title}>
        <span className={css.control}>
          <input
            type="checkbox"
            checked={checked}
            disabled={disabled}
            data-modal-autofocus={modalAutofocus || undefined}
            aria-describedby={description === undefined ? undefined : descriptionId}
            // A native checkbox exposes its mixed state through the DOM property
            // only, so the commit sets it before the next paint.
            ref={(node) => { if (node !== null) node.indeterminate = indeterminate }}
            onChange={(event) => { onChange(event.target.checked) }}
          />
          <span className={css.mark} aria-hidden="true"><IconCheckOutlineRegular size={12} /></span>
          <span className={css.dash} aria-hidden="true" />
        </span>
        <span className={hideLabel ? css.visuallyHidden : undefined}>{label}</span>
      </label>
      {/* Outside the label: a description inside it would join the accessible name. */}
      {description !== undefined && <span id={descriptionId} className={css.visuallyHidden}>{description}</span>}
    </>
  )
}
