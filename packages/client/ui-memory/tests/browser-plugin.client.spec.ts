/**
 * ui-memory browser half on a real SlotRegistry: the main page, sidebar entry,
 * and Chat context chain register with localized labels, route only memory
 * sources to the dedicated block, and unregister on teardown.
 */
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { resolveSlotLabel } from '@deepseek-ai/dsh-client-ui-slots/client'
import { apply, inject } from '../src/client/index.ts'
import { apply as nodeApply } from '../src/index.ts'
import { MemoryContextBlock } from '../src/client/MemoryContextBlock.tsx'
import { MemoryPage } from '../src/client/MemoryPage.tsx'
import { MemoryIcon } from '../src/client/MemoryIcon.tsx'

async function bench() {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  const slots = ctx.get('slots') as SlotRegistry
  slots.register({
    name: 'root',
    children: {
      'main': { kind: 'keyed', scope: 'root' },
      'sidebar.panellist': { kind: 'list', scope: 'root' },
      'conversation.chat.context': { kind: 'chain', scope: 'session' },
    },
  } as never, () => null)
  ctx.provide('locale', new LocaleRuntime(ctx))
  const memory = {
    workspaceSnapshot: vi.fn(),
    workspaceRead: vi.fn(),
    workspaceWrite: vi.fn(),
    workspaceDelete: vi.fn(),
    workspaceDream: vi.fn(),
  }
  ctx.provide('remote', { memory })
  ctx.provide('remote.memory', memory)
  return { ctx, slots, memory }
}

describe('ui-memory browser apply', () => {
  it('declares its services', () => {
    expect(inject).toEqual(['slots', 'locale', 'remote', 'remote.memory'])
  })

  it('node-half apply is an intentional no-op', () => {
    expect(() => { nodeApply() }).not.toThrow()
  })

  it('registers the main panel, sidebar entry, and memory context chain then disposes them', async () => {
    const b = await bench()
    const fiber = b.ctx.plugin({ inject: [...inject], apply })
    await fiber.await()

    const main = b.slots.entries('main')
    expect(main).toHaveLength(1)
    expect(main[0]?.options.key).toBe('memory')
    expect(main[0]?.component).toBe(MemoryPage)

    const sidebar = b.slots.entries('sidebar.panellist')
    expect(sidebar).toHaveLength(1)
    expect(sidebar[0]?.options.id).toBe('memory')
    expect(sidebar[0]?.component).toBe(MemoryIcon)
    expect(resolveSlotLabel(sidebar[0]?.options.label)).toBe('Memory')

    const chain = b.slots.entries('conversation.chat.context')
    expect(chain).toHaveLength(1)
    expect(chain[0]?.component).toBe(MemoryContextBlock)
    const select = chain[0]?.select as (owner: { source: unknown }) => unknown
    expect(select({ source: { kind: 'user' } })).toBeNull()
    expect(select({
      source: {
        kind: 'memory', phase: 'baseline', identity: '/repo', revision: 'a'.repeat(40),
      },
    })).toEqual({ phase: 'baseline', identity: '/repo', revision: 'a'.repeat(40) })
    expect(select({
      source: {
        kind: 'memory', form: 'recall', phase: 'reminder', identity: '/repo', path: 'notes/deploy.md',
      },
    })).toEqual({ phase: 'reminder', identity: '/repo', path: 'notes/deploy.md' })

    await fiber.dispose()
    expect(b.slots.entries('main')).toHaveLength(0)
    expect(b.slots.entries('sidebar.panellist')).toHaveLength(0)
    expect(b.slots.entries('conversation.chat.context')).toHaveLength(0)
  })
})
