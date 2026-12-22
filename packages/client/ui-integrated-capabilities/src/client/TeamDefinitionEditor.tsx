/** Form for creating, editing and removing named team definitions in settings. */

import { useState } from 'react'
import type { ReactNode } from 'react'
import css from './CapabilitiesSection.module.css'
import type { TeamDefinitionDraft, TeamMemberDraft } from './capabilities-controller.ts'
import type { CapabilitiesLocaleKey } from './locales.ts'

/** Boundary keys understood by the Team service, in display order. */
const BOUNDARY_FIELDS = [
  { key: 'maxMembers', label: 'team.maxMembers' },
  { key: 'maxParallel', label: 'team.maxParallel' },
  { key: 'wallClockMs', label: 'team.wallClockMs' },
  { key: 'maxTurnsPerMember', label: 'team.maxTurnsPerMember' },
  { key: 'maxMessageBytes', label: 'team.maxMessageBytes' },
  { key: 'maxUnreadBytes', label: 'team.maxUnreadBytes' },
] as const satisfies readonly { readonly key: string; readonly label: CapabilitiesLocaleKey }[]

/** Matches the Team service's definition-name rule. */
const DEFINITION_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u

/** Localized text function supplied by the slot renderer. */
type Translate = (key: CapabilitiesLocaleKey, params?: Record<string, string | number>) => string

/** Editable copy of one definition, with text inputs for optional numbers. */
interface Draft {
  readonly name: string
  readonly members: readonly TeamMemberDraft[]
  readonly boundaries: Readonly<Record<string, string>>
}

/** Convert a persisted definition into its editable draft. */
function toDraft(definition: TeamDefinitionDraft): Draft {
  return {
    name: definition.name,
    members: definition.members.map(member => ({ ...member })),
    boundaries: Object.fromEntries(Object.entries(definition.boundaries).map(([key, value]) => [key, String(value)])),
  }
}

/** Convert an editable draft back into a persisted definition. */
function fromDraft(draft: Draft): TeamDefinitionDraft | undefined {
  const name = draft.name.trim()
  if (!DEFINITION_NAME.test(name)) return undefined
  const members: TeamMemberDraft[] = []
  for (const member of draft.members) {
    const category = member.category.trim()
    const prompt = member.prompt.trim()
    const provider = member.provider?.trim() ?? ''
    const model = member.model?.trim() ?? ''
    if (category.length === 0 || prompt.length === 0) return undefined
    if ((provider.length === 0) !== (model.length === 0)) return undefined
    members.push({
      category,
      prompt,
      ...provider ? { provider } : {},
      ...model ? { model } : {},
    })
  }
  const boundaries: Record<string, number> = {}
  for (const [key, text] of Object.entries(draft.boundaries)) {
    const trimmed = text.trim()
    if (trimmed.length === 0) continue
    if (!BOUNDARY_FIELDS.some(field => field.key === key)) return undefined
    const value = Number(trimmed)
    if (!Number.isSafeInteger(value) || value < 1) return undefined
    boundaries[key] = value
  }
  return { name, members, boundaries }
}

/** Editor props. */
export interface TeamDefinitionEditorProps {
  /** Localized copy. */
  readonly t: Translate
  /** Definitions currently saved in settings. */
  readonly definitions: readonly TeamDefinitionDraft[]
  /** Whether edits are locked while a Host write is running. */
  readonly disabled: boolean
  /** Persist the full replacement definition list. */
  readonly onSave: (definitions: readonly TeamDefinitionDraft[]) => void
}

/**
 * Render the named team definition list and its add/edit form.
 * @param props - copy, current definitions, lock state, and save callback.
 * @returns the editor.
 */
export function TeamDefinitionEditor(props: TeamDefinitionEditorProps): ReactNode {
  const { t, definitions, disabled, onSave } = props
  const [draft, setDraft] = useState<Draft | null>(null)
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [invalid, setInvalid] = useState(false)
  const locked = disabled

  const startAdd = (): void => {
    setEditingIndex(-1)
    setInvalid(false)
    setDraft({ name: '', members: [], boundaries: {} })
  }
  const startEdit = (index: number): void => {
    const definition = definitions[index]
    if (definition === undefined) return
    setEditingIndex(index)
    setInvalid(false)
    setDraft(toDraft(definition))
  }
  const cancel = (): void => {
    setDraft(null)
    setEditingIndex(null)
    setInvalid(false)
  }
  const save = (): void => {
    if (draft === null) return
    const next = fromDraft(draft)
    if (next === undefined || definitions.some((item, index) => index !== editingIndex && item.name === next.name)) {
      setInvalid(true)
      return
    }
    const updated = definitions
      .filter((_, index) => index !== editingIndex)
      .concat(next)
      .sort((left, right) => left.name.localeCompare(right.name))
    onSave(updated)
    cancel()
  }
  const remove = (index: number): void => {
    onSave(definitions.filter((_, item) => item !== index))
  }
  const patchMember = (index: number, patch: Partial<TeamMemberDraft>): void => {
    if (draft === null) return
    const members = draft.members.map((member, item) => item === index ? { ...member, ...patch } : member)
    setDraft({ ...draft, members })
  }

  return (
    <div className={css.editor}>
      <div className={css.definitionList}>
        {definitions.length === 0 ? <p className={css.hint}>{t('team.emptyDefinitions')}</p> : null}
        {definitions.map((definition, index) => (
          <div key={definition.name} className={css.definitionRow}>
            <div className={css.rowText}>
              <span className={css.definitionName}>{definition.name}</span>
              <span className={css.definitionMeta}>{t('team.memberCount', { count: definition.members.length })}</span>
            </div>
            <div className={css.rowActions}>
              <button type="button" className={css.button} disabled={locked} onClick={() => { startEdit(index) }}>
                {t('team.editDefinition')}
              </button>
              <button type="button" className={css.button} disabled={locked} onClick={() => { remove(index) }}>
                {t('team.deleteDefinition')}
              </button>
            </div>
          </div>
        ))}
      </div>
      {draft === null ? (
        <div>
          <button type="button" className={css.button} disabled={locked} onClick={startAdd}>
            {t('team.addDefinition')}
          </button>
        </div>
      ) : (
        <div className={css.editor}>
          {invalid ? <p className={css.error}>{t('status.invalidDefinition')}</p> : null}
          <label className={css.field}>
            <span className={css.fieldLabel}>{t('team.name')}</span>
            <input
              className={css.input}
              value={draft.name}
              disabled={locked}
              onChange={(event) => { setDraft({ ...draft, name: event.target.value }) }}
            />
          </label>
          <div className={css.subheading}>{t('team.members')}</div>
          {draft.members.map((member, index) => (
            <div key={index} className={css.memberRow}>
              <div className={css.grid}>
                <label className={css.field}>
                  <span className={css.fieldLabel}>{t('team.category')}</span>
                  <input
                    className={css.input}
                    value={member.category}
                    disabled={locked}
                    onChange={(event) => { patchMember(index, { category: event.target.value }) }}
                  />
                </label>
                <label className={css.field}>
                  <span className={css.fieldLabel}>{t('team.provider')}</span>
                  <input
                    className={css.input}
                    value={member.provider ?? ''}
                    disabled={locked}
                    onChange={(event) => { patchMember(index, { provider: event.target.value }) }}
                  />
                </label>
                <label className={css.field}>
                  <span className={css.fieldLabel}>{t('team.model')}</span>
                  <input
                    className={css.input}
                    value={member.model ?? ''}
                    disabled={locked}
                    onChange={(event) => { patchMember(index, { model: event.target.value }) }}
                  />
                </label>
              </div>
              <label className={css.field}>
                <span className={css.fieldLabel}>{t('team.prompt')}</span>
                <input
                  className={css.input}
                  value={member.prompt}
                  disabled={locked}
                  onChange={(event) => { patchMember(index, { prompt: event.target.value }) }}
                />
              </label>
              <div>
                <button
                  type="button"
                  className={css.button}
                  disabled={locked}
                  onClick={() => { setDraft({ ...draft, members: draft.members.filter((_, item) => item !== index) }) }}
                >
                  {t('team.removeMember')}
                </button>
              </div>
            </div>
          ))}
          <div>
            <button
              type="button"
              className={css.button}
              disabled={locked}
              onClick={() => { setDraft({ ...draft, members: [...draft.members, { category: '', prompt: '' }] }) }}
            >
              {t('team.addMember')}
            </button>
          </div>
          <div className={css.subheading}>{t('team.boundaries')}</div>
          <div className={css.grid}>
            {BOUNDARY_FIELDS.map(field => (
              <label key={field.key} className={css.field}>
                <span className={css.fieldLabel}>{t(field.label)}</span>
                <input
                  className={css.input}
                  inputMode="numeric"
                  value={draft.boundaries[field.key] ?? ''}
                  disabled={locked}
                  onChange={(event) => {
                    setDraft({ ...draft, boundaries: { ...draft.boundaries, [field.key]: event.target.value } })
                  }}
                />
              </label>
            ))}
          </div>
          <div className={css.rowActions}>
            <button type="button" className={css.button} disabled={locked} onClick={save}>
              {t('team.saveDefinition')}
            </button>
            <button type="button" className={css.button} disabled={locked} onClick={cancel}>
              {t('team.cancel')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
