/**
 * Models settings fallback-chain section and editor.
 *
 * Chains are stored in the LLM runtime's `fallbackChains` settings field. The
 * section lists configured chains, edits one chain at a time in a local draft,
 * and writes the complete ordered list through `settings.mutate` with the
 * revision the editor opened at. A rename changes only the display name; the
 * stable identifier stays fixed after creation.
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { ModelCatalog } from '@deepseek-ai/dsh-api-settings-controller/types'
import type { SettingsNamespaceView } from '@deepseek-ai/dsh-api-remotes/client'
import { validateFallbackChains } from '@deepseek-ai/dsh-llm/fallback-chain'
import type { FallbackChainEntrySpec, FallbackChainSpec } from '@deepseek-ai/dsh-llm/types'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import {
  Button, IconChevronDownOutlineRegular, IconChevronUpOutlineRegular, IconPlusOutlineRegular, IconTrashOutlineRegular, Modal,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ModelsOperations } from './operations.ts'
import type { SettingsSchemaOperations } from './schema-operations.ts'
import type { ModelsKey } from './locales.ts'
import { useInvalidFocus } from './useInvalidFocus.ts'
import { EditorFooter } from './EditorFooter.tsx'
import styles from './ModelsSection.module.css'

/** Settings namespace owning the live fallback-chain list. */
export const FALLBACK_CHAINS_NS = 'llm'

/** Settings field carrying the ordered fallback-chain list. */
export const FALLBACK_CHAINS_FIELD = 'fallbackChains'

/** One editable fallback entry in a chain draft. */
export interface FallbackChainDraftEntry {
  provider: string
  model: string
  reasoningEffort: string
}

/** Editable draft of one fallback chain. */
export interface FallbackChainDraft {
  id: string
  name: string
  retryLimit: string
  entries: FallbackChainDraftEntry[]
}

/** Field-level refusal messages for one chain draft. */
export interface FallbackChainFieldErrors {
  id?: string
  name?: string
  retryLimit?: string
  entries?: string
  entry?: Readonly<Record<number, { provider?: string; model?: string; reasoningEffort?: string }>>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stringField(value: Record<string, unknown>, key: string): string {
  const field = value[key]
  return typeof field === 'string' ? field : ''
}

/**
 * Read the current fallback-chain list from the settings namespace value.
 * @param schema - settings schema operations.
 * @param namespace - live `llm` namespace view.
 * @returns configured chains in stored order.
 */
export function chainsFromNamespace(
  schema: SettingsSchemaOperations,
  namespace: SettingsNamespaceView,
): FallbackChainSpec[] {
  const raw = schema.getPath(namespace.value, [FALLBACK_CHAINS_FIELD])
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    if (!isRecord(item)) return []
    const entriesRaw = item['entries']
    const entries: FallbackChainEntrySpec[] = Array.isArray(entriesRaw)
      ? entriesRaw.flatMap((entry) => {
        if (!isRecord(entry)) return []
        const reasoningEffort = entry['reasoningEffort']
        return [{
          provider: stringField(entry, 'provider'),
          model: stringField(entry, 'model'),
          ...typeof reasoningEffort === 'string' ? { reasoningEffort } : {},
        }]
      })
      : []
    const retryLimit = item['retryLimit']
    return [{
      id: stringField(item, 'id'),
      name: stringField(item, 'name'),
      entries,
      ...typeof retryLimit === 'number' ? { retryLimit } : {},
    }]
  })
}

/** @returns a blank entry draft. */
export function emptyChainEntry(): FallbackChainDraftEntry {
  return { provider: '', model: '', reasoningEffort: '' }
}

/** @returns a new chain draft starting with the two required entries. */
export function createChainDraft(): FallbackChainDraft {
  return { id: '', name: '', retryLimit: '', entries: [emptyChainEntry(), emptyChainEntry()] }
}

/**
 * Convert a configured chain into its editable draft.
 * @param chain - stored chain.
 * @returns a detached draft carrying the stored values.
 */
export function chainDraftFromSpec(chain: FallbackChainSpec): FallbackChainDraft {
  return {
    id: chain.id,
    name: chain.name,
    retryLimit: chain.retryLimit === undefined ? '' : String(chain.retryLimit),
    entries: chain.entries.map(entry => ({
      provider: entry.provider,
      model: entry.model,
      reasoningEffort: entry.reasoningEffort ?? '',
    })),
  }
}

/** Result of validating one drafted chain. */
export interface FallbackChainDraftValidation {
  /** Field-level messages for the draft. */
  errors: FallbackChainFieldErrors
  /** Trimmed spec when the draft is valid. */
  spec?: FallbackChainSpec
}

/**
 * Validate one chain draft against the other stored chains.
 * @param draft - drafted chain fields.
 * @param otherChains - configured chains excluding this draft's slot.
 * @param t - section copy.
 * @returns field messages and the trimmed spec when valid.
 */
export function validateFallbackChainDraft(
  draft: FallbackChainDraft,
  otherChains: readonly FallbackChainSpec[],
  t: (key: ModelsKey) => string,
): FallbackChainDraftValidation {
  const errors: FallbackChainFieldErrors = {}
  const entryErrors: Record<number, { provider?: string; model?: string; reasoningEffort?: string }> = {}
  const retryText = draft.retryLimit.trim()
  let retryLimit: number | undefined
  if (retryText.length > 0) {
    if (!/^\d+$/.test(retryText) || !Number.isSafeInteger(Number(retryText))) {
      errors.retryLimit = t('chainRetryLimitInvalid')
    } else {
      retryLimit = Number(retryText)
    }
  }
  const spec: FallbackChainSpec = {
    id: draft.id.trim(),
    name: draft.name.trim(),
    entries: draft.entries.map(entry => ({
      provider: entry.provider.trim(),
      model: entry.model.trim(),
      ...entry.reasoningEffort.trim().length === 0 ? {} : { reasoningEffort: entry.reasoningEffort.trim() },
    })),
    ...retryLimit === undefined ? {} : { retryLimit },
  }
  const issues = validateFallbackChains([...otherChains, spec]).filter(issue => issue.chainIndex === otherChains.length)
  for (const issue of issues) {
    switch (issue.code) {
      case 'id-required':
        errors.id = t('chainIdRequired')
        break
      case 'id-duplicate':
        errors.id = t('chainIdDuplicate')
        break
      case 'name-required':
        errors.name = t('chainNameRequired')
        break
      case 'name-duplicate':
        errors.name = t('chainNameDuplicate')
        break
      case 'retry-limit-invalid':
        errors.retryLimit = t('chainRetryLimitInvalid')
        break
      case 'entries-minimum':
        errors.entries = t('chainEntriesMinimum')
        break
      case 'provider-required':
      case 'model-required':
      case 'reasoning-effort-blank':
      case 'entry-duplicate': {
        const position = issue.entryIndex ?? 0
        const entry = entryErrors[position] ?? {}
        if (issue.code === 'provider-required') entry.provider = t('chainProviderRequired')
        else if (issue.code === 'model-required') entry.model = t('chainModelRequired')
        else if (issue.code === 'entry-duplicate') entry.model = t('chainEntryDuplicate')
        entryErrors[position] = entry
        break
      }
    }
  }
  if (Object.keys(entryErrors).length > 0) errors.entry = entryErrors
  const valid = errors.id === undefined && errors.name === undefined && errors.retryLimit === undefined
    && errors.entries === undefined && errors.entry === undefined
  return valid ? { errors, spec } : { errors }
}

/** One provider, model, or effort selectable in an entry. */
interface Choice {
  readonly id: string
  readonly name: string
}

function providerChoices(catalog: ModelCatalog | null, current: string): Choice[] {
  const choices = (catalog?.groups ?? []).map(group => ({ id: group.id, name: group.name }))
  if (current.length > 0 && !choices.some(choice => choice.id === current)) {
    choices.push({ id: current, name: current })
  }
  return choices
}

function modelChoices(catalog: ModelCatalog | null, provider: string, current: string): Choice[] {
  const group = catalog?.groups.find(candidate => candidate.id === provider)
  const choices = (group?.models ?? []).map(model => ({ id: model.id, name: model.name }))
  if (current.length > 0 && !choices.some(choice => choice.id === current)) {
    choices.push({ id: current, name: current })
  }
  return choices
}

function effortChoices(catalog: ModelCatalog | null, provider: string, model: string, current: string): Choice[] {
  const found = catalog?.groups.find(group => group.id === provider)?.models.find(entry => entry.id === model)
  const choices = (found?.reasoning?.efforts ?? []).map(effort => ({ id: effort.id, name: effort.name }))
  if (current.length > 0 && !choices.some(choice => choice.id === current)) {
    choices.push({ id: current, name: current })
  }
  return choices
}

function chainsValue(chains: readonly FallbackChainSpec[]): JsonValue {
  return chains.map(chain => ({
    id: chain.id,
    name: chain.name,
    entries: chain.entries.map(entry => ({
      provider: entry.provider,
      model: entry.model,
      ...entry.reasoningEffort === undefined ? {} : { reasoningEffort: entry.reasoningEffort },
    })),
    ...chain.retryLimit === undefined ? {} : { retryLimit: chain.retryLimit },
  }))
}

function chainCopy(template: string, chain: string): string {
  return template.replace('{chain}', () => chain)
}

function positionCopy(template: string, position: number): string {
  return template.replace('{position}', () => String(position))
}

/** Props of {@link FallbackChainEditor}. */
export interface FallbackChainEditorProps {
  /** All chains currently stored, in order. */
  chains: readonly FallbackChainSpec[]
  /** Position of the chain being edited, or undefined for a new chain. */
  editingIndex?: number | undefined
  /** Initial stored chain when editing. */
  initial?: FallbackChainSpec | undefined
  /** Revision the draft opened at for conflict fencing. */
  openedRevision: number
  /** Shared model catalog for provider, model, and effort choices. */
  catalog: ModelCatalog | null
  /** Host settings operations. */
  operations: ModelsOperations
  /** Section copy. */
  t: (key: ModelsKey) => string
  /** Disable every control (read-only deployment or pending write). */
  readOnly: boolean
  /** Dismiss the editor; `name` is the saved chain's display name after a write. */
  onClose: (changed: boolean, name?: string) => void
}

/**
 * Edit or create one fallback chain without touching other stored chains.
 * @param props - chain list, draft identity, catalog, operations, and copy.
 * @returns the editor card.
 */
export function FallbackChainEditor(props: FallbackChainEditorProps): ReactNode {
  const { chains, editingIndex, initial, catalog, operations, t, readOnly, onClose, openedRevision } = props
  const uid = useId()
  // The write is fenced to the revision the card opened at; a background
  // snapshot refresh updates the namespace prop but must surface a conflict
  // instead of silently overwriting the concurrent edit.
  const [expectedRevision] = useState(openedRevision)
  const [draft, setDraft] = useState<FallbackChainDraft>(() => initial === undefined ? createChainDraft() : chainDraftFromSpec(initial))
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | undefined>()
  const card = useInvalidFocus(attempt)
  const disabled = readOnly || busy
  const editing = editingIndex !== undefined && initial !== undefined
  const otherChains = useMemo(
    () => editing ? chains.filter((_chain, index) => index !== editingIndex) : chains,
    [chains, editing, editingIndex],
  )
  const validation = useMemo(
    () => validateFallbackChainDraft(draft, otherChains, t),
    [draft, otherChains, t],
  )
  const errors = validation.errors
  const shown = attempt > 0 ? errors : {}
  const entryErrors = shown.entry ?? {}

  const clearFailure = useCallback((): void => { setFailure(undefined) }, [])

  const patchDraft = useCallback((update: (current: FallbackChainDraft) => FallbackChainDraft): void => {
    clearFailure()
    setDraft(update)
  }, [clearFailure])

  const setField = useCallback((field: 'id' | 'name' | 'retryLimit', value: string): void => {
    patchDraft(current => ({ ...current, [field]: value }))
  }, [patchDraft])

  const patchEntry = useCallback((index: number, patch: Partial<FallbackChainDraftEntry>): void => {
    patchDraft(current => ({
      ...current,
      entries: current.entries.map((entry, position) => position === index ? { ...entry, ...patch } : entry),
    }))
  }, [patchDraft])

  const changeProvider = useCallback((index: number, provider: string): void => {
    patchEntry(index, { provider, model: '', reasoningEffort: '' })
  }, [patchEntry])

  const changeModel = useCallback((index: number, provider: string, model: string): void => {
    if (catalog === null) {
      patchEntry(index, { model })
      return
    }
    const current = draft.entries[index]?.reasoningEffort ?? ''
    const supported = effortChoices(catalog, provider, model, '').some(choice => choice.id === current)
    patchEntry(index, {
      model,
      reasoningEffort: supported ? current : '',
    })
  }, [catalog, draft.entries, patchEntry])

  const moveEntry = useCallback((index: number, delta: -1 | 1): void => {
    const target = index + delta
    patchDraft((current) => {
      if (target < 0 || target >= current.entries.length) return current
      const entries = [...current.entries]
      const moved = entries[index]
      const replaced = entries[target]
      if (moved === undefined || replaced === undefined) return current
      entries[index] = replaced
      entries[target] = moved
      return { ...current, entries }
    })
  }, [patchDraft])

  const addEntry = useCallback((): void => {
    patchDraft(current => ({ ...current, entries: [...current.entries, emptyChainEntry()] }))
  }, [patchDraft])

  const removeEntry = useCallback((index: number): void => {
    patchDraft(current => ({ ...current, entries: current.entries.filter((_entry, position) => position !== index) }))
  }, [patchDraft])

  const submit = useCallback((): void => {
    if (disabled) return
    const result = validateFallbackChainDraft(draft, otherChains, t)
    if (result.spec === undefined) {
      setAttempt(value => value + 1)
      return
    }
    const spec = result.spec
    const next = editing
      ? chains.map((chain, index) => index === editingIndex ? spec : chain)
      : [...chains, spec]
    setBusy(true)
    setFailure(undefined)
    void operations.writeSettings(
      FALLBACK_CHAINS_NS,
      [{ op: 'set', path: [FALLBACK_CHAINS_FIELD], value: chainsValue(next) }],
      expectedRevision,
    ).then((written) => {
      if (written.kind === 'conflict') {
        setFailure(t('conflict'))
        return
      }
      if (written.kind !== 'written') {
        setFailure(written.message)
        return
      }
      onClose(true, spec.name)
    }).finally(() => { setBusy(false) })
  }, [chains, disabled, draft, editing, editingIndex, expectedRevision, onClose, operations, otherChains, t])
  const cancel = useCallback((): void => { onClose(false) }, [onClose])

  const invalidProps = (invalid: boolean, errorId: string, describedBy?: string): {
    'aria-invalid'?: true
    'aria-describedby'?: string
  } => {
    if (!invalid) return describedBy === undefined ? {} : { 'aria-describedby': describedBy }
    return {
      'aria-invalid': true,
      'aria-describedby': describedBy === undefined ? errorId : `${describedBy} ${errorId}`,
    }
  }

  const idError = shown.id
  const nameError = shown.name
  const retryError = shown.retryLimit
  const entriesError = shown.entries
  const idInput = `${uid}-id`
  const idErrorId = `${uid}-id-error`
  const nameInput = `${uid}-name`
  const nameErrorId = `${uid}-name-error`
  const retryInput = `${uid}-retry`
  const retryHelp = `${uid}-retry-help`
  const retryErrorId = `${uid}-retry-error`
  const entriesErrorId = `${uid}-entries-error`
  let identifierField: ReactNode
  if (editing) {
    identifierField = (
      <div className={styles['field']}>
        <label className={styles['fieldLabel']} htmlFor={idInput}>{t('chainIdentifier')}</label>
        <input
          id={idInput}
          className={styles['input']}
          type="text"
          value={draft.id}
          readOnly
          aria-describedby={`${uid}-id-help`}
          disabled={disabled}
        />
        <span id={`${uid}-id-help`} className={styles['advancedHint']}>{t('chainIdentifierHelp')}</span>
      </div>
    )
  } else {
    identifierField = (
      <div className={styles['field']}>
        <label className={styles['fieldLabel']} htmlFor={idInput}>{t('chainIdentifier')}</label>
        <input
          id={idInput}
          className={styles['input']}
          type="text"
          value={draft.id}
          disabled={disabled}
          {...invalidProps(idError !== undefined, idErrorId)}
          onChange={(event) => { setField('id', event.target.value) }}
        />
        {idError === undefined ? null : <p id={idErrorId} className={styles['error']}>{idError}</p>}
      </div>
    )
  }

  return (
    <div ref={card} className={styles['addCard']}>
      <div className={styles['editor']}>
        <div className={styles['editorHeader']}>
          <span className={styles['editorTitle']}>{t(editing ? 'editFallbackChainTitle' : 'createFallbackChain')}</span>
        </div>
        {identifierField}
        <div className={styles['field']}>
          <label className={styles['fieldLabel']} htmlFor={nameInput}>{t('chainName')}</label>
          <input
            id={nameInput}
            className={styles['input']}
            type="text"
            value={draft.name}
            disabled={disabled}
            {...invalidProps(nameError !== undefined, nameErrorId)}
            onChange={(event) => { setField('name', event.target.value) }}
          />
          {nameError === undefined ? null : <p id={nameErrorId} className={styles['error']}>{nameError}</p>}
        </div>
        <div className={styles['field']}>
          <label className={styles['fieldLabel']} htmlFor={retryInput}>{t('chainRetryLimit')}</label>
          <input
            id={retryInput}
            className={styles['input']}
            type="text"
            inputMode="numeric"
            value={draft.retryLimit}
            placeholder={t('chainRetryLimitPlaceholder')}
            disabled={disabled}
            {...invalidProps(retryError !== undefined, retryErrorId, retryHelp)}
            onChange={(event) => { setField('retryLimit', event.target.value) }}
          />
          <span id={retryHelp} className={styles['advancedHint']}>{t('chainRetryLimitHelp')}</span>
          {retryError === undefined ? null : <p id={retryErrorId} className={styles['error']}>{retryError}</p>}
        </div>
        <div className={styles['field']}>
          <div className={styles['fieldLabel']}>{t('chainEntries')}</div>
          {entriesError === undefined
            ? null
            : <p id={entriesErrorId} className={styles['error']}>{entriesError}</p>}
          <div className={styles['chainEntries']}>
            {draft.entries.map((entry, index) => {
              const groupId = `${uid}-entry-${index}`
              const entryError = entryErrors[index] ?? {}
              const providers = providerChoices(catalog, entry.provider)
              const models = modelChoices(catalog, entry.provider, entry.model)
              const efforts = effortChoices(catalog, entry.provider, entry.model, entry.reasoningEffort)
              const providerInputId = `${groupId}-provider`
              const modelInputId = `${groupId}-model`
              const effortInputId = `${groupId}-effort`
              const providerErrorId = `${groupId}-provider-error`
              const modelErrorId = `${groupId}-model-error`
              let providerControl: ReactNode
              if (catalog === null) {
                providerControl = (
                  <input
                    id={providerInputId}
                    className={styles['input']}
                    type="text"
                    value={entry.provider}
                    disabled={disabled}
                    {...invalidProps(entryError.provider !== undefined, providerErrorId)}
                    onChange={(event) => { changeProvider(index, event.target.value) }}
                  />
                )
              } else {
                providerControl = (
                  <select
                    id={providerInputId}
                    className={`${styles['input']} ${styles['selectInput']}`}
                    value={entry.provider}
                    disabled={disabled}
                    {...invalidProps(entryError.provider !== undefined, providerErrorId)}
                    onChange={(event) => { changeProvider(index, event.target.value) }}
                  >
                    {entry.provider.length === 0
                      ? <option value="" disabled>{t('chainSelectProvider')}</option>
                      : null}
                    {providers.map(choice => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
                  </select>
                )
              }
              let modelControl: ReactNode
              if (catalog === null) {
                modelControl = (
                  <input
                    id={modelInputId}
                    className={styles['input']}
                    type="text"
                    value={entry.model}
                    disabled={disabled}
                    {...invalidProps(entryError.model !== undefined, modelErrorId)}
                    onChange={(event) => { changeModel(index, entry.provider, event.target.value) }}
                  />
                )
              } else {
                modelControl = (
                  <select
                    id={modelInputId}
                    className={`${styles['input']} ${styles['selectInput']}`}
                    value={entry.model}
                    disabled={disabled || entry.provider.length === 0}
                    {...invalidProps(entryError.model !== undefined, modelErrorId)}
                    onChange={(event) => { changeModel(index, entry.provider, event.target.value) }}
                  >
                    {entry.model.length === 0
                      ? <option value="" disabled>{t('chainSelectModel')}</option>
                      : null}
                    {models.map(choice => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
                  </select>
                )
              }
              return (
                <div
                  key={index}
                  className={styles['chainEntry']}
                  role="group"
                  aria-labelledby={`${groupId}-title`}
                >
                  <div className={styles['chainEntryHead']}>
                    <span id={`${groupId}-title`} className={styles['chainEntryTitle']}>
                      {positionCopy(t('chainEntry'), index + 1)}
                    </span>
                    <span className={styles['chainEntryActions']}>
                      <button
                        type="button"
                        className={styles['iconButton']}
                        aria-label={positionCopy(t('chainMoveUp'), index + 1)}
                        disabled={disabled || index === 0}
                        onClick={() => { moveEntry(index, -1) }}
                      >
                        <IconChevronUpOutlineRegular aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className={styles['iconButton']}
                        aria-label={positionCopy(t('chainMoveDown'), index + 1)}
                        disabled={disabled || index === draft.entries.length - 1}
                        onClick={() => { moveEntry(index, 1) }}
                      >
                        <IconChevronDownOutlineRegular aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className={`${styles['iconButton']} ${styles['iconButtonDanger']}`}
                        aria-label={positionCopy(t('chainDeleteEntry'), index + 1)}
                        disabled={disabled}
                        onClick={() => { removeEntry(index) }}
                      >
                        <IconTrashOutlineRegular aria-hidden="true" />
                      </button>
                    </span>
                  </div>
                  <div className={styles['fieldPair']}>
                    <div className={styles['field']}>
                      <label className={styles['fieldLabel']} htmlFor={providerInputId}>{t('chainProvider')}</label>
                      {providerControl}
                      {entryError.provider === undefined
                        ? null
                        : <p id={providerErrorId} className={styles['error']}>{entryError.provider}</p>}
                    </div>
                    <div className={styles['field']}>
                      <label className={styles['fieldLabel']} htmlFor={modelInputId}>{t('chainModel')}</label>
                      {modelControl}
                      {entryError.model === undefined
                        ? null
                        : <p id={modelErrorId} className={styles['error']}>{entryError.model}</p>}
                    </div>
                  </div>
                  <div className={styles['field']}>
                    <label className={styles['fieldLabel']} htmlFor={effortInputId}>{t('chainReasoningEffort')}</label>
                    {catalog === null
                      ? (
                        <input
                          id={effortInputId}
                          className={styles['input']}
                          type="text"
                          value={entry.reasoningEffort}
                          placeholder={t('chainReasoningDefault')}
                          disabled={disabled}
                          onChange={(event) => { patchEntry(index, { reasoningEffort: event.target.value }) }}
                        />
                      )
                      : (
                        <select
                          id={effortInputId}
                          className={`${styles['input']} ${styles['selectInput']}`}
                          value={entry.reasoningEffort}
                          disabled={disabled || entry.model.length === 0}
                          onChange={(event) => { patchEntry(index, { reasoningEffort: event.target.value }) }}
                        >
                          <option value="">{t('chainReasoningDefault')}</option>
                          {efforts.map(choice => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
                        </select>
                      )}
                  </div>
                </div>
              )
            })}
          </div>
          <div>
            <button
              type="button"
              className={styles['secondaryButton']}
              disabled={disabled}
              onClick={addEntry}
            >
              <IconPlusOutlineRegular size={14} aria-hidden="true" />
              {t('chainAddEntry')}
            </button>
          </div>
        </div>
        <EditorFooter
          t={t}
          busy={busy}
          sticky
          submitDisabled={disabled}
          submitLabelKey="apply"
          submitBusyLabelKey="applying"
          onCancel={cancel}
          onSubmit={submit}
        >
          {failure === undefined ? null : <p className={styles['error']} role="alert">{failure}</p>}
        </EditorFooter>
      </div>
    </div>
  )
}

function deleteConfirmText(
  target: DeleteTarget | undefined,
  deleting: boolean,
  t: (key: ModelsKey) => string,
): string {
  if (target === undefined) return ''
  const template = deleting ? t('deletingFallbackChain') : t('deleteFallbackChainConfirm')
  return chainCopy(template, target.chain.name)
}

/** Props of {@link FallbackChainsSection}. */
export interface FallbackChainsSectionProps {
  /** Live `llm` settings namespace view. */
  namespace: SettingsNamespaceView
  /** Shared Host model catalog for entry choices; null when its read failed. */
  catalog: ModelCatalog | null
  /** Settings schema operations. */
  schema: SettingsSchemaOperations
  /** Host settings write operations. */
  operations: ModelsOperations
  /** Disable every write control (read-only deployment). */
  readOnly: boolean
  /** Section copy. */
  t: (key: ModelsKey) => string
  /** Reload the page snapshot after a committed write. */
  reload: () => Promise<void>
}

type EditorTarget =
  | { readonly kind: 'create'; readonly token: number }
  | { readonly kind: 'edit'; readonly token: number; readonly chainId: string; readonly initial: FallbackChainSpec }

interface DeleteTarget {
  readonly index: number
  readonly chain: FallbackChainSpec
  readonly revision: number
}

/**
 * Render the fallback-chain list, its editor card, and deletion confirmation.
 * @param props - namespace, catalog, operations, and copy.
 * @returns the fallback-chain section.
 */
export function FallbackChainsSection(props: FallbackChainsSectionProps): ReactNode {
  const { namespace, catalog, schema, operations, readOnly, t, reload } = props
  const uid = useId()
  const chains = useMemo(() => chainsFromNamespace(schema, namespace), [schema, namespace])
  const [editor, setEditor] = useState<EditorTarget | undefined>()
  const [savedName, setSavedName] = useState<string | undefined>()
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | undefined>()
  const [deleting, setDeleting] = useState(false)
  const [deleteFailure, setDeleteFailure] = useState<string | undefined>()
  const token = useRef(0)

  const openCreate = useCallback((): void => {
    setSavedName(undefined)
    setEditor({ kind: 'create', token: ++token.current })
  }, [])

  const openEdit = useCallback((chain: FallbackChainSpec): void => {
    setSavedName(undefined)
    setEditor({ kind: 'edit', token: ++token.current, chainId: chain.id, initial: chain })
  }, [])

  const closeEditor = useCallback((changed: boolean, name?: string): void => {
    setEditor(undefined)
    if (!changed || name === undefined) return
    void reload().then(() => { setSavedName(name) })
  }, [reload])

  const closeDelete = useCallback((): void => {
    if (deleting) return
    setDeleteTarget(undefined)
    setDeleteFailure(undefined)
  }, [deleting])

  const confirmDelete = useCallback((): void => {
    /* v8 ignore next -- the action only renders with a target and is disabled while a deletion is pending */
    if (deleteTarget === undefined || deleting) return
    const next = chains.filter((_chain, index) => index !== deleteTarget.index)
    setDeleting(true)
    setDeleteFailure(undefined)
    void operations.writeSettings(
      FALLBACK_CHAINS_NS,
      [{ op: 'set', path: [FALLBACK_CHAINS_FIELD], value: chainsValue(next) }],
      deleteTarget.revision,
    ).then((written) => {
      if (written.kind === 'conflict') {
        setDeleteFailure(t('conflict'))
        return
      }
      if (written.kind !== 'written') {
        setDeleteFailure(written.message)
        return
      }
      setDeleteTarget(undefined)
      void reload()
    }).finally(() => { setDeleting(false) })
  }, [chains, deleteTarget, deleting, operations, reload, t])

  const foundEditingIndex = editor?.kind === 'edit' ? chains.findIndex(chain => chain.id === editor.chainId) : -1
  const editingIndex = foundEditingIndex >= 0 ? foundEditingIndex : undefined
  const editingInitial = editor?.kind === 'edit' ? editor.initial : undefined
  useEffect(() => {
    if (editor?.kind === 'edit' && editingIndex === undefined) setEditor(undefined)
  }, [editor, editingIndex])

  return (
    <section className={styles['chainSection']} aria-labelledby={`${uid}-title`}>
      <div className={styles['sectionHeader']}>
        <h3 id={`${uid}-title`} className={styles['chainSectionTitle']}>{t('fallbackChains')}</h3>
        <p className={styles['intro']}>{t('fallbackChainsIntro')}</p>
      </div>
      {savedName === undefined
        ? null
        : (
          <p className={styles['savedNotice']} role="status" aria-live="polite">
            {chainCopy(t('savedFallbackChain'), savedName)}
          </p>
        )}
      {chains.length === 0
        ? <p className={styles['chainEmpty']}>{t('fallbackChainsEmpty')}</p>
        : (
          <ul className={styles['rows']}>
            {chains.map((chain, index) => {
              const open = editor?.kind === 'edit' && editor.chainId === chain.id
              return (
                <li key={`${chain.id}-${index}`} className={`${styles['rowCard']} ${open ? styles['rowCardOpen'] : ''}`}>
                  <div className={styles['rowHead']}>
                    <span className={styles['rowIdentity']}>
                      <span className={styles['rowName']}>{chain.name}</span>
                      <span className={styles['rowTag']}>{chain.id}</span>
                    </span>
                    <span className={styles['rowActions']}>
                      <button
                        type="button"
                        className={styles['secondaryButton']}
                        aria-label={chainCopy(t('editFallbackChain'), chain.name)}
                        disabled={editor !== undefined}
                        onClick={() => { openEdit(chain) }}
                      >
                        {t('edit')}
                      </button>
                      <button
                        type="button"
                        className={styles['dangerButton']}
                        aria-label={chainCopy(t('deleteFallbackChain'), chain.name)}
                        disabled={readOnly}
                        onClick={() => {
                          setSavedName(undefined)
                          setDeleteFailure(undefined)
                          setDeleteTarget({ index, chain, revision: namespace.revision })
                        }}
                      >
                        {t('remove')}
                      </button>
                    </span>
                  </div>
                  <ol className={styles['chainSummary']} aria-label={t('chainEntries')}>
                    {chain.entries.map((entry, position) => (
                      <li key={`${position}-${entry.provider}-${entry.model}`} className={styles['chainSummaryEntry']}>
                        <span>{`${entry.provider} / ${entry.model}`}</span>
                        {entry.reasoningEffort === undefined
                          ? null
                          : <span className={styles['chainSummaryEffort']}>{entry.reasoningEffort}</span>}
                      </li>
                    ))}
                  </ol>
                  {chain.retryLimit === undefined
                    ? null
                    : (
                      <span className={styles['chainSummaryEffort']}>
                        {`${t('chainRetryLimit')}: ${String(chain.retryLimit)}`}
                      </span>
                    )}
                </li>
              )
            })}
          </ul>
        )}
      {editor === undefined
        ? (
          <div className={styles['addActions']}>
            <button
              type="button"
              className={styles['addButton']}
              disabled={readOnly}
              onClick={openCreate}
            >
              <IconPlusOutlineRegular size={14} aria-hidden="true" />
              {t('addFallbackChain')}
            </button>
          </div>
        )
        : (
          <FallbackChainEditor
            key={editor.token}
            chains={chains}
            editingIndex={editingIndex}
            initial={editingInitial}
            openedRevision={namespace.revision}
            catalog={catalog}
            operations={operations}
            t={t}
            readOnly={readOnly}
            onClose={closeEditor}
          />
        )}
      <Modal
        open={deleteTarget !== undefined}
        onClose={closeDelete}
        title={deleteTarget === undefined ? '' : chainCopy(t('deleteFallbackChainTitle'), deleteTarget.chain.name)}
        closeLabel={t('close')}
        description={deleteTarget === undefined
          ? ''
          : chainCopy(t('deleteFallbackChainDescription'), deleteTarget.chain.name)}
        className={styles['deleteDialog'] as string}
        footer={(
          <>
            <Button variant="outline" data-modal-autofocus disabled={deleting} onClick={closeDelete}>
              {t('cancel')}
            </Button>
            <Button
              variant="outline"
              className={styles['deleteConfirm']}
              disabled={deleting}
              onClick={confirmDelete}
            >
              {deleteConfirmText(deleteTarget, deleting, t)}
            </Button>
          </>
        )}
      >
        {deleteFailure === undefined ? null : <p className={styles['error']} role="alert">{deleteFailure}</p>}
      </Modal>
    </section>
  )
}
