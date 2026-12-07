import type { HTMLAttributes } from 'react'
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import { IconChevronLeftOutlineRegular, IconChevronRightOutlineRegular, IconCloseOutlineRegular } from './icons/index.tsx'
import { menuPopupSelector } from './useModalLayer.ts'
import css from './ImageLightbox.module.css'

/** Lightbox strings the owner resolves from its own locale namespace. */
export interface ImageLightboxLabels {
  /** Accessible name of the preview dialog. */
  dialog: string
  /** Accessible label of the close control. */
  close: string
}

/** Previous/next controls for a lightbox that shows one image of a group. */
export interface ImageLightboxNavigation {
  /** Accessible label of the previous-image control. */
  previous: string
  /** Accessible label of the next-image control. */
  next: string
  /** Localized position of the shown image, such as `2 / 4`. */
  position: string
  /** Show the previous image in the group. */
  onPrevious: () => void
  /** Show the next image in the group. */
  onNext: () => void
}

/**
 * Document-level original-image preview opened by clicking a thumbnail.
 * Closes on Escape, backdrop press, or the close control, and restores focus
 * to the opener on unmount. An optional navigation group adds previous and
 * next controls that ArrowLeft and ArrowRight also operate. Rendered through
 * a body portal: an opener inside a transformed or filtered ancestor would
 * otherwise trap the fixed backdrop in that ancestor's box instead of
 * covering the viewport.
 *
 * @param props.src - the original image URL.
 * @param props.alt - the image's alt text.
 * @param props.labels - dialog and close-control strings.
 * @param props.navigation - optional previous/next group controls and their labels.
 * @param props.returnFocus - element that receives focus on close; defaults to the active element at mount.
 * @param props.contextMenuProps - optional original-image gesture bindings.
 * @param props.onClose - dismiss callback owned by the opener.
 * @returns the modal preview dialog.
 */
export function ImageLightbox({
  src, alt, labels, onClose, contextMenuProps, navigation, returnFocus,
}: {
  src: string
  alt: string
  labels: ImageLightboxLabels
  onClose: () => void
  navigation?: ImageLightboxNavigation | undefined
  returnFocus?: HTMLElement | null | undefined
  contextMenuProps?: Pick<HTMLAttributes<HTMLElement>, 'onContextMenu' | 'onKeyDown' | 'tabIndex'> | undefined
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const closeRef = useRef<HTMLButtonElement | null>(null)
  const restoreRef = useRef<HTMLElement | null>(null)
  // Key handling reads the latest group controls without restarting the effect on every step.
  const navigationRef = useRef(navigation)
  navigationRef.current = navigation

  useEffect(() => {
    restoreRef.current = returnFocus ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
    closeRef.current?.focus()
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      // A portaled image menu owns Escape and Tab until it returns focus.
      if (event.defaultPrevented || document.activeElement?.closest(menuPopupSelector)) return
      if (event.key === 'Escape') { event.stopPropagation(); onClose(); return }
      if (event.key === 'Tab') {
        /* v8 ignore next 3 -- the lightbox always renders its dialog and close control */
        const controls = dialogRef.current === null
          ? []
          : Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button:not(:disabled)'))
        /* v8 ignore next -- the dialog always contains its close control */
        if (controls.length === 0) return
        event.preventDefault()
        const current = controls.indexOf(document.activeElement as HTMLElement)
        const next = event.shiftKey
          ? current <= 0 ? controls.length - 1 : current - 1
          : current === -1 || current === controls.length - 1 ? 0 : current + 1
        controls[next]?.focus()
        return
      }
      if (event.altKey || event.ctrlKey || event.metaKey) return
      const group = navigationRef.current
      if (group === undefined) return
      if (event.key === 'ArrowLeft') { event.preventDefault(); group.onPrevious() }
      if (event.key === 'ArrowRight') { event.preventDefault(); group.onNext() }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      restoreRef.current?.focus()
    }
  }, [onClose, returnFocus])

  return createPortal(
    <div
      ref={dialogRef}
      className={css.backdrop}
      role="dialog"
      aria-modal="true"
      aria-label={labels.dialog}
    >
      <div className={css.stage}>
        <div className={css.mask} aria-hidden="true" onMouseDown={onClose} />
        {navigation === undefined ? null : (
          <button
            type="button"
            className={clsx(css.control, css.previous)}
            aria-label={navigation.previous}
            onClick={navigation.onPrevious}
          >
            <IconChevronLeftOutlineRegular size={20} />
          </button>
        )}
        <img className={css.image} src={src} alt={alt} {...contextMenuProps} />
        {navigation === undefined ? null : (
          <button
            type="button"
            className={clsx(css.control, css.next)}
            aria-label={navigation.next}
            onClick={navigation.onNext}
          >
            <IconChevronRightOutlineRegular size={20} />
          </button>
        )}
        <button ref={closeRef} type="button" className={clsx(css.control, css.close)} aria-label={labels.close} onClick={onClose}>
          <IconCloseOutlineRegular size={16} />
        </button>
        {navigation === undefined ? null : (
          <div className={css.position} aria-live="polite">{navigation.position}</div>
        )}
      </div>
    </div>,
    document.body,
  )
}
