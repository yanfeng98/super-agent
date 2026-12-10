/** One batch of selected Sessions: its confirmation, progress, and refusal report. */
import { useCallback, useMemo } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { WorkspaceBrowserProps } from '../contract/slots.ts'
import browserCss from '../rows/WorkspaceBrowser.module.css'
import { type DeleteRefusal, refusalCopy } from './delete-refusal.ts'

/** Display titles the confirmation lists before its overflow line. */
const LISTED_TITLES = 5

/** One Session the confirmation will delete, titled as the list showed it. */
export interface BatchDeleteTarget {
  /** Session to remove. */
  readonly sessionId: SessionId
  /** Display title captured before the first deletion, so a removed row still names itself. */
  readonly title: string
}

/** One refused Session with the Host refusal mapped to the dialog's copy. */
export interface BatchDeleteFailure extends BatchDeleteTarget {
  /** Why the Host refused this Session. */
  readonly refusal: DeleteRefusal
}

/** The batch's transient lifecycle, owned by the browser while it runs. */
export type BatchDeleteRun =
  | {
    readonly phase: 'confirm'
    readonly targets: readonly BatchDeleteTarget[]
    /** Selected Sessions no longer matching the current search and archived filter. */
    readonly offFilter: number
  }
  | {
    readonly phase: 'running'
    readonly targets: readonly BatchDeleteTarget[]
    readonly offFilter: number
    /** Zero-based index of the deletion in flight. */
    readonly index: number
  }
  | {
    readonly phase: 'failed'
    readonly failures: readonly BatchDeleteFailure[]
  }

/**
 * The management mode's batch confirmation and its result. While the batch
 * runs, every dismissal path is inert and the footer stays disabled; the
 * settled failure report lists only the refused Sessions, which stay selected
 * after the dialog closes.
 * @param props.run - current batch lifecycle.
 * @param props.onClose - dismiss the confirmation or the settled failure report.
 * @param props.onConfirm - start the sequential deletion of the confirmed batch, in order.
 * @param props.t - workspace locale seat.
 * @returns the batch dialog for the current phase.
 */
export function BatchDeleteDialog({ run, onClose, onConfirm, t }: {
  run: BatchDeleteRun
  onClose: () => void
  onConfirm: (targets: readonly BatchDeleteTarget[], offFilter: number) => void
  t: WorkspaceBrowserProps['t']
}) {
  const running = run.phase === 'running'
  const close = useCallback((): void => {
    if (running) return
    onClose()
  }, [onClose, running])
  const confirm = useMemo(
    () => run.phase === 'failed' ? undefined : (): void => { onConfirm(run.targets, run.offFilter) },
    [onConfirm, run],
  )
  if (run.phase === 'failed') {
    return (
      <Modal
        open
        onClose={onClose}
        closeLabel={t('close')}
        title={t('manage.delete.failed.title')}
        footer={<Button variant="outline" onClick={onClose}>{t('close')}</Button>}
      >
        <div className={browserCss.renameError} role="alert">
          {t(run.failures.length === 1 ? 'manage.delete.failed.one' : 'manage.delete.failed.other', { n: run.failures.length })}
        </div>
        <ul className={browserCss.deleteList} aria-label={t('manage.delete.failedList')}>
          {run.failures.map(failure => (
            <li key={failure.sessionId}>
              <span className={browserCss.deleteFailureTitle}>{failure.title}</span>
              <span className={browserCss.deleteFailureReason}>{refusalCopy(failure.refusal, t)}</span>
            </li>
          ))}
        </ul>
        <p className={browserCss.deleteStatus}>{t('manage.delete.failedHint')}</p>
      </Modal>
    )
  }
  const count = run.targets.length
  const listed = run.targets.slice(0, LISTED_TITLES)
  const more = count - listed.length
  return (
    <Modal
      open
      onClose={close}
      closeLabel={t('close')}
      title={t('manage.delete.title')}
      description={t(count === 1 ? 'manage.delete.desc.one' : 'manage.delete.desc.other', { n: count })}
      footer={(
        <>
          <Button variant="outline" disabled={running} onClick={close}>{t('cancel')}</Button>
          <Button
            variant="outline"
            className={browserCss.deleteAction}
            disabled={running}
            onClick={confirm}
          >
            {t(count === 1 ? 'manage.delete.action.one' : 'manage.delete.action.other', { n: count })}
          </Button>
        </>
      )}
    >
      <ul className={browserCss.deleteList} aria-label={t('manage.delete.list')}>
        {listed.map(target => <li key={target.sessionId}>{target.title}</li>)}
      </ul>
      {more > 0 && <p className={browserCss.deleteStatus}>{t('manage.delete.more', { n: more })}</p>}
      {run.offFilter > 0 && (
        <p className={browserCss.deleteNotice} role="status">
          {t(run.offFilter === 1 ? 'manage.delete.offFilter.one' : 'manage.delete.offFilter.other', { n: run.offFilter })}
        </p>
      )}
      {running && (
        <div className={browserCss.deleteStatus} role="status">
          {t('manage.delete.progress', { i: run.index + 1, n: count })}
        </div>
      )}
    </Modal>
  )
}
