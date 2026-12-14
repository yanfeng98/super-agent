// @vitest-environment jsdom
/**
 * PersistentChip over the `persistent` projection: the seat stays empty while
 * the capability is absent or the settled mode is off; an active mode or an
 * in-flight switch renders the chip, and only the projection clears it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { bindSnapshotSelector, makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import type { PersistentProjection } from '@deepseek-ai/dsh-persistent-mode/client'
import { PersistentChip, type PersistentChipProps } from '../src/client/PersistentChip.tsx'
import { zh } from '../src/client/locales.ts'

afterEach(cleanup)

// The framework-injected t seat, stubbed over the zh dictionaries (the default locale).
const t: PersistentChipProps['t'] = makeTranslate(zh)

/** The standard-kit projection seat, stubbed over one observable value. */
function projectionHook(store: ReturnType<typeof createSnapshotStore<PersistentProjection | undefined>>) {
  const select = bindSnapshotSelector(store)
  return (key: string, selector?: (value: unknown) => unknown): unknown =>
    key === 'persistent' ? select(value => (selector ?? ((projection: unknown) => projection))(value)) : undefined
}

function setup(
  persistent: PersistentProjection | undefined,
  exitPersistentMode = vi.fn(() => Promise.resolve<string | null>(null)),
  locked = false,
) {
  const store = createSnapshotStore<PersistentProjection | undefined>(persistent)
  const props = { useProjection: projectionHook(store), locked, exitPersistentMode, t } as PersistentChipProps
  const view = render(<PersistentChip {...props} />)
  return { store, exitPersistentMode, view }
}

const chip = () => screen.getByRole('button', { name: '持续模式已开启，按下关闭' })
const pendingChip = () => screen.getByRole('button', { name: '持续模式将在下一步切换' })

describe('PersistentChip', () => {
  it('renders nothing for an absent capability or a settled inactive mode', () => {
    const absent = setup(undefined)
    expect(absent.view.container.innerHTML).toBe('')
    cleanup()
    const inactive = setup({ active: false, pending: false })
    expect(inactive.view.container.innerHTML).toBe('')
  })

  it('renders the active status with the infinity mark and the turn-off affordance', () => {
    setup({ active: true, pending: false })
    expect(chip().textContent).toBe('∞持续')
    expect(chip().getAttribute('title')).toBe('持续模式已开启 — 点击关闭（/persistent off）')
    expect((chip() as HTMLButtonElement).disabled).toBe(false)
    expect(chip().getAttribute('aria-busy')).toBeNull()
    const glyph = chip().querySelector('span[aria-hidden]')
    expect(glyph?.textContent).toBe('∞')
  })

  it('renders a pending switch as busy and refuses to dispatch', () => {
    const { exitPersistentMode } = setup({ active: false, pending: true })
    expect(pendingChip().textContent).toBe('∞持续')
    expect(pendingChip().getAttribute('aria-busy')).toBe('true')
    expect(pendingChip().getAttribute('title')).toBe('持续模式将在下一步切换')
    expect((pendingChip() as HTMLButtonElement).disabled).toBe(true)
    cleanup()
    setup({ active: true, pending: true })
    expect(pendingChip().getAttribute('aria-busy')).toBe('true')
    fireEvent.click(pendingChip())
    expect(exitPersistentMode).not.toHaveBeenCalled()
  })

  it('executes /persistent off once and follows the projection through the switch', async () => {
    let resolve!: (value: string | null) => void
    const exitPersistentMode = vi.fn(() => new Promise<string | null>((done) => { resolve = done }))
    const { store } = setup({ active: true, pending: false }, exitPersistentMode)
    fireEvent.click(chip())
    expect(exitPersistentMode).toHaveBeenCalledTimes(1)
    fireEvent.click(chip())
    expect(exitPersistentMode).toHaveBeenCalledTimes(1)

    // The host reports the switch as pending: the same chip waits, busy and disabled.
    store.set({ active: true, pending: true })
    await waitFor(() => {
      expect(pendingChip().getAttribute('aria-busy')).toBe('true')
    })
    expect((pendingChip() as HTMLButtonElement).disabled).toBe(true)

    resolve(null)
    // The host commits the exit: the seat empties.
    store.set({ active: false, pending: false })
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: '持续模式将在下一步切换' })).toBeNull()
    })
  })

  it('disables under the locked owner prop', () => {
    setup({ active: true, pending: false }, vi.fn(), true)
    expect((chip() as HTMLButtonElement).disabled).toBe(true)
  })

  it('surfaces admission and transport failures while staying visible', async () => {
    const exitPersistentMode = vi.fn()
      .mockResolvedValueOnce('host said no')
      .mockRejectedValueOnce(new Error('network down'))
      .mockRejectedValueOnce('socket closed')
    setup({ active: true, pending: false }, exitPersistentMode)

    fireEvent.click(chip())
    expect((await screen.findByText('退出持续模式失败')).getAttribute('title')).toBe('host said no')
    expect(chip()).toBeTruthy()

    fireEvent.click(chip())
    expect(await screen.findByTitle('network down')).toBeTruthy()

    fireEvent.click(chip())
    expect(await screen.findByTitle('socket closed')).toBeTruthy()
  })

  it('ignores in-flight fulfillment and rejection after unmount', () => {
    let resolve!: (value: string | null) => void
    const successful = setup(
      { active: true, pending: false },
      vi.fn(() => new Promise<string | null>((done) => { resolve = done })),
    )
    fireEvent.click(chip())
    successful.view.unmount()
    expect(() => { resolve(null) }).not.toThrow()

    let reject!: (reason: unknown) => void
    const exitPersistentMode = vi.fn(() => new Promise<string | null>((_done, fail) => { reject = fail }))
    const { view } = setup({ active: true, pending: false }, exitPersistentMode)
    fireEvent.click(chip())
    view.unmount()
    expect(() => { reject(new Error('late')) }).not.toThrow()
  })
})
