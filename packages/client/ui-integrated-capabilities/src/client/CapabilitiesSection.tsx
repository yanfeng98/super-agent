/** Settings page exposing the three integrated capabilities and their Host state. */

import type { ReactNode } from 'react'
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import css from './CapabilitiesSection.module.css'
import type { CapabilitiesFace } from './capabilities-controller.ts'
import { TeamDefinitionEditor } from './TeamDefinitionEditor.tsx'

/** Props bound by the settings section factory. */
export type CapabilitiesSectionProps =
  PropsRuntime<'settings.section'>
  & PropsLocale<'settings.integratedCapabilities'>
  & InjectFace<CapabilitiesFace>

/**
 * Render the integrated capabilities settings page.
 * @param props - composed slot props, localized copy, and the controller face.
 * @returns the page.
 */
export function CapabilitiesSection(props: CapabilitiesSectionProps): ReactNode {
  const { t, useCapabilities, setMemoryEnabled, setWorkflowEnabled, setTeamDefaultEnabled, saveTeamDefinitions } = props
  const state = useCapabilities(snapshot => snapshot)
  const locked = state.loading || state.busy

  return (
    <div className={css.page}>
      <div className={css.intro}>
        <h2 className={css.title}>{t('section.label')}</h2>
        <p className={css.description}>{t('section.description')}</p>
      </div>
      {state.loading ? <p className={css.hint}>{t('status.loading')}</p> : null}
      {state.errorKey !== undefined ? (
        <p className={css.error}>
          {t(state.errorKey)}
          {state.errorDetail === undefined ? null : ` ${state.errorDetail}`}
        </p>
      ) : null}
      <section className={css.card}>
        <div className={css.row}>
          <div className={css.rowText}>
            <h3 className={css.rowTitle}>{t('memory.title')}</h3>
            <p className={css.hint}>
              {state.memoryAvailable ? t('memory.description') : t('status.memoryUnavailable')}
            </p>
          </div>
          <Switch
            checked={state.memoryEnabled}
            label={t('memory.toggle')}
            disabled={locked || !state.memoryAvailable}
            onChange={setMemoryEnabled}
          />
        </div>
      </section>
      <section className={css.card}>
        <div className={css.row}>
          <div className={css.rowText}>
            <h3 className={css.rowTitle}>{t('workflow.title')}</h3>
            <p className={css.hint}>
              {state.workflowAvailable ? t('workflow.description') : t('status.workflowUnavailable')}
            </p>
          </div>
          <Switch
            checked={state.workflowEnabled}
            label={t('workflow.toggle')}
            disabled={locked || !state.workflowAvailable}
            onChange={setWorkflowEnabled}
          />
        </div>
      </section>
      <section className={css.card}>
        <div className={css.row}>
          <div className={css.rowText}>
            <h3 className={css.rowTitle}>{t('team.title')}</h3>
            <p className={css.hint}>{t('team.description')}</p>
          </div>
          <Switch
            checked={state.teamDefaultEnabled}
            label={t('team.defaultEnabled')}
            disabled={locked || !state.teamWritable}
            onChange={setTeamDefaultEnabled}
          />
        </div>
        <p className={css.hint}>{t('team.defaultEnabledHint')}</p>
        <h4 className={css.subheading}>{t('team.definitions')}</h4>
        <p className={css.hint}>{t('team.definitionsHint')}</p>
        {state.teamWritable ? null : <p className={css.hint}>{t('status.teamUnavailable')}</p>}
        <TeamDefinitionEditor
          t={t}
          definitions={state.teamDefinitions}
          disabled={locked || !state.teamWritable}
          onSave={saveTeamDefinitions}
        />
      </section>
    </div>
  )
}
