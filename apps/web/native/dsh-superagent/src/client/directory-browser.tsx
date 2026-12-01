/** Directory choosing for the panel: the host OS chooser when composed, else the in-app browser over the host primitives. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { DirectoryListing } from '@deepseek-ai/dsh-api-remotes/client'
import { Button, Modal } from './controls.tsx'
import { pickDirectory, type DirectoryPicker } from './picker.ts'
import { usePanel } from './provider.tsx'
import { errorText } from './text.ts'
import { Hint } from './widgets.tsx'

/** One resolved choice: the directory, or null when the person dismissed the flow. */
type Pending = { resolve: (path: string | null) => void }

/**
 * The directory chooser a panel control uses. Its `browse` opens the host OS chooser; a deployment whose composed picker
 * serves the in-app browser instead opens this hook's dialog, which lists levels over the host's `list` primitive so nobody
 * has to recall a path. `browse` is absent when the deployment mounts no picker at all, leaving the field to a typed path.
 * @param picker - the host directory-picking namespace, or undefined.
 * @returns the browse action and the dialog to render once.
 */
export function useDirectoryChooser(picker: DirectoryPicker | undefined): { browse?: () => Promise<string | null>; dialog: ReactNode } {
  const { t, notify } = usePanel()
  const [open, setOpen] = useState(false)
  const [path, setPath] = useState<string | undefined>(undefined)
  const [listing, setListing] = useState<DirectoryListing>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const pending = useRef<Pending | undefined>(undefined)
  // Reading one level at a time: the path being listed is the dialog's only navigation state.
  useEffect(() => {
    if (!open || picker === undefined) return
    const controller = new AbortController()
    setBusy(true); setError(undefined)
    picker.list(path, controller.signal).then(result => {
      if (result.ok) setListing(result.value)
      else setError(result.error.message)
    }, failure => { setError(errorText(failure)) }).finally(() => { setBusy(false) })
    return () => { controller.abort() }
  }, [open, path, picker])
  const settle = (result: string | null) => {
    setOpen(false); setListing(undefined); setPath(undefined)
    const waiting = pending.current
    pending.current = undefined
    waiting?.resolve(result)
  }
  if (picker === undefined) return { dialog: undefined }
  const browse = async (): Promise<string | null> => {
    const choice = await pickDirectory(picker)
    if (choice.kind !== 'browse') return choice.kind === 'picked' ? choice.path : null
    setOpen(true)
    return new Promise<string | null>(resolve => { pending.current = { resolve } })
  }
  const up = listing?.crumbs.at(-2)?.path
  const dialog = <Modal open={open} onClose={() => { settle(null) }} title={t('browseTitle')} closeLabel={t('close')}
    description={listing?.path ?? t('browseLoading')} footer={<>
      <Button variant="outline" onClick={() => { settle(null) }}>{t('cancel')}</Button>
      <Button variant="primary" disabled={listing === undefined || busy} onClick={() => { settle(listing?.path ?? null) }}>
        {t('browseChoose')}
      </Button>
    </>}>
    <div className="dt-actions">
      {up !== undefined && <Button onClick={() => { setPath(up) }}>{t('browseUp')}</Button>}
      {listing !== undefined && listing.home !== listing.path && <Button onClick={() => { setPath(listing.home) }}>{t('browseHome')}</Button>}
    </div>
    {busy && <Hint>{t('browseLoading')}</Hint>}
    {error !== undefined && <p className="dt-error">{error}</p>}
    <ul className="dt-browse-list">
      {(listing?.entries ?? []).map(entry => <li key={entry.path}>
        <button type="button" className="dt-textlink dt-mono" onClick={() => { setPath(entry.path) }}>{entry.name}/</button>
      </li>)}
    </ul>
    {listing?.truncated && <Hint>{t('browseTruncated')}</Hint>}
    {!busy && listing !== undefined && listing.entries.length === 0 && <Hint>{t('browseEmpty')}</Hint>}
  </Modal>
  return { browse, dialog }
}
