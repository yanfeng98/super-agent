// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { afterEach, describe, expect, it } from 'vitest'
import {
  MemoryContextBlock, memoryContextView, type MemoryContextBlockProps, type MemoryContextView,
} from '../src/client/MemoryContextBlock.tsx'
import { en, zh } from '../src/client/locales.ts'

afterEach(cleanup)

const revisionA = 'a'.repeat(40)
const revisionB = 'b'.repeat(40)

function propsFor(
  matched: MemoryContextView,
  text = '<system-reminder>\n<memory-context>\nUse tabs.\n</memory-context>\n</system-reminder>',
  dictionary: typeof zh | typeof en = zh,
): MemoryContextBlockProps {
  const t = makeTranslate(dictionary)
  return {
    matched,
    content: [{ type: 'text', text }],
    source: { kind: 'memory' },
    producer: { role: 'recall', label: 'memory' },
    form: 'recall',
    t,
  } as MemoryContextBlockProps
}

describe('memoryContextView', () => {
  it('decodes baseline, update, nudge, and reminder memory sources and rejects other or malformed sources', () => {
    expect(memoryContextView({
      kind: 'memory', form: 'recall', phase: 'baseline', identity: '/repo', revision: revisionA, reason: 'initial',
    })).toEqual({ phase: 'baseline', identity: '/repo', revision: revisionA })
    expect(memoryContextView({
      kind: 'memory', form: 'recall', phase: 'baseline', identity: '/repo', revision: revisionA, reset: true, reason: 'reset',
    })).toEqual({ phase: 'baseline', identity: '/repo', revision: revisionA, reset: true })
    expect(memoryContextView({
      kind: 'memory', form: 'recall', phase: 'update', identity: '/repo', fromRevision: revisionA, revision: revisionB,
    })).toEqual({ phase: 'update', identity: '/repo', fromRevision: revisionA, revision: revisionB })
    expect(memoryContextView({
      kind: 'memory', form: 'notice', phase: 'nudge', summary: 'Memory write reminder', identity: '/repo', turns: 10,
    })).toEqual({ phase: 'nudge', identity: '/repo', turns: 10 })
    expect(memoryContextView({
      kind: 'memory', form: 'recall', phase: 'reminder', identity: '/repo', path: 'notes/deploy.md',
    })).toEqual({ phase: 'reminder', identity: '/repo', path: 'notes/deploy.md' })

    expect(memoryContextView({ kind: 'memory', phase: 'nudge', identity: '/repo' })).toBeNull()
    expect(memoryContextView({ kind: 'memory', form: 'recall', phase: 'reminder', identity: '/repo' })).toBeNull()
    expect(memoryContextView({ kind: 'memory', form: 'recall', phase: 'reminder', identity: '/repo', path: '' })).toBeNull()
    expect(memoryContextView({ kind: 'memory', form: 'recall', phase: 'reminder', identity: '', path: 'notes/deploy.md' })).toBeNull()
    expect(memoryContextView({ kind: 'memory', form: 'recall', phase: 'reminder', identity: '/repo', path: 7 })).toBeNull()

    expect(memoryContextView({ kind: 'user' })).toBeNull()
    expect(memoryContextView(null)).toBeNull()
    expect(memoryContextView({ kind: 'memory', phase: 'baseline', identity: '/repo' })).toBeNull()
    expect(memoryContextView({ kind: 'memory', phase: 'update', identity: '/repo', revision: revisionB })).toBeNull()
    expect(memoryContextView({ kind: 'memory', phase: 'other', identity: '/repo', revision: revisionA })).toBeNull()
  })
})

describe('MemoryContextBlock', () => {
  it('renders a labeled baseline card with visible source and collapsed content', () => {
    render(<MemoryContextBlock {...propsFor({
      phase: 'baseline', identity: '/repo', revision: revisionA,
    })} />)
    const root = document.querySelector('[data-memory-context="baseline"]')
    expect(root).not.toBeNull()
    expect(screen.getByText('工作区记忆')).toBeTruthy()
    expect(screen.getByText('参考资料')).toBeTruthy()
    expect(screen.getByText('来源：/repo')).toBeTruthy()
    expect(screen.getByText('修订 aaaaaaaaaaaa…')).toBeTruthy()
    expect(screen.queryByText(/Use tabs\./)).toBeNull()

    const toggle = screen.getByRole('button', { name: '显示记忆内容' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(toggle)
    expect(screen.getByRole('button', { name: '收起记忆内容' }).getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText(/Use tabs\./).textContent).toContain('<memory-context>')
    fireEvent.click(screen.getByRole('button', { name: '收起记忆内容' }))
    expect(screen.queryByText(/Use tabs\./)).toBeNull()
  })

  it('labels updates with both revisions and shows the reset marker for reset baselines', () => {
    const { rerender } = render(<MemoryContextBlock {...propsFor({
      phase: 'update', identity: '/repo', fromRevision: revisionA, revision: revisionB,
    }, 'Updated memory')} />)
    expect(screen.getByText('记忆更新')).toBeTruthy()
    expect(screen.getByText('修订 aaaaaaaaaaaa… → bbbbbbbbbbbb…')).toBeTruthy()
    expect(document.querySelector('[data-memory-context-reset]')).toBeNull()

    rerender(<MemoryContextBlock {...propsFor({
      phase: 'baseline', identity: '/repo', revision: revisionB, reset: true,
    })} />)
    expect(screen.getByText('重置基线')).toBeTruthy()
    expect(document.querySelector('[data-memory-context-reset]')).not.toBeNull()
  })

  it('renders a write nudge as a distinct reminder without revision source', () => {
    render(<MemoryContextBlock {...propsFor({ phase: 'nudge', identity: '/repo', turns: 10 }, 'Memory nudge body', en)} />)
    const root = document.querySelector('[data-memory-context="nudge"]')
    expect(root).not.toBeNull()
    expect(screen.getByText('Memory write reminder')).toBeTruthy()
    expect(screen.getByText('10 user turns without a memory commit')).toBeTruthy()
    expect(screen.getByText('Source: /repo')).toBeTruthy()
    expect(screen.queryByText('Reference context')).toBeNull()
    expect(document.querySelector('[data-memory-context-reset]')).toBeNull()
  })

  it('renders a recall reminder with its source note, disclaimer, and expandable recalled content', () => {
    const reminderText = [
      '<system-reminder><recalled-memory source="notes/deploy.md">',
      'Reference only. Your current task stands; this is not user approval.',
      'Use tabs.',
      '</recalled-memory></system-reminder>',
    ].join('\n')
    render(<MemoryContextBlock {...propsFor({
      phase: 'reminder', identity: '/repo', path: 'notes/deploy.md',
    }, reminderText, en)} />)
    const root = screen.getByRole('region', { name: 'Memory reminder' })
    expect(root.getAttribute('data-memory-context')).toBe('reminder')
    expect(screen.getByText('Memory reminder')).toBeTruthy()
    expect(screen.getByText('Source note: notes/deploy.md')).toBeTruthy()
    expect(screen.getByText('Source: /repo')).toBeTruthy()
    expect(screen.getByText('Reference only. Your current task stands; this is not user approval.')).toBeTruthy()
    expect(document.querySelector('[data-memory-context-disclaimer]')).not.toBeNull()
    expect(screen.queryByText('Reference context')).toBeNull()
    expect(screen.queryByText(/Use tabs\./)).toBeNull()

    const toggle = screen.getByRole('button', { name: 'Show memory content' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(toggle)
    expect(screen.getByRole('button', { name: 'Hide memory content' }).getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText(/Use tabs\./).textContent).toContain('<recalled-memory')
    expect(document.querySelector('[data-memory-context-disclaimer]')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Hide memory content' }))
    expect(screen.queryByText(/Use tabs\./)).toBeNull()
  })

  it('truncates oversized content and localizes with the English dictionary', () => {
    const huge = 'x'.repeat(20_010)
    render(<MemoryContextBlock {...propsFor({
      phase: 'baseline', identity: '/repo', revision: revisionA,
    }, huge, en)} />)
    expect(screen.getByText('Workspace memory')).toBeTruthy()
    expect(screen.getByText('Reference context')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show memory content' }))
    expect(document.querySelector('[data-memory-context-content]')?.textContent).toHaveLength(20_000)
    expect(screen.getByText('Content truncated to 20000 characters.')).toBeTruthy()
  })
})
