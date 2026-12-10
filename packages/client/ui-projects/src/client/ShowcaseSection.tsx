/**
 * The Showcase section: the one-line trigger phrase, the control that copies it, the copied
 * toast, and the four display steps the scene library listing rendered for this scene.
 *
 * The phrase fixes the scene id and is localized, because a person pastes it into a session to
 * trigger the existing display chain. The section starts nothing itself: the copy control is
 * its only action, and the display steps are read-only text with the packaged base directory
 * already substituted by the listing.
 *
 * @module @deepseek-ai/dsh-client-ui-projects/src/client/ShowcaseSection
 */

import { useCallback, useState } from 'react'
import type { ReactNode } from 'react'
import {
  Button, IconCopyOutlineRegular, Toast, writeClipboard,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SceneDisplaySteps } from '@deepseek-ai/dsh-skill-threejs/types'
import css from './ProjectsPage.module.css'

/** The scene the trigger names and the display chain the listing rendered for it. */
export type ShowcaseSectionProps = {
  /** Scene id the trigger phrase fixes. */
  readonly sceneId: string
  /** The four display steps, exactly as the scene entry states them. */
  readonly displaySteps: SceneDisplaySteps
} & PropsLocale<'projects'>

/**
 * Render the trigger phrase with its copy control and the read-only display chain.
 * @param props - the scene id, its display steps, and the localized copy.
 * @returns the Showcase section.
 */
export function ShowcaseSection({ sceneId, displaySteps, t }: ShowcaseSectionProps): ReactNode {
  // null closes the toast; a new sequence re-shows it for a fresh accepted copy.
  const [toastSeq, setToastSeq] = useState<number | null>(null)
  const trigger = t('showcase.trigger', { name: sceneId })
  const steps = [
    { key: 'copy', text: displaySteps.copy },
    { key: 'install', text: displaySteps.install },
    { key: 'showcase', text: displaySteps.showcase },
    { key: 'open', text: displaySteps.open },
  ] as const
  const copy = useCallback((): void => {
    void writeClipboard(trigger).then((accepted) => {
      // A refused write leaves the clipboard unchanged, so only an accepted one reports success.
      if (accepted) setToastSeq(seq => (seq ?? 0) + 1)
    })
  }, [trigger])
  const dismissToast = useCallback((): void => { setToastSeq(null) }, [])
  return (
    <section className={css.section} aria-label={t('showcase.title')}>
      <h2 className={css.sectionTitle}>{t('showcase.title')}</h2>
      <div className={css.showcaseCard}>
        <div className={css.triggerRow}>
          <code className={css.triggerPhrase}>{trigger}</code>
          <Button
            variant="outline"
            size="sm"
            icon={<IconCopyOutlineRegular size={13} aria-hidden="true" />}
            onClick={copy}
          >
            {t('showcase.copy')}
          </Button>
        </div>
        <ol className={css.steps} aria-label={t('showcase.steps')}>
          {steps.map((step, index) => (
            <li key={step.key} className={css.step}>
              <span className={css.stepIndex} aria-hidden="true">{index + 1}</span>
              <code className={css.stepText}>{step.text}</code>
            </li>
          ))}
        </ol>
      </div>
      {toastSeq === null ? null : (
        <Toast
          key={toastSeq}
          text={t('showcase.copied')}
          tone="success"
          onDone={dismissToast}
        />
      )}
    </section>
  )
}
