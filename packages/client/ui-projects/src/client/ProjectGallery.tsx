/**
 * One scene project's material: its identity, the reference frames, the gate screenshots
 * grouped by phase directory, and the Showcase section that carries the copyable trigger and
 * its read-only display chain.
 *
 * Any thumbnail opens the shared full-screen viewer over the page, with its group's images as
 * the previous/next sequence. The viewer is rendered through the shared `ImageLightbox`, which
 * owns Escape, focus entry and restoration, and the reduced-motion treatment. The page never
 * links out, opens a browser tab, installs anything, or copies the snapshot; the Showcase
 * section's copy control writes the trigger phrase and nothing else.
 *
 * @module @deepseek-ai/dsh-client-ui-projects/src/client/ProjectGallery
 */

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  IconChevronDownOutlineRegular, IconChevronLeftOutlineRegular, IconChevronRightOutlineRegular, ImageLightbox,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SceneProject } from '@deepseek-ai/dsh-skill-threejs/types'
import { sceneImageUrl } from './scene-images.ts'
import { ShowcaseSection } from './ShowcaseSection.tsx'
import css from './ProjectsPage.module.css'

/** Short form of a pinned commit, as the page's source line states it. */
const SHORT_COMMIT_LENGTH = 7

/** One thumbnail and the labels its button and the viewer image use. */
interface GalleryImage {
  /** Scene-relative image path the listing declared. */
  readonly path: string
  /** Viewer alt text describing the shot. */
  readonly alt: string
  /** Accessible name of the thumbnail button. */
  readonly open: string
}

/** The group the viewer steps through, its shown position, and the thumbnail that opened it. */
interface ViewerState {
  readonly images: readonly GalleryImage[]
  readonly index: number
  readonly origin: HTMLElement | null
}

/** The scene's material page, its back control, and the dictionary. */
export type ProjectGalleryProps = {
  /** The scene whose declared material the page shows. */
  readonly scene: SceneProject
  /** Return to the project list. */
  readonly onBack: () => void
} & PropsLocale<'projects'>

/** Copy of the `projects` namespace. */
type ProjectCopy = ProjectGalleryProps['t']

/**
 * Build one reference-frame thumbnail entry.
 * @param image - scene-relative path the listing declared.
 * @param index - zero-based position in the reference-frame group.
 * @param total - number of reference frames.
 * @param t - localized copy.
 * @returns the thumbnail and viewer labels.
 */
function referenceEntry(image: string, index: number, total: number, t: ProjectCopy): GalleryImage {
  const position = { index: index + 1, total }
  return {
    path: image,
    alt: t('gallery.reference.alt', position),
    open: t('gallery.reference.open', position),
  }
}

/**
 * Build one gate-screenshot thumbnail entry.
 * @param image - scene-relative path the listing declared.
 * @param index - zero-based position in its phase group.
 * @param total - number of screenshots in the phase group.
 * @param phase - phase directory the listing grouped the shot under.
 * @param t - localized copy.
 * @returns the thumbnail and viewer labels.
 */
function gateEntry(image: string, index: number, total: number, phase: string, t: ProjectCopy): GalleryImage {
  const position = { index: index + 1, total, phase }
  return {
    path: image,
    alt: t('gallery.gate.alt', position),
    open: t('gallery.gate.open', position),
  }
}

/**
 * Render the selected project's material and its image viewer.
 * @param props - the scene, the back command, and the localized copy.
 * @returns the project page.
 */
export function ProjectGallery({ scene, onBack, t }: ProjectGalleryProps): ReactNode {
  const [gatesOpen, setGatesOpen] = useState(false)
  const [viewer, setViewer] = useState<ViewerState | null>(null)
  const gatesId = useId()
  const titleRef = useRef<HTMLHeadingElement | null>(null)

  // The list card that opened this page leaves the document, so the page title takes focus.
  useEffect(() => { titleRef.current?.focus() }, [])

  const closeViewer = useCallback((): void => { setViewer(null) }, [])
  const step = useCallback((delta: number): void => {
    setViewer((current) => {
      /* v8 ignore next 2 -- the step controls unmount with the viewer; this only guards a queued step */
      if (current === null) return null
      const total = current.images.length
      return { ...current, index: (current.index + delta + total) % total }
    })
  }, [])
  const openViewer = (images: readonly GalleryImage[], index: number, origin: HTMLElement): void => {
    setViewer({ images, index, origin })
  }

  const referenceImages = scene.referenceFrames.map((image, index) => (
    referenceEntry(image, index, scene.referenceFrames.length, t)
  ))
  const gateGroups = Object.entries(scene.gateShots).map(([phase, images]) => ({
    phase,
    images: images.map((image, index) => gateEntry(image, index, images.length, phase, t)),
  }))
  const gateCount = gateGroups.reduce((count, group) => count + group.images.length, 0)
  const current = viewer === null ? undefined : viewer.images[viewer.index]
  const viewerTotal = viewer?.images.length ?? 0

  return (
    <section className={css.page}>
      <div className={css.pageScroll}>
        <div className={css.pageContent}>
          <header className={css.detailHeading}>
            <button type="button" className={css.back} onClick={onBack}>
              <IconChevronLeftOutlineRegular size={14} aria-hidden="true" />
              {t('project.back')}
            </button>
            <h1 ref={titleRef} tabIndex={-1} className={css.pageTitle}>{scene.id}</h1>
            <p className={css.detailDescription}>{scene.description}</p>
            <p className={css.cardSource}>
              {t('card.source', { upstream: scene.upstream, commit: scene.commit.slice(0, SHORT_COMMIT_LENGTH) })}
            </p>
          </header>

          {referenceImages.length === 0 ? null : (
            <section className={css.section} aria-label={t('gallery.reference.title')}>
              <h2 className={css.sectionTitle}>
                {t('gallery.reference.title')}
                <span className={css.sectionCount} aria-hidden="true">{referenceImages.length}</span>
              </h2>
              <ul className={css.thumbGrid}>
                {referenceImages.map((image, index) => (
                  <li key={image.path}>
                    <button
                      type="button"
                      className={css.thumb}
                      aria-label={image.open}
                      onClick={(event) => { openViewer(referenceImages, index, event.currentTarget) }}
                    >
                      <img
                        className={css.thumbImage}
                        src={sceneImageUrl(scene.id, image.path)}
                        alt=""
                        loading="lazy"
                        decoding="async"
                      />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {gateGroups.length === 0 ? null : (
            <section className={css.section} aria-label={t('gallery.gates.title')}>
              <h2 className={css.sectionTitle}>
                <button
                  type="button"
                  className={css.sectionToggle}
                  aria-expanded={gatesOpen}
                  aria-controls={gatesOpen ? gatesId : undefined}
                  onClick={() => { setGatesOpen(open => !open) }}
                >
                  {gatesOpen
                    ? <IconChevronDownOutlineRegular size={14} aria-hidden="true" />
                    : <IconChevronRightOutlineRegular size={14} aria-hidden="true" />}
                  {t('gallery.gates.title')}
                  <span className={css.sectionCount} aria-hidden="true">{gateCount}</span>
                </button>
              </h2>
              {!gatesOpen ? null : (
                <div id={gatesId} className={css.gateGroups}>
                  {gateGroups.map((group, groupIndex) => (
                    <section
                      key={group.phase}
                      className={css.gateGroup}
                      aria-labelledby={`${gatesId}-${groupIndex}`}
                    >
                      <h3 id={`${gatesId}-${groupIndex}`} className={css.gateGroupTitle}>
                        {group.phase}
                        <span className={css.sectionCount} aria-hidden="true">{group.images.length}</span>
                      </h3>
                      <ul className={css.thumbGrid}>
                        {group.images.map((image, index) => (
                          <li key={image.path}>
                            <button
                              type="button"
                              className={css.thumb}
                              aria-label={image.open}
                              onClick={(event) => { openViewer(group.images, index, event.currentTarget) }}
                            >
                              <img
                                className={css.thumbImage}
                                src={sceneImageUrl(scene.id, image.path)}
                                alt=""
                                loading="lazy"
                                decoding="async"
                              />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
              )}
            </section>
          )}

          <ShowcaseSection sceneId={scene.id} displaySteps={scene.displaySteps} t={t} />

          {current === undefined || viewer === null ? null : (
            <ImageLightbox
              src={sceneImageUrl(scene.id, current.path)}
              alt={current.alt}
              labels={{ dialog: t('viewer.dialog'), close: t('viewer.close') }}
              navigation={viewerTotal > 1
                ? {
                  previous: t('viewer.previous'),
                  next: t('viewer.next'),
                  position: t('viewer.position', { index: viewer.index + 1, total: viewerTotal }),
                  onPrevious: () => { step(-1) },
                  onNext: () => { step(1) },
                }
                : undefined}
              returnFocus={viewer.origin}
              onClose={closeViewer}
            />
          )}
        </div>
      </div>
    </section>
  )
}
