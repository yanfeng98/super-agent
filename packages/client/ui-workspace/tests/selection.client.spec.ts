// @vitest-environment jsdom
/** Management eligibility: which listed Sessions a bulk selection may include. */
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { describe, expect, it } from 'vitest'
import { type SelectionCandidate, selectableScopeIds, selectionBlock } from '../src/client/selection.ts'

const sid = (id: string): SessionId => id as SessionId

function candidate(id: string, overrides: Partial<SelectionCandidate> = {}): SelectionCandidate {
  return {
    id: sid(id),
    blank: false,
    running: false,
    runningSubagentCount: 0,
    ...overrides,
  }
}

describe('selectionBlock', () => {
  it('reports no blocking reason for the provisional New Session row, which renders no checkbox', () => {
    expect(selectionBlock(candidate('blank', { blank: true }), false)).toBeUndefined()
  })

  it('reports access denial before any live work', () => {
    const busy = candidate('busy', { running: true, runningSubagentCount: 2, pendingInteraction: 'approval' })
    expect(selectionBlock(busy, true)).toBe('denied')
    expect(selectionBlock(busy, false)).toBe('pending')
  })

  it('reports a running turn, then a running direct subagent', () => {
    expect(selectionBlock(candidate('turn', { running: true }), false)).toBe('running')
    expect(selectionBlock(candidate('child', { runningSubagentCount: 1 }), false)).toBe('subagents')
    expect(selectionBlock(candidate('idle'), false)).toBeUndefined()
  })
})

describe('selectableScopeIds', () => {
  it('skips blanks, denied Sessions and live work while keeping scope order', () => {
    const ids = selectableScopeIds([
      candidate('first'),
      candidate('blank', { blank: true }),
      candidate('denied'),
      candidate('running', { running: true }),
      candidate('child', { runningSubagentCount: 1 }),
      candidate('waiting', { pendingInteraction: 'question' }),
      candidate('last'),
    ], new Set([sid('denied')]))
    expect(ids).toEqual([sid('first'), sid('last')])
  })
})
