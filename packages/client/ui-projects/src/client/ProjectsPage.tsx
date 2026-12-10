/**
 * The Projects page: one card per scene project the packaged scene library declares, in
 * manifest order.
 *
 * The page reads the listing through its injected read state when it opens. A successful read
 * with no scene shows the localized empty state; a failed read shows a localized error with
 * Retry and no list. Every label, empty state, and error message comes from the `projects`
 * dictionary; scene names, descriptions, upstream repositories, and commits stay exactly as
 * the manifest states them.
 *
 * @module @deepseek-ai/dsh-client-ui-projects/src/client/ProjectsPage
 */

import { useCallback, useState } from 'react'
import {
  Button, IconFolderOpenOutlineRegular, IconRefreshOutlineRegular, IconWarningOutlineRegular, StateDot,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type { ProjectsInjected, ProjectsSnapshot } from './projects-source.ts'
import { ProjectGallery } from './ProjectGallery.tsx'
import { sceneImageUrl } from './scene-images.ts'
import css from './ProjectsPage.module.css'

/** Props the page composes from the framework, its injected read state, and the dictionary. */
export type ProjectsPageProps =
  & PropsRuntime<'main'>
  & InjectFace<ProjectsInjected>
  & PropsLocale<'projects'>

/** Short form of a pinned commit, as the card's source line states it. */
const SHORT_COMMIT_LENGTH = 7

/**
 * Render the scene project list with its loading, empty, and failure states.
 * @param props - the framework share, the injected read state, and the localized copy.
 * @returns the Projects page.
 */
export function ProjectsPage({ useProjects, retry, t }: ProjectsPageProps) {
  const state: ProjectsSnapshot = useProjects(snapshot => snapshot)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = state.status === 'ready'
    ? state.scenes.find(scene => scene.id === selectedId)
    : undefined
  const back = useCallback((): void => { setSelectedId(null) }, [])
  if (selected !== undefined) {
    return <ProjectGallery scene={selected} onBack={back} t={t} />
  }
  return (
    <section className={css.page} aria-busy={state.status === 'loading'}>
      <div className={css.pageScroll}>
        <div className={css.pageContent}>
          <header className={css.pageHeading}>
            <h1 className={css.pageTitle}>{t('page.title')}</h1>
          </header>
          {state.status === 'loading'
            ? (
              <div className={css.state} role="status" aria-label={t('loading')}>
                <StateDot state="ongoing" size={24} />
              </div>
            )
            : state.status === 'error'
              ? (
                <div className={css.state} role="alert">
                  <IconWarningOutlineRegular size={24} className={css.stateGlyph} aria-hidden="true" />
                  <h2 className={css.stateTitle}>{t('error.title')}</h2>
                  <p className={css.stateBody}>{t('error.body')}</p>
                  <Button
                    className={css.stateAction}
                    variant="outline"
                    size="sm"
                    icon={<IconRefreshOutlineRegular size={13} aria-hidden="true" />}
                    onClick={retry}
                  >
                    {t('error.retry')}
                  </Button>
                </div>
              )
              : state.scenes.length === 0
                ? (
                  <div className={css.state}>
                    <IconFolderOpenOutlineRegular size={24} className={css.stateGlyph} aria-hidden="true" />
                    <h2 className={css.stateTitle}>{t('empty.title')}</h2>
                    <p className={css.stateBody}>{t('empty.body')}</p>
                  </div>
                )
                : (
                  <ul className={css.grid} aria-label={t('list.aria')}>
                    {state.scenes.map(scene => (
                      <li key={scene.id} className={css.card}>
                        <img
                          className={css.preview}
                          src={sceneImageUrl(scene.id, scene.preview)}
                          alt={t('card.previewAlt', { name: scene.id })}
                          loading="lazy"
                          decoding="async"
                        />
                        <div className={css.cardBody}>
                          <h2 className={css.cardName}>
                            <button
                              type="button"
                              className={css.cardOpen}
                              aria-label={t('card.open', { name: scene.id })}
                              onClick={() => { setSelectedId(scene.id) }}
                            >
                              {scene.id}
                            </button>
                          </h2>
                          <p className={css.cardDescription}>{scene.description}</p>
                          <p className={css.cardSource}>
                            {t('card.source', { upstream: scene.upstream, commit: scene.commit.slice(0, SHORT_COMMIT_LENGTH) })}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
        </div>
      </div>
    </section>
  )
}
