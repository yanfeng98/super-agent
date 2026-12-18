/** Workspace memory management page: list, search, view, edit, and delete committed notes. */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, MouseEvent as ReactMouseEvent } from 'react'
import clsx from 'clsx'
import {
  Button, IconChevronLeftOutlineRegular, IconCloseOutlineRegular, IconDatabaseOutlineRegular,
  IconEditOutlineRegular, IconSaveOutlineRegular, IconSearchOutlineRegular, IconTrashOutlineRegular,
  IconWarningOutlineRegular, Input, Modal, StateDot,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type {
  MemoryJobKind, MemoryJobState, MemoryJobView, MemoryModelStatus, MemoryWorkspaceNote, MemoryWorkspaceNoteSummary,
  MemoryWorkspaceSnapshot,
} from '@deepseek-ai/dsh-memory/client'
import { TextSearchIndex } from '@deepseek-ai/dsh-util-text-search'
import type { MemoryCallFailure, MemoryPageInjected } from './api.ts'
import { failureNumber, failureString, failureStringList } from './api.ts'
import css from './MemoryPage.module.css'

/** Props of the root-scoped memory main panel. */
export type MemoryPageProps = PropsRuntime<'main'>
  & InjectFace<MemoryPageInjected>
  & PropsLocale<'memory'>

type Translate = MemoryPageProps['t']

type Feedback =
  | { readonly kind: 'saved'; readonly revision: string }
  | { readonly kind: 'deleted'; readonly revision: string }
  | { readonly kind: 'conflict'; readonly action: 'save' | 'delete'; readonly currentRevision: string | null }
  | { readonly kind: 'error'; readonly action: 'save' | 'delete'; readonly failure: MemoryCallFailure }

type AutomationFeedback =
  | { readonly kind: 'success'; readonly action: 'reflect' | 'dream' | 'retry'; readonly jobId: string }
  | { readonly kind: 'error'; readonly failure: MemoryCallFailure }

interface OlderSessionOption {
  readonly id: string
  readonly title: string
}

function automationSuccessText(
  feedback: Extract<AutomationFeedback, { kind: 'success' }>,
  t: Translate,
): string {
  const jobId = feedback.jobId.slice(0, 8)
  switch (feedback.action) {
    case 'reflect': return t('automation.queued', { jobId })
    case 'dream': return t('automation.dreamQueued', { jobId })
    case 'retry': return t('automation.retried', { jobId })
  }
}

function describeAutomationFailure(failure: MemoryCallFailure, t: Translate): string {
  switch (failure.code) {
    case 'memory/automation-unavailable':
      return t('automation.error.unavailable')
    case 'memory/session-unavailable':
      return t('automation.error.session')
    case 'memory/queue-full':
      return t('automation.error.full')
    case 'memory/job-not-found':
    case 'memory/job-not-retryable':
      return t('automation.error.notFound')
    case 'memory/model-unavailable':
      return t('automation.error.model', { message: failure.message })
    default:
      return t('automation.error.generic', { message: failure.message })
  }
}

function modelSelectionText(model: MemoryModelStatus, t: Translate): string {
  if (model.provider === undefined || model.model === undefined) return t('model.unavailable')
  return `${model.provider}/${model.model}${model.reasoningEffort === undefined ? '' : ` (${model.reasoningEffort})`}`
}

function jobStateLabel(state: MemoryJobState, t: Translate): string {
  switch (state) {
    case 'queued': return t('automation.job.state.queued')
    case 'running': return t('automation.job.state.running')
    case 'backoff': return t('automation.job.state.backoff')
    case 'parked': return t('automation.job.state.parked')
    case 'completed': return t('automation.job.state.completed')
    /* v8 ignore next -- closed MemoryJobState union */
    default: return state
  }
}

function jobKindLabel(kind: MemoryJobKind, t: Translate): string {
  switch (kind) {
    case 'reflection': return t('automation.job.kind.reflection')
    case 'facts': return t('automation.job.kind.facts')
    case 'dream': return t('automation.job.kind.dream')
    /* v8 ignore next -- closed MemoryJobKind union */
    default: return kind
  }
}

function jobTriggerLabel(job: MemoryJobView, t: Translate): string {
  switch (job.trigger) {
    case 'steps': return t('automation.job.trigger.steps')
    case 'compaction': return t('automation.job.trigger.compaction')
    case 'idle': return t('automation.job.trigger.idle')
    case 'close': return t('automation.job.trigger.close')
    case 'manual': return t('automation.job.trigger.manual')
    case 'turns': return t('automation.job.trigger.turns')
    /* v8 ignore next -- closed trigger union */
    default: return job.trigger
  }
}

function shortRevision(revision: string): string {
  return revision.length > 12 ? `${revision.slice(0, 12)}…` : revision
}

function describeFailure(failure: MemoryCallFailure, t: Translate): string {
  switch (failure.code) {
    case 'memory/invalid-note':
      return t('error.invalidNote')
    case 'memory/invalid-path':
      return t('error.invalidPath')
    case 'memory/credential-rejected': {
      const categories = failureStringList(failure.details, 'categories')
      return t('error.credentialRejected', {
        categories: categories.length > 0 ? categories.join(', ') : t('error.unknownCategories'),
      })
    }
    case 'memory/note-too-large':
      return t('error.noteTooLarge', { maxBytes: failureNumber(failure.details, 'maxBytes') ?? 0 })
    case 'memory/note-not-found':
      return t('error.notFound')
    case 'memory/workspace-unavailable':
      return t('error.workspaceUnavailable')
    case 'memory/lock-timeout':
      return t('error.lockTimeout')
    case 'memory/invalid-request':
      return t('error.invalidRequest')
    case 'gateway/internal':
      return t('error.transport', { message: failure.message })
    default:
      return t('error.failed', { message: failure.message })
  }
}

interface NoteGroupProps {
  readonly title: string
  readonly notes: readonly MemoryWorkspaceNoteSummary[]
  readonly selectedPath: string | null
  readonly onSelect: (path: string) => void
  readonly t: Translate
}

function NoteGroup({ title, notes, selectedPath, onSelect, t }: NoteGroupProps) {
  if (notes.length === 0) return null
  return (
    <section className={css.noteGroup} aria-label={title}>
      <h2 className={css.sectionTitle}>{title}</h2>
      <ul className={css.listRows}>
        {notes.map(note => (
          <li key={note.path}>
            <button
              type="button"
              className={clsx(css.noteRow, selectedPath === note.path && css.noteRowSelected)}
              aria-current={selectedPath === note.path ? 'true' : undefined}
              onClick={() => { onSelect(note.path) }}
            >
              <span className={css.noteHeader}>
                <IconEditOutlineRegular size={14} className={css.noteIcon} aria-hidden="true" />
                <span className={css.notePath}>{note.path}</span>
                {note.system && <span className={css.noteBadge}>{t('badge.system')}</span>}
              </span>
              <span className={css.noteDescription}>{note.description}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

interface WorkspaceMemoryViewProps extends PropsLocale<'memory'> {
  readonly workspace: WorkspaceView
  readonly currentSessionId: string | undefined
  readonly olderSessions: readonly OlderSessionOption[]
  readonly readSnapshot: MemoryPageInjected['readSnapshot']
  readonly readNote: MemoryPageInjected['readNote']
  readonly writeNote: MemoryPageInjected['writeNote']
  readonly deleteNote: MemoryPageInjected['deleteNote']
  readonly reflect: MemoryPageInjected['reflect']
  readonly dream: MemoryPageInjected['dream']
  readonly retryJob: MemoryPageInjected['retryJob']
  readonly acknowledgeNotice: MemoryPageInjected['acknowledgeNotice']
}

function WorkspaceMemoryView({
  workspace, currentSessionId, olderSessions, readSnapshot, readNote, writeNote, deleteNote, reflect, dream,
  retryJob, acknowledgeNotice, t,
}: WorkspaceMemoryViewProps) {
  const [snapshot, setSnapshot] = useState<MemoryWorkspaceSnapshot | null>(null)
  const [snapshotLoading, setSnapshotLoading] = useState(true)
  const [snapshotError, setSnapshotError] = useState<MemoryCallFailure | null>(null)
  const [snapshotVersion, setSnapshotVersion] = useState(0)
  const [search, setSearch] = useState('')
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [note, setNote] = useState<MemoryWorkspaceNote | null>(null)
  const [draft, setDraft] = useState('')
  const [noteLoading, setNoteLoading] = useState(false)
  const [noteError, setNoteError] = useState<MemoryCallFailure | null>(null)
  const [noteVersion, setNoteVersion] = useState(0)
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [automationBusy, setAutomationBusy] = useState<string | null>(null)
  const [automationFeedback, setAutomationFeedback] = useState<AutomationFeedback | null>(null)
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null)
  const mutating = useRef(false)
  const editorId = useId()
  const targetSelectId = useId()

  useEffect(() => {
    const controller = new AbortController()
    setSnapshotLoading(true)
    setSnapshotError(null)
    void readSnapshot(workspace.path, currentSessionId, controller.signal).then((result) => {
      if (controller.signal.aborted) return
      setSnapshotLoading(false)
      if (result.ok) {
        setSnapshot(result.value)
        setSnapshotError(null)
      } else {
        setSnapshotError(result.failure)
      }
    })
    return () => { controller.abort() }
  }, [workspace.path, currentSessionId, readSnapshot, snapshotVersion])

  useEffect(() => {
    if (selectedPath === null) {
      setNote(null)
      setDraft('')
      setNoteError(null)
      setNoteLoading(false)
      return
    }
    const controller = new AbortController()
    setNote(null)
    setDraft('')
    setNoteError(null)
    setNoteLoading(true)
    void readNote(workspace.path, selectedPath, controller.signal).then((result) => {
      if (controller.signal.aborted) return
      setNoteLoading(false)
      if (result.ok) {
        setNote(result.value)
        setDraft(result.value.content)
      } else {
        setNoteError(result.failure)
      }
    })
    return () => { controller.abort() }
  }, [workspace.path, selectedPath, noteVersion, readNote])

  useEffect(() => {
    if (snapshot === null || selectedPath === null) return
    if (!snapshot.notes.some(entry => entry.path === selectedPath)) {
      setSelectedPath(null)
      setFeedback(null)
    }
  }, [snapshot, selectedPath])

  const noteIndex = useMemo(
    () => new TextSearchIndex(snapshot?.notes ?? [], entry => ({
      substring: [entry.path, entry.description],
    })),
    [snapshot],
  )
  const filtered = useMemo(() => noteIndex.search(search), [noteIndex, search])
  const systemNotes = useMemo(() => filtered.filter(entry => entry.system), [filtered])
  const externalNotes = useMemo(() => filtered.filter(entry => !entry.system), [filtered])

  const retrySnapshot = useCallback(() => {
    setSnapshotVersion(value => value + 1)
  }, [])

  const openNote = useCallback((path: string) => {
    setFeedback(null)
    setDeleteConfirm(false)
    setSelectedPath(current => current === path ? current : path)
  }, [])

  const closeNote = useCallback(() => {
    setFeedback(null)
    setDeleteConfirm(false)
    setSelectedPath(null)
  }, [])

  const retryNote = useCallback(() => {
    setNoteVersion(value => value + 1)
  }, [])

  const reloadLatest = useCallback(() => {
    setFeedback(null)
    setNoteVersion(value => value + 1)
    setSnapshotVersion(value => value + 1)
  }, [])

  const dismissFeedback = useCallback(() => {
    setFeedback(null)
  }, [])

  const requestDelete = useCallback(() => {
    setDeleteConfirm(true)
  }, [])

  const closeDeleteConfirm = useCallback(() => {
    if (busy !== 'delete') setDeleteConfirm(false)
  }, [busy])

  const cancelDelete = useCallback(() => {
    setDeleteConfirm(false)
  }, [])

  const save = useCallback(() => {
    if (note === null || selectedPath === null || mutating.current) return
    mutating.current = true
    setBusy('save')
    setFeedback(null)
    void writeNote(workspace.path, selectedPath, draft, note.revision).then((result) => {
      mutating.current = false
      setBusy(null)
      if (result.ok) {
        setNote(current => current !== null && current.path === selectedPath
          ? { ...current, revision: result.value.revision, content: draft }
          : current)
        setFeedback({ kind: 'saved', revision: result.value.revision })
        setSnapshotVersion(value => value + 1)
        return
      }
      if (result.failure.code === 'memory/conflict') {
        setFeedback({
          kind: 'conflict',
          action: 'save',
          currentRevision: failureString(result.failure.details, 'currentRevision'),
        })
        return
      }
      setFeedback({ kind: 'error', action: 'save', failure: result.failure })
    })
  }, [draft, note, selectedPath, workspace.path, writeNote])

  const confirmDelete = useCallback(() => {
    if (note === null || selectedPath === null || mutating.current) return
    mutating.current = true
    setBusy('delete')
    setFeedback(null)
    void deleteNote(workspace.path, selectedPath, note.revision).then((result) => {
      mutating.current = false
      setBusy(null)
      setDeleteConfirm(false)
      if (result.ok) {
        setSelectedPath(null)
        setNote(null)
        setDraft('')
        setFeedback({ kind: 'deleted', revision: result.value.revision })
        setSnapshotVersion(value => value + 1)
        return
      }
      if (result.failure.code === 'memory/conflict') {
        setFeedback({
          kind: 'conflict',
          action: 'delete',
          currentRevision: failureString(result.failure.details, 'currentRevision'),
        })
        return
      }
      setFeedback({ kind: 'error', action: 'delete', failure: result.failure })
    })
  }, [deleteNote, note, selectedPath, workspace.path])

  const searchChanged = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    setSearch(event.target.value)
  }, [])

  const clearSearch = useCallback(() => { setSearch('') }, [])

  const refreshAutomation = useCallback(() => {
    setSnapshotVersion(value => value + 1)
  }, [])

  const sessionOptions = [
    ...currentSessionId === undefined
      ? []
      : [{ id: currentSessionId, label: t('automation.target.current') }],
    ...olderSessions.map(session => ({
      id: session.id,
      label: t('automation.target.older', { title: session.title }),
    })),
  ]
  const selectedOption = selectedSessionId === null
    ? undefined
    : sessionOptions.find(option => option.id === selectedSessionId)
  const targetSessionId = selectedOption?.id ?? currentSessionId ?? sessionOptions[0]?.id

  const targetChanged = useCallback((event: ChangeEvent<HTMLSelectElement>) => {
    setSelectedSessionId(event.target.value)
  }, [])

  const startReflection = useCallback(() => {
    if (targetSessionId === undefined || automationBusy !== null) return
    setAutomationBusy('reflect')
    setAutomationFeedback(null)
    void reflect(workspace.path, targetSessionId).then((result) => {
      setAutomationBusy(null)
      if (result.ok) {
        setAutomationFeedback({ kind: 'success', action: 'reflect', jobId: result.value.id })
        setSnapshotVersion(value => value + 1)
      } else {
        setAutomationFeedback({ kind: 'error', failure: result.failure })
      }
    })
  }, [automationBusy, reflect, targetSessionId, workspace.path])

  const startDream = useCallback(() => {
    if (automationBusy !== null) return
    setAutomationBusy('dream')
    setAutomationFeedback(null)
    void dream(workspace.path, currentSessionId).then((result) => {
      setAutomationBusy(null)
      if (result.ok) {
        setAutomationFeedback({ kind: 'success', action: 'dream', jobId: result.value.id })
        setSnapshotVersion(value => value + 1)
      } else {
        setAutomationFeedback({ kind: 'error', failure: result.failure })
      }
    })
  }, [automationBusy, currentSessionId, dream, workspace.path])

  const retryAutomationJob = useCallback((jobId: string) => {
    if (automationBusy !== null) return
    setAutomationBusy(jobId)
    setAutomationFeedback(null)
    void retryJob(workspace.path, jobId).then((result) => {
      setAutomationBusy(null)
      if (result.ok) {
        setAutomationFeedback({ kind: 'success', action: 'retry', jobId: result.value.id })
        setSnapshotVersion(value => value + 1)
      } else {
        setAutomationFeedback({ kind: 'error', failure: result.failure })
      }
    })
  }, [automationBusy, retryJob, workspace.path])

  const handleRetryJobClick = useCallback((event: ReactMouseEvent<HTMLButtonElement>) => {
    const item = event.currentTarget.closest<HTMLElement>('[data-memory-job-id]')
    const jobId = item?.dataset['memoryJobId']
    if (jobId !== undefined) retryAutomationJob(jobId)
  }, [retryAutomationJob])

  const dismissModelNotice = useCallback(() => {
    const notice = snapshot?.notice
    if (notice === undefined || currentSessionId === undefined || automationBusy !== null) return
    setAutomationBusy('notice')
    void acknowledgeNotice(workspace.path, currentSessionId, notice.id).then((result) => {
      setAutomationBusy(null)
      if (result.ok) {
        setSnapshot((current) => {
          if (current === null) return current
          const { notice: _notice, ...rest } = current
          return rest
        })
      } else {
        setAutomationFeedback({ kind: 'error', failure: result.failure })
      }
    })
  }, [acknowledgeNotice, automationBusy, currentSessionId, snapshot, workspace.path])

  const snapshotSummary = selectedPath === null
    ? undefined
    : snapshot?.notes.find(entry => entry.path === selectedPath)
  const dirty = note !== null && draft !== note.content
  const deleting = busy === 'delete'
  const saving = busy === 'save'
  const hasNotes = (snapshot?.notes.length ?? 0) > 0
  const noMatches = search.trim() !== '' && filtered.length === 0

  return (
    <section
      className={clsx(css.page, selectedPath !== null && css.hasDetails)}
      aria-label={t('title')}
      data-testid="memory-page"
    >
      <div className={css.listPane}>
        <div className={css.listScroll}>
          <div className={css.listContent}>
            <header className={css.heading}>
              <div className={css.headingText}>
                <h1 className={css.title}>{t('title')}</h1>
                <p className={css.workspace} title={workspace.path}>
                  {t('workspace', { name: workspace.title.trim() === '' ? workspace.path : workspace.title })}
                </p>
              </div>
              {snapshot !== null && (
                <div className={css.meta} data-memory-snapshot-meta>
                  <span className={css.revisionBadge}>
                    {snapshot.revision === null
                      ? t('revision.none')
                      : t('revision', { revision: shortRevision(snapshot.revision) })}
                  </span>
                  <span>{t('notes.count', { count: snapshot.notes.length })}</span>
                </div>
              )}
            </header>

            {snapshot !== null && (
              <section className={css.automation} aria-label={t('automation.title')} data-memory-automation>
                <div className={css.modelRow} data-memory-model data-memory-model-source={snapshot.model.source}>
                  <span className={css.modelLabel}>{t('model.label')}</span>
                  <span className={css.modelValue}>{modelSelectionText(snapshot.model, t)}</span>
                  <span className={css.modelBadge} data-memory-model-badge>
                    {snapshot.model.source === 'dedicated' ? t('model.dedicated') : t('model.inherited')}
                  </span>
                  {!snapshot.model.available && (
                    <span className={css.modelDegraded} role="status" data-memory-model-degraded>
                      {t('model.degraded', { reason: snapshot.model.degradation ?? t('model.unavailable') })}
                    </span>
                  )}
                </div>
                {snapshot.model.source === 'inherited' && (
                  <p className={css.modelCost} data-memory-model-cost>{t('model.inheritedCost')}</p>
                )}
                {snapshot.degraded !== undefined && (
                  <p className={css.automationWarning} role="alert" data-memory-automation-degraded>
                    {snapshot.degraded}
                  </p>
                )}
                {snapshot.notice !== undefined && snapshot.notice.sessionId === currentSessionId && (
                  <div
                    className={css.inheritedNotice}
                    role="status"
                    data-memory-notice
                    data-memory-notice-kind={snapshot.notice.kind}
                  >
                    <p>
                      {snapshot.notice.kind === 'inherited-cost'
                        ? t('notice.inheritedCost', { model: modelSelectionText(snapshot.model, t) })
                        : snapshot.notice.text}
                    </p>
                    <Button variant="outline" size="sm" disabled={automationBusy !== null} onClick={dismissModelNotice}>
                      {t('notice.dismiss')}
                    </Button>
                  </div>
                )}
                <div className={css.automationHeader}>
                  <h2 className={css.sectionTitle}>{t('automation.title')}</h2>
                  <div className={css.automationActions}>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={automationBusy !== null}
                      onClick={refreshAutomation}
                    >
                      {t('automation.refresh')}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={automationBusy !== null}
                      aria-busy={automationBusy === 'dream'}
                      onClick={startDream}
                    >
                      {automationBusy === 'dream' ? t('automation.dreaming') : t('automation.dream')}
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={targetSessionId === undefined || automationBusy !== null}
                      aria-busy={automationBusy === 'reflect'}
                      onClick={startReflection}
                    >
                      {automationBusy === 'reflect' ? t('automation.reflecting') : t('automation.reflect')}
                    </Button>
                  </div>
                </div>
                {sessionOptions.length > 0 && (
                  <div className={css.targetRow}>
                    <label className={css.targetLabel} htmlFor={targetSelectId}>
                      {t('automation.reflectTarget')}
                    </label>
                    <select
                      id={targetSelectId}
                      className={css.targetSelect}
                      value={targetSessionId ?? ''}
                      disabled={automationBusy !== null}
                      onChange={targetChanged}
                    >
                      {sessionOptions.map(option => (
                        <option key={option.id} value={option.id}>{option.label}</option>
                      ))}
                    </select>
                  </div>
                )}
                {targetSessionId === undefined && (
                  <p className={css.automationHint}>{t('automation.noSession')}</p>
                )}
                {automationFeedback !== null && (
                  <div
                    className={clsx(css.feedback, automationFeedback.kind === 'success'
                      ? css.feedbackSuccess : css.feedbackError)}
                    role={automationFeedback.kind === 'success' ? 'status' : 'alert'}
                    data-memory-automation-feedback={automationFeedback.kind}
                  >
                    {automationFeedback.kind === 'success' && (
                      <p>{automationSuccessText(automationFeedback, t)}</p>
                    )}
                    {automationFeedback.kind === 'error' && (
                      <p>{describeAutomationFailure(automationFeedback.failure, t)}</p>
                    )}
                  </div>
                )}
                {snapshot.jobs.length === 0
                  ? <p className={css.automationHint}>{t('automation.jobs.empty')}</p>
                  : (
                    <ul className={css.jobList} data-memory-jobs>
                      {snapshot.jobs.map(job => (
                        <li key={job.id} className={css.jobRow} data-memory-job={job.state} data-memory-job-id={job.id}>
                          <div className={css.jobHeader}>
                            <span className={css.jobState} data-memory-job-state={job.state}>
                              {jobStateLabel(job.state, t)}
                            </span>
                            <span className={css.jobMeta} data-memory-job-kind={job.kind}>
                              {jobKindLabel(job.kind, t)}
                            </span>
                            <span className={css.jobMeta}>{jobTriggerLabel(job, t)}</span>
                            <span className={css.jobMeta}>{job.id.slice(0, 8)}</span>
                            <span className={css.jobMeta}>
                              {t('automation.job.attempts', { attempts: job.attempts, maxAttempts: job.maxAttempts })}
                            </span>
                            {(job.state === 'parked' || job.state === 'backoff') && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={automationBusy !== null}
                                aria-busy={automationBusy === job.id}
                                onClick={handleRetryJobClick}
                              >
                                {automationBusy === job.id ? t('automation.job.retrying') : t('automation.job.retry')}
                              </Button>
                            )}
                          </div>
                          {job.state === 'completed' && (
                            <p className={css.jobDetail}>
                              {job.changedNotes !== undefined && job.changedNotes > 0 && job.resultRevision !== undefined
                                ? t('automation.job.changes', {
                                  count: job.changedNotes,
                                  revision: shortRevision(job.resultRevision),
                                })
                                : t('automation.job.noChanges')}
                            </p>
                          )}
                          {job.error !== undefined && (
                            <p className={css.jobError}>
                              {t('automation.job.failed', { message: job.error.message })}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
              </section>
            )}

            {snapshot === null && snapshotLoading && (
              <div className={css.state} role="status">
                <StateDot state="ongoing" />
                <p>{t('loading')}</p>
              </div>
            )}

            {snapshot === null && !snapshotLoading && snapshotError !== null && (
              <div className={css.state} role="alert">
                <IconWarningOutlineRegular size={24} className={css.stateIcon} aria-hidden="true" />
                <p className={css.stateTitle}>{t('error.load')}</p>
                <p className={css.stateDetail}>{describeFailure(snapshotError, t)}</p>
                <Button variant="outline" onClick={retrySnapshot}>{t('retry')}</Button>
              </div>
            )}

            {snapshot !== null && (
              <>
                <div className={css.searchTools}>
                  <div className={css.searchField}>
                    <Input
                      type="search"
                      icon={<IconSearchOutlineRegular />}
                      aria-label={t('search.label')}
                      placeholder={t('search.placeholder')}
                      value={search}
                      onChange={searchChanged}
                    />
                    {search !== '' && (
                      <Button
                        size="sm"
                        className={css.searchClear}
                        aria-label={t('search.clear')}
                        onClick={clearSearch}
                      >
                        <IconCloseOutlineRegular />
                      </Button>
                    )}
                  </div>
                </div>
                {snapshotError !== null && (
                  <div className={css.notice} role="alert">
                    <p>{t('error.load')} {describeFailure(snapshotError, t)}</p>
                    <Button variant="outline" size="sm" onClick={retrySnapshot}>{t('retry')}</Button>
                  </div>
                )}
                <div className={css.list} role="region" aria-label={t('list.label')}>
                  {feedback?.kind === 'deleted' && (
                    <div className={clsx(css.feedback, css.feedbackSuccess)} role="status" data-memory-feedback="deleted">
                      <p>{t('feedback.deleted', { revision: shortRevision(feedback.revision) })}</p>
                    </div>
                  )}
                  {!hasNotes && !noMatches && (
                    <div className={css.empty} role="status">
                      <IconDatabaseOutlineRegular size={28} className={css.emptyIcon} aria-hidden="true" />
                      <h2 className={css.emptyTitle}>{t('list.empty.title')}</h2>
                      <p className={css.emptyDescription}>{t('list.empty.description')}</p>
                    </div>
                  )}
                  {hasNotes && noMatches && (
                    <div className={css.empty} role="status">
                      <IconSearchOutlineRegular size={28} className={css.emptyIcon} aria-hidden="true" />
                      <p className={css.emptyTitle}>{t('list.noMatches', { query: search.trim() })}</p>
                    </div>
                  )}
                  {hasNotes && !noMatches && (
                    <>
                      <NoteGroup
                        title={t('list.system')}
                        notes={systemNotes}
                        selectedPath={selectedPath}
                        onSelect={openNote}
                        t={t}
                      />
                      <NoteGroup
                        title={t('list.external')}
                        notes={externalNotes}
                        selectedPath={selectedPath}
                        onSelect={openNote}
                        t={t}
                      />
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <aside className={css.detail} aria-label={selectedPath ?? t('select.title')}>
        {selectedPath === null && (
          <div className={css.detailPlaceholder}>
            <IconDatabaseOutlineRegular size={28} className={css.emptyIcon} aria-hidden="true" />
            <h2 className={css.emptyTitle}>{t('select.title')}</h2>
            <p className={css.emptyDescription}>{t('select.description')}</p>
          </div>
        )}
        {selectedPath !== null && (
          <div className={css.detailBody}>
            <div className={css.detailHeader}>
              <Button
                size="sm"
                variant="ghost"
                className={css.backButton}
                icon={<IconChevronLeftOutlineRegular size={14} />}
                onClick={closeNote}
              >
                {t('editor.close')}
              </Button>
              <div className={css.detailPathRow}>
                <h2 className={css.detailPath}>{selectedPath}</h2>
                {snapshotSummary?.system === true && (
                  <span className={css.noteBadge}>{t('badge.system')}</span>
                )}
              </div>
              {snapshotSummary !== undefined && (
                <p className={css.detailDescription}>{snapshotSummary.description}</p>
              )}
              <div className={css.detailMeta}>
                {note !== null && (
                  <span className={css.revisionBadge}>
                    {t('editor.revision', { revision: shortRevision(note.revision) })}
                  </span>
                )}
                {dirty && <span className={css.unsaved}>{t('editor.unsaved')}</span>}
              </div>
            </div>

            {noteLoading && note === null && (
              <div className={css.state} role="status">
                <StateDot state="ongoing" />
                <p>{t('editor.loading')}</p>
              </div>
            )}

            {noteError !== null && note === null && (
              <div className={css.state} role="alert">
                <IconWarningOutlineRegular size={22} className={css.stateIcon} aria-hidden="true" />
                <p className={css.stateTitle}>{t('editor.loadFailed')}</p>
                <p className={css.stateDetail}>{describeFailure(noteError, t)}</p>
                <Button variant="outline" onClick={retryNote}>{t('retry')}</Button>
              </div>
            )}

            {note !== null && (
              <>
                {feedback !== null && (
                  <div
                    className={clsx(css.feedback,
                      feedback.kind === 'saved' || feedback.kind === 'deleted' ? css.feedbackSuccess : undefined,
                      feedback.kind === 'conflict' ? css.feedbackConflict : undefined,
                      feedback.kind === 'error' ? css.feedbackError : undefined)}
                    role={feedback.kind === 'error' || feedback.kind === 'conflict' ? 'alert' : 'status'}
                    data-memory-feedback={feedback.kind}
                  >
                    {feedback.kind === 'saved' && (
                      <p>{t('feedback.saved', { revision: shortRevision(feedback.revision) })}</p>
                    )}
                    {feedback.kind === 'deleted' && (
                      <p>{t('feedback.deleted', { revision: shortRevision(feedback.revision) })}</p>
                    )}
                    {feedback.kind === 'conflict' && (
                      <>
                        <p>
                          {t(feedback.action === 'save' ? 'conflict.save' : 'conflict.delete', {
                            current: feedback.currentRevision === null
                              ? t('conflict.noRevision')
                              : shortRevision(feedback.currentRevision),
                          })}
                        </p>
                        <div className={css.feedbackActions}>
                          <Button size="sm" variant="outline" onClick={reloadLatest}>{t('conflict.reload')}</Button>
                          <Button size="sm" variant="ghost" onClick={dismissFeedback}>{t('conflict.dismiss')}</Button>
                        </div>
                      </>
                    )}
                    {feedback.kind === 'error' && (
                      <p>{describeFailure(feedback.failure, t)}</p>
                    )}
                  </div>
                )}

                <label className={css.editorLabel} htmlFor={editorId}>
                  {t('editor.contentLabel')}
                </label>
                <textarea
                  id={editorId}
                  className={css.editor}
                  value={draft}
                  spellCheck={false}
                  disabled={busy !== null}
                  aria-invalid={feedback?.kind === 'error' ? true : undefined}
                  onChange={(event) => { setDraft(event.target.value) }}
                />

                <div className={css.actions}>
                  <Button
                    variant="primary"
                    icon={<IconSaveOutlineRegular size={14} />}
                    disabled={!dirty || busy !== null}
                    aria-busy={saving}
                    onClick={save}
                  >
                    {saving ? t('editor.saving') : t('editor.save')}
                  </Button>
                  <Button
                    variant="outline"
                    className={css.deleteAction}
                    icon={<IconTrashOutlineRegular size={14} />}
                    disabled={busy !== null}
                    aria-busy={deleting}
                    onClick={requestDelete}
                  >
                    {deleting ? t('editor.deleting') : t('editor.delete')}
                  </Button>
                </div>
              </>
            )}

            {note === null && !noteLoading && noteError === null && (
              <div className={css.state} role="status">
                <p>{t('editor.loading')}</p>
              </div>
            )}
          </div>
        )}
      </aside>

      <Modal
        open={deleteConfirm}
        title={t('delete.title')}
        description={t('delete.description', { path: selectedPath ?? '' })}
        closeLabel={t('delete.close')}
        onClose={closeDeleteConfirm}
        footer={(
          <div className={css.modalActions}>
            <Button variant="outline" disabled={deleting} onClick={cancelDelete}>
              {t('delete.cancel')}
            </Button>
            <Button
              variant="outline"
              className={css.deleteAction}
              aria-busy={deleting}
              disabled={deleting}
              onClick={confirmDelete}
            >
              {deleting ? t('editor.deleting') : t('delete.confirm')}
            </Button>
          </div>
        )}
      />
    </section>
  )
}

/**
 * Render the root-scoped Workspace Memory page for the current workspace.
 * @param props - root hooks, injected memory Remote callbacks, and locale seat.
 * @returns the memory page, a workspace-loading state, or an explicit no-workspace state.
 */
export function MemoryPage(props: MemoryPageProps) {
  const {
    useSessions, useWorkspaces, t, readSnapshot, readNote, writeNote, deleteNote, reflect, dream, retryJob,
    acknowledgeNotice,
  } = props
  const sessionState = useSessions(state => state)
  const currentSessionId = Object.values(sessionState.byId)
    .find(session => (session.retainedBy.mainView ?? 0) > 0)?.id
  const workspace = useWorkspaces((state) => {
    if (currentSessionId !== undefined) {
      const owned = state.items.find(item => item.sessionIds.includes(currentSessionId))
      if (owned !== undefined) return owned
    }
    return state.items[0]
  })
  const phase = useWorkspaces(state => state.phase)
  const memberIds = new Set((workspace?.sessionIds ?? []).map(String))
  const currentSessionKey = currentSessionId === undefined ? undefined : String(currentSessionId)
  const olderSessions: OlderSessionOption[] = Object.values(sessionState.byId)
    .filter((session) => {
      const id = String(session.id)
      if (id === currentSessionKey || session.origin !== undefined || session.blank) return false
      return memberIds.has(id) || (workspace !== undefined && session.cwd === workspace.path)
    })
    .map(session => ({
      id: String(session.id),
      title: session.displayTitle.trim() === '' ? String(session.id) : session.displayTitle,
      updatedAt: session.updatedAt,
    }))
    .sort((left, right) => right.updatedAt - left.updatedAt)
    .map(({ id, title }) => ({ id, title }))

  if (workspace === undefined) {
    if (phase !== 'ready') {
      return (
        <section className={css.page} aria-label={t('title')} data-testid="memory-page">
          <div className={css.state} role="status">
            <StateDot state="ongoing" />
            <p>{t('loadingWorkspace')}</p>
          </div>
        </section>
      )
    }
    return (
      <section className={css.page} aria-label={t('title')} data-testid="memory-page">
        <div className={css.noWorkspace} role="status">
          <IconDatabaseOutlineRegular size={28} className={css.emptyIcon} aria-hidden="true" />
          <h1 className={css.emptyTitle}>{t('noWorkspace.title')}</h1>
          <p className={css.emptyDescription}>{t('noWorkspace.description')}</p>
        </div>
      </section>
    )
  }

  return (
    <WorkspaceMemoryView
      key={workspace.workspaceId}
      workspace={workspace}
      currentSessionId={currentSessionId === undefined ? undefined : String(currentSessionId)}
      olderSessions={olderSessions}
      readSnapshot={readSnapshot}
      readNote={readNote}
      writeNote={writeNote}
      deleteNote={deleteNote}
      reflect={reflect}
      dream={dream}
      retryJob={retryJob}
      acknowledgeNotice={acknowledgeNotice}
      t={t}
    />
  )
}
