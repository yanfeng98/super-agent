/** Dedicated Web rendering for workspace memory projection and update context. */
import { useCallback, useId, useMemo, useState } from 'react'
import {
  IconChevronDownOutlineRegular, IconChevronUpOutlineRegular, IconQuoteOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-chat/client'
import css from './MemoryContextBlock.module.css'

/** Maximum characters of memory context text rendered before a truncation notice. */
const MAX_CONTEXT_CHARS = 20_000

/** Source fields recognized for one workspace memory context message. */
export type MemoryContextView =
  | {
    /** Projection phase: pinned baseline. */
    readonly phase: 'baseline' | 'update'
    /** Workspace memory identity the message belongs to. */
    readonly identity: string
    /** Committed revision the message advances the pin to. */
    readonly revision: string
    /** Previously pinned revision for an update. */
    readonly fromRevision?: string
    /** Whether the baseline replaced an unavailable pin. */
    readonly reset?: boolean
  }
  | {
    /** Write-nudge advisory phase. */
    readonly phase: 'nudge'
    /** Workspace memory identity the nudge belongs to. */
    readonly identity: string
    /** Correlated accepted top-level user turns without a memory commit. */
    readonly turns: number
  }
  | {
    /** Recall-reminder phase. */
    readonly phase: 'reminder'
    /** Workspace memory identity the reminder belongs to. */
    readonly identity: string
    /** Repository-relative path of the referenced source note. */
    readonly path: string
  }

/** Props of the registered memory context chain component. */
export type MemoryContextBlockProps = PropsRuntime<'conversation.chat.context'>
  & PropsLocale<'memory'>
  & { readonly matched: MemoryContextView }

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value !== ''
}

/**
 * Decode a durable Chat message source into a memory context view.
 * @param source - durable `user/message` source.
 * @returns the recognized view, or null for any other source or malformed record.
 */
export function memoryContextView(source: unknown): MemoryContextView | null {
  if (typeof source !== 'object' || source === null || Array.isArray(source)) return null
  const record = source as Record<string, unknown>
  if (record['kind'] !== 'memory') return null
  const phase = record['phase']
  const identity = record['identity']
  if (!nonEmptyString(identity)) return null
  if (phase === 'nudge') {
    const turns = record['turns']
    if (typeof turns !== 'number' || !Number.isSafeInteger(turns) || turns < 1) return null
    return { phase: 'nudge', identity, turns }
  }
  if (phase === 'reminder') {
    const path = record['path']
    if (!nonEmptyString(path)) return null
    return { phase: 'reminder', identity, path }
  }
  const revision = record['revision']
  if (!nonEmptyString(revision)) return null
  if (phase === 'baseline') {
    return {
      phase,
      identity,
      revision,
      ...record['reset'] === true ? { reset: true } : {},
    }
  }
  if (phase === 'update') {
    const fromRevision = record['fromRevision']
    if (!nonEmptyString(fromRevision)) return null
    return { phase, identity, revision, fromRevision }
  }
  return null
}

function modelFacingText(content: PropsRuntime<'conversation.chat.context'>['content']): {
  readonly text: string
  readonly truncated: boolean
} {
  const parts: string[] = []
  for (const block of content as readonly unknown[]) {
    if (typeof block === 'object' && block !== null && !Array.isArray(block)
      && Reflect.get(block, 'type') === 'text' && typeof Reflect.get(block, 'text') === 'string') {
      parts.push(Reflect.get(block, 'text') as string)
    } else {
      try { parts.push(JSON.stringify(block)) } catch (_unserializable) { parts.push(String(block)) }
    }
  }
  const text = parts.join('')
  return text.length > MAX_CONTEXT_CHARS
    ? { text: text.slice(0, MAX_CONTEXT_CHARS), truncated: true }
    : { text, truncated: false }
}

function shortRevision(revision: string): string {
  return revision.length > 12 ? `${revision.slice(0, 12)}…` : revision
}

/**
 * Render one workspace memory baseline or update as a distinct collapsible
 * reference-context card that keeps its label and source visible while folded.
 * @param props - durable message content, matched source fields, and locale seat.
 * @returns the memory context card.
 */
export function MemoryContextBlock(props: MemoryContextBlockProps) {
  const { content, matched, t } = props
  const [open, setOpen] = useState(false)
  const contentId = useId()
  const toggle = useCallback(() => { setOpen(value => !value) }, [])
  const { text, truncated } = useMemo(() => modelFacingText(content), [content])
  let kindLabel: string
  let sourceText: string
  let sourceTitle: string
  if (matched.phase === 'reminder') {
    kindLabel = t('context.reminder')
    sourceText = t('context.reminderSource', { path: matched.path })
    sourceTitle = matched.path
  } else if (matched.phase === 'nudge') {
    kindLabel = t('context.nudge')
    sourceText = t('context.nudgeTurns', { turns: matched.turns })
    sourceTitle = sourceText
  } else if (matched.phase === 'update' && matched.fromRevision !== undefined) {
    kindLabel = t('context.update')
    sourceText = t('context.sourceUpdate', {
      from: shortRevision(matched.fromRevision),
      to: shortRevision(matched.revision),
    })
    sourceTitle = `${matched.fromRevision} → ${matched.revision}`
  } else {
    kindLabel = matched.phase === 'update' ? t('context.update') : t('context.baseline')
    sourceText = t('context.source', { revision: shortRevision(matched.revision) })
    sourceTitle = matched.revision
  }
  return (
    <section
      className={css.root}
      data-memory-context={matched.phase}
      data-memory-context-open={open || undefined}
      aria-label={kindLabel}
    >
      <div className={css.header}>
        <span className={css.icon} aria-hidden="true"><IconQuoteOutlineRegular size={16} /></span>
        <span className={css.label} data-memory-context-label>{kindLabel}</span>
        {(matched.phase === 'baseline' || matched.phase === 'update') && (
          <span className={css.reference}>{t('context.reference')}</span>
        )}
        {(matched.phase === 'baseline' || matched.phase === 'update') && matched.reset === true && (
          <span className={css.reset} data-memory-context-reset>{t('context.reset')}</span>
        )}
        <button
          type="button"
          className={css.toggle}
          aria-expanded={open}
          aria-controls={contentId}
          aria-label={t(open ? 'context.collapse' : 'context.expand')}
          onClick={toggle}
        >
          {open ? <IconChevronUpOutlineRegular size={14} /> : <IconChevronDownOutlineRegular size={14} />}
        </button>
      </div>
      <div className={css.source} data-memory-context-source>
        {matched.phase === 'reminder'
          ? (
            <span className={css.path} title={sourceTitle} data-memory-context-path>
              {sourceText}
            </span>
          )
          : (
            <span className={css.revision} title={sourceTitle} data-memory-context-revision>{sourceText}</span>
          )}
        <span className={css.separator} aria-hidden="true">·</span>
        <span className={css.identity} title={matched.identity} data-memory-context-identity>
          {t('context.identity', { identity: matched.identity })}
        </span>
      </div>
      {matched.phase === 'reminder' && (
        <p className={css.disclaimer} data-memory-context-disclaimer>
          {t('context.reminderDisclaimer')}
        </p>
      )}
      {open && (
        <div className={css.body} id={contentId}>
          <pre className={css.content} data-memory-context-content>{text}</pre>
          {truncated && <p className={css.truncated}>{t('context.truncated', { count: MAX_CONTEXT_CHARS })}</p>}
        </div>
      )}
    </section>
  )
}
