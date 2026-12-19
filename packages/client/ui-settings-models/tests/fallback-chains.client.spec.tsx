// @vitest-environment jsdom
/** Fallback-chain settings section: create, edit, reorder, validate, delete, localization, and accessibility. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Schema from '@deepseek-ai/schemastery'
import type { ModelCatalog } from '@deepseek-ai/dsh-api-settings-controller/types'
import type { SettingsNamespaceView, SettingsPathOpView } from '@deepseek-ai/dsh-api-remotes/client'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import type { FallbackChainSpec } from '@deepseek-ai/dsh-llm/types'
import {
  FallbackChainsSection, chainsFromNamespace, createChainDraft, validateFallbackChainDraft,
} from '../src/client/FallbackChainsSection.tsx'
import type { FallbackChainsSectionProps } from '../src/client/FallbackChainsSection.tsx'
import type { ModelsOperations, SettingsWriteOutcome } from '../src/client/operations.ts'
import { de, en, es, fr, ja, pt, ru, zh } from '../src/client/locales.ts'
import { settingsSchema } from './settings-schema.client.ts'

afterEach(cleanup)

const LLM_SCHEMA = Schema.object({
  fallbackChains: Schema.array(Schema.object({
    id: Schema.string().required(),
    name: Schema.string().required(),
    entries: Schema.array(Schema.object({
      provider: Schema.string().required(),
      model: Schema.string().required(),
      reasoningEffort: Schema.string(),
    })).required(),
    retryLimit: Schema.number(),
  })).default([]).volatile(),
})

const CATALOG: ModelCatalog = {
  default: { provider: 'deepseek-official', model: 'deepseek-chat' },
  routableProviders: ['deepseek-official', 'openai'],
  groups: [
    {
      id: 'deepseek-official',
      name: 'DeepSeek',
      models: [
        { id: 'deepseek-chat', name: 'DeepSeek Chat' },
        { id: 'deepseek-reasoner', name: 'DeepSeek Reasoner' },
      ],
    },
    {
      id: 'openai',
      name: 'OpenAI',
      models: [{
        id: 'gpt-5',
        name: 'GPT-5',
        reasoning: {
          efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }],
          defaultEffort: 'high',
        },
      }],
    },
  ],
  failures: [],
  chains: [],
}

const PRIMARY: FallbackChainSpec = {
  id: 'primary',
  name: 'Primary',
  entries: [
    { provider: 'deepseek-official', model: 'deepseek-chat' },
    { provider: 'openai', model: 'gpt-5', reasoningEffort: 'high' },
  ],
}

function makeNamespace(chains: readonly FallbackChainSpec[], revision = 3): SettingsNamespaceView {
  const value = JSON.parse(JSON.stringify({ fallbackChains: chains })) as JsonValue
  return {
    ns: 'llm',
    schema: JSON.parse(JSON.stringify(LLM_SCHEMA.toJSON())) as JsonValue,
    value,
    base: {},
    user: value,
    autoGenerate: false,
    applies: 'live',
    secrets: [],
    revision,
  }
}

type WriteSettings = ModelsOperations['writeSettings']

function mount(options: {
  chains?: readonly FallbackChainSpec[]
  catalog?: ModelCatalog | null
  readOnly?: boolean
  t?: (key: keyof typeof en) => string
  revision?: number
  write?: WriteSettings
} = {}) {
  const chains = options.chains ?? []
  const writeSpy = vi.fn((...args: Parameters<WriteSettings>): ReturnType<WriteSettings> => {
    if (options.write !== undefined) return options.write(...args)
    return Promise.resolve({ kind: 'written', view: makeNamespace(chains, options.revision ?? 3) })
  })
  const reload = vi.fn(async () => {})
  const operations: ModelsOperations = {
    storeCredential: vi.fn(async () => undefined),
    removeCredential: vi.fn(async () => undefined),
    writeSettings: writeSpy,
    discoverModels: vi.fn(async () => ({ kind: 'found' as const, models: [] })),
  }
  const props: FallbackChainsSectionProps = {
    namespace: makeNamespace(chains, options.revision ?? 3),
    catalog: options.catalog === undefined ? CATALOG : options.catalog,
    schema: settingsSchema,
    operations,
    readOnly: options.readOnly ?? false,
    t: options.t ?? (key => en[key]),
    reload,
  }
  const view = render(<FallbackChainsSection {...props} />)
  return {
    write: writeSpy,
    reload,
    props,
    rerender: (next: Partial<FallbackChainsSectionProps>): void => { view.rerender(<FallbackChainsSection {...props} {...next} />) },
  }
}

function entryGroup(position: number): HTMLElement {
  return screen.getByRole('group', { name: `Entry ${position}` })
}

function fillEntry(position: number, values: { provider: string; model: string; effort?: string }): void {
  const group = entryGroup(position)
  fireEvent.change(within(group).getByLabelText(en.chainProvider), { target: { value: values.provider } })
  fireEvent.change(within(group).getByLabelText(en.chainModel), { target: { value: values.model } })
  if (values.effort !== undefined) {
    fireEvent.change(within(group).getByLabelText(en.chainReasoningEffort), { target: { value: values.effort } })
  }
}

function applyButton(): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name: en.apply })
}

function fieldError(field: HTMLElement): string | undefined {
  const id = field.getAttribute('aria-describedby')
  if (id === null) return undefined
  let error: string | undefined
  for (const described of id.split(' ')) {
    const node = document.getElementById(described)
    if (node !== null) error = node.textContent ?? undefined
  }
  return error
}

describe('chainsFromNamespace', () => {
  it('reads valid chains and tolerates malformed stored values', () => {
    const namespace = makeNamespace([PRIMARY])
    expect(chainsFromNamespace(settingsSchema, namespace)).toEqual([PRIMARY])
    expect(chainsFromNamespace(settingsSchema, { ...namespace, value: { fallbackChains: 'broken' } })).toEqual([])
    expect(chainsFromNamespace(settingsSchema, {
      ...namespace,
      value: { fallbackChains: [null, { id: 'only', name: 'Only' }] },
    })).toEqual([{ id: 'only', name: 'Only', entries: [] }])
  })
})

describe('validateFallbackChainDraft', () => {
  it('accepts a trimmed chain and omits empty optional fields', () => {
    const result = validateFallbackChainDraft({
      id: ' primary ',
      name: ' Primary ',
      retryLimit: ' 2 ',
      entries: [
        { provider: ' deepseek-official ', model: ' deepseek-chat ', reasoningEffort: '' },
        { provider: ' openai ', model: ' gpt-5 ', reasoningEffort: ' high ' },
      ],
    }, [], key => en[key])
    expect(result.errors).toEqual({})
    expect(result.spec).toEqual({
      id: 'primary',
      name: 'Primary',
      retryLimit: 2,
      entries: [
        { provider: 'deepseek-official', model: 'deepseek-chat' },
        { provider: 'openai', model: 'gpt-5', reasoningEffort: 'high' },
      ],
    })
  })

  it('reports duplicate identifiers and names against other chains', () => {
    const result = validateFallbackChainDraft({
      id: PRIMARY.id,
      name: PRIMARY.name,
      retryLimit: '',
      entries: [
        { provider: 'a', model: 'one', reasoningEffort: '' },
        { provider: 'a', model: 'two', reasoningEffort: '' },
      ],
    }, [PRIMARY], key => en[key])
    expect(result.spec).toBeUndefined()
    expect(result.errors.id).toBe(en.chainIdDuplicate)
    expect(result.errors.name).toBe(en.chainNameDuplicate)
  })

  it.each(['-1', '1.5', 'abc', '99999999999999999999'])('refuses retry limit %s', (retryLimit) => {
    const result = validateFallbackChainDraft({
      id: 'new', name: 'New', retryLimit,
      entries: [
        { provider: 'a', model: 'one', reasoningEffort: '' },
        { provider: 'a', model: 'two', reasoningEffort: '' },
      ],
    }, [], key => en[key])
    expect(result.errors.retryLimit).toBe(en.chainRetryLimitInvalid)
  })

  it('refuses fewer than two entries and duplicate provider/model pairs', () => {
    const minimum = validateFallbackChainDraft({ ...createChainDraft(), entries: [{ provider: 'a', model: 'one', reasoningEffort: '' }] }, [], key => en[key])
    expect(minimum.errors.entries).toBe(en.chainEntriesMinimum)
    const duplicate = validateFallbackChainDraft({
      id: 'new', name: 'New', retryLimit: '',
      entries: [
        { provider: 'a', model: 'one', reasoningEffort: '' },
        { provider: 'a', model: 'one', reasoningEffort: '' },
      ],
    }, [], key => en[key])
    expect(duplicate.errors.entry).toEqual({ 1: { model: en.chainEntryDuplicate } })
  })
})

describe('FallbackChainsSection', () => {
  it('creates a chain with ordered entries, reasoning effort, and retry limit through settings.mutate', async () => {
    const { write, reload } = mount()
    expect(screen.getByRole('heading', { name: en.fallbackChains })).toBeTruthy()
    expect(screen.getByText(en.fallbackChainsEmpty)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: en.addFallbackChain }))
    expect(screen.getByText(en.createFallbackChain)).toBeTruthy()

    fireEvent.change(screen.getByLabelText(en.chainIdentifier), { target: { value: 'primary' } })
    fireEvent.change(screen.getByLabelText(en.chainName), { target: { value: 'Primary' } })
    fillEntry(1, { provider: 'deepseek-official', model: 'deepseek-chat' })
    fillEntry(2, { provider: 'openai', model: 'gpt-5', effort: 'high' })
    fireEvent.change(screen.getByLabelText(en.chainRetryLimit), { target: { value: '2' } })

    fireEvent.click(applyButton())
    await waitFor(() => { expect(write).toHaveBeenCalledTimes(1) })
    const [ns, ops, revision] = write.mock.calls[0]!
    expect(ns).toBe('llm')
    expect(revision).toBe(3)
    expect(ops).toEqual([{
      op: 'set',
      path: ['fallbackChains'],
      value: [{
        id: 'primary',
        name: 'Primary',
        retryLimit: 2,
        entries: [
          { provider: 'deepseek-official', model: 'deepseek-chat' },
          { provider: 'openai', model: 'gpt-5', reasoningEffort: 'high' },
        ],
      }],
    }])
    await waitFor(() => { expect(reload).toHaveBeenCalledTimes(1) })
    expect((await screen.findByRole('status')).textContent).toBe('Saved fallback chain Primary.')
  })

  it('reorders entries with keyboard-accessible move buttons before saving', async () => {
    const chain: FallbackChainSpec = {
      id: 'order',
      name: 'Order',
      entries: [
        { provider: 'deepseek-official', model: 'deepseek-chat' },
        { provider: 'openai', model: 'gpt-5' },
        { provider: 'deepseek-official', model: 'deepseek-reasoner' },
      ],
    }
    const { write } = mount({ chains: [chain] })
    fireEvent.click(screen.getByRole('button', { name: 'Edit fallback chain Order' }))

    const up = (position: number): HTMLElement => screen.getByRole('button', { name: `Move entry ${position} up` })
    const down = (position: number): HTMLElement => screen.getByRole('button', { name: `Move entry ${position} down` })
    expect(up(1)).toHaveProperty('disabled', true)
    expect(down(3)).toHaveProperty('disabled', true)

    fireEvent.click(up(3))
    expect(within(entryGroup(2)).getByLabelText<HTMLSelectElement>(en.chainProvider).value).toBe('deepseek-official')
    expect(within(entryGroup(2)).getByLabelText<HTMLSelectElement>(en.chainModel).value).toBe('deepseek-reasoner')
    await waitFor(() => { expect((up(2) as HTMLButtonElement).disabled).toBe(false) })
    fireEvent.click(down(1))

    fireEvent.click(applyButton())
    await waitFor(() => { expect(write).toHaveBeenCalledTimes(1) })
    const [, ops] = write.mock.calls[0]!
    const value = (ops[0] as Extract<SettingsPathOpView, { op: 'set' }>).value
    expect(value).toEqual([{
      id: 'order',
      name: 'Order',
      entries: [
        { provider: 'deepseek-official', model: 'deepseek-reasoner' },
        { provider: 'deepseek-official', model: 'deepseek-chat' },
        { provider: 'openai', model: 'gpt-5' },
      ],
    }])
  })

  it('clears a reasoning effort the destination model does not offer', async () => {
    const catalog: ModelCatalog = {
      ...CATALOG,
      groups: CATALOG.groups.map(group => group.id === 'openai'
        ? { ...group, models: [...group.models, { id: 'gpt-5-mini', name: 'GPT-5 Mini' }] }
        : group),
    }
    const { write } = mount({ chains: [PRIMARY], catalog })
    fireEvent.click(screen.getByRole('button', { name: 'Edit fallback chain Primary' }))
    const second = entryGroup(2)
    expect(within(second).getByLabelText<HTMLSelectElement>(en.chainReasoningEffort).value).toBe('high')
    fireEvent.change(within(second).getByLabelText(en.chainModel), { target: { value: 'gpt-5-mini' } })
    expect(within(second).getByLabelText<HTMLSelectElement>(en.chainReasoningEffort).value).toBe('')
    fireEvent.click(applyButton())
    await waitFor(() => { expect(write).toHaveBeenCalledTimes(1) })
    const [, ops] = write.mock.calls[0]!
    expect((ops[0] as Extract<SettingsPathOpView, { op: 'set' }>).value).toEqual([{
      ...PRIMARY,
      entries: [
        { provider: 'deepseek-official', model: 'deepseek-chat' },
        { provider: 'openai', model: 'gpt-5-mini' },
      ],
    }])
  })

  it('keeps an open editor on its chain when the list shifts', async () => {
    const backup: FallbackChainSpec = {
      id: 'backup',
      name: 'Backup',
      entries: [
        { provider: 'deepseek-official', model: 'deepseek-chat' },
        { provider: 'openai', model: 'gpt-5' },
      ],
    }
    const { write, rerender } = mount({ chains: [PRIMARY, backup] })
    fireEvent.click(screen.getByRole('button', { name: 'Edit fallback chain Backup' }))
    rerender({ namespace: makeNamespace([backup], 4) })
    expect(screen.getByLabelText<HTMLInputElement>(en.chainIdentifier).value).toBe('backup')
    fireEvent.change(screen.getByLabelText(en.chainName), { target: { value: 'Renamed backup' } })
    fireEvent.click(applyButton())
    await waitFor(() => { expect(write).toHaveBeenCalledTimes(1) })
    expect((write.mock.calls[0]![1][0] as Extract<SettingsPathOpView, { op: 'set' }>).value).toEqual([{
      ...backup,
      name: 'Renamed backup',
    }])
  })

  it('closes an open editor when its chain is deleted', () => {
    const { write, rerender } = mount({ chains: [PRIMARY] })
    fireEvent.click(screen.getByRole('button', { name: 'Edit fallback chain Primary' }))
    rerender({ namespace: makeNamespace([], 4) })
    expect(screen.queryByLabelText(en.chainIdentifier)).toBeNull()
    expect(write).not.toHaveBeenCalled()
  })

  it('renames a chain while keeping its stable identifier', async () => {
    const { write } = mount({ chains: [PRIMARY] })
    fireEvent.click(screen.getByRole('button', { name: 'Edit fallback chain Primary' }))
    const identifier = screen.getByLabelText<HTMLInputElement>(en.chainIdentifier)
    expect(identifier.value).toBe('primary')
    expect(identifier.readOnly).toBe(true)
    expect(identifier.getAttribute('aria-describedby')).toBeTruthy()
    fireEvent.change(screen.getByLabelText(en.chainName), { target: { value: 'Renamed' } })
    fireEvent.click(applyButton())
    await waitFor(() => { expect(write).toHaveBeenCalledTimes(1) })
    const [, ops] = write.mock.calls[0]!
    expect((ops[0] as Extract<SettingsPathOpView, { op: 'set' }>).value).toEqual([{
      ...PRIMARY,
      name: 'Renamed',
    }])
  })

  it('reports field-level errors, keeps the draft, and focuses the first refused field', async () => {
    const { write } = mount()
    fireEvent.click(screen.getByRole('button', { name: en.addFallbackChain }))
    fireEvent.change(screen.getByLabelText(en.chainRetryLimit), { target: { value: '-1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Delete entry 2' }))
    fireEvent.click(applyButton())
    expect(write).not.toHaveBeenCalled()

    const identifier = screen.getByLabelText(en.chainIdentifier)
    expect(identifier.getAttribute('aria-invalid')).toBe('true')
    expect(fieldError(identifier)).toBe(en.chainIdRequired)
    expect(document.activeElement).toBe(identifier)

    const name = screen.getByLabelText(en.chainName)
    expect(fieldError(name)).toBe(en.chainNameRequired)
    const retry = screen.getByLabelText(en.chainRetryLimit)
    expect(fieldError(retry)).toBe(en.chainRetryLimitInvalid)
    expect(screen.getByText(en.chainEntriesMinimum)).toBeTruthy()
    const provider = within(entryGroup(1)).getByLabelText(en.chainProvider)
    expect(fieldError(provider)).toBe(en.chainProviderRequired)
    const model = within(entryGroup(1)).getByLabelText(en.chainModel)
    expect(fieldError(model)).toBe(en.chainModelRequired)

    // Correcting a field clears its mark while the draft keeps every other value.
    fireEvent.change(identifier, { target: { value: 'fixed' } })
    expect(identifier.getAttribute('aria-invalid')).toBeNull()
    expect(screen.queryByText(en.chainIdRequired)).toBeNull()
    expect(screen.getByLabelText<HTMLInputElement>(en.chainRetryLimit).value).toBe('-1')
  })

  it('refuses duplicate entries and duplicate chain identifiers or names from the form', async () => {
    const { write } = mount({ chains: [PRIMARY] })
    fireEvent.click(screen.getByRole('button', { name: en.addFallbackChain }))
    fireEvent.change(screen.getByLabelText(en.chainIdentifier), { target: { value: 'primary' } })
    fireEvent.change(screen.getByLabelText(en.chainName), { target: { value: 'Primary' } })
    fillEntry(1, { provider: 'deepseek-official', model: 'deepseek-chat' })
    fillEntry(2, { provider: 'deepseek-official', model: 'deepseek-chat' })
    fireEvent.change(screen.getByLabelText(en.chainRetryLimit), { target: { value: '1.5' } })
    fireEvent.click(applyButton())
    expect(write).not.toHaveBeenCalled()

    expect(fieldError(screen.getByLabelText(en.chainIdentifier))).toBe(en.chainIdDuplicate)
    expect(fieldError(screen.getByLabelText(en.chainName))).toBe(en.chainNameDuplicate)
    expect(fieldError(screen.getByLabelText(en.chainRetryLimit))).toBe(en.chainRetryLimitInvalid)
    const secondModel = within(entryGroup(2)).getByLabelText(en.chainModel)
    expect(fieldError(secondModel)).toBe(en.chainEntryDuplicate)
  })

  it('adds and removes entries and keeps entered values through re-renders', () => {
    const { rerender, props } = mount()
    fireEvent.click(screen.getByRole('button', { name: en.addFallbackChain }))
    fireEvent.change(screen.getByLabelText(en.chainIdentifier), { target: { value: 'draft' } })
    fireEvent.click(screen.getByRole('button', { name: en.chainAddEntry }))
    expect(screen.getByRole('group', { name: 'Entry 3' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Delete entry 3' }))
    expect(screen.queryByRole('group', { name: 'Entry 3' })).toBeNull()

    fireEvent.change(screen.getByLabelText(en.chainName), { target: { value: 'Draft name' } })
    // A background snapshot refresh must preserve the open draft.
    rerender({
      ...props,
      namespace: makeNamespace([{
        id: 'other', name: 'Other',
        entries: [{ provider: 'deepseek-official', model: 'deepseek-chat' }, { provider: 'openai', model: 'gpt-5' }],
      }], 4),
    })
    expect(screen.getByLabelText<HTMLInputElement>(en.chainName).value).toBe('Draft name')
    expect(screen.getByLabelText<HTMLInputElement>(en.chainIdentifier).value).toBe('draft')
  })

  it('fences a save to the revision the editor opened at', async () => {
    const { write, props, rerender } = mount({ chains: [PRIMARY] })
    fireEvent.click(screen.getByRole('button', { name: 'Edit fallback chain Primary' }))
    fireEvent.change(screen.getByLabelText(en.chainName), { target: { value: 'Edited' } })
    rerender({ ...props, namespace: makeNamespace([PRIMARY], 7) })
    fireEvent.click(applyButton())
    await waitFor(() => { expect(write).toHaveBeenCalledTimes(1) })
    expect(write.mock.calls[0]?.[2]).toBe(3)
  })

  it('supports manual provider and model entry when the model catalog is unavailable', async () => {
    const { write } = mount({ catalog: null })
    fireEvent.click(screen.getByRole('button', { name: en.addFallbackChain }))
    fireEvent.change(screen.getByLabelText(en.chainIdentifier), { target: { value: 'manual' } })
    fireEvent.change(screen.getByLabelText(en.chainName), { target: { value: 'Manual' } })
    const first = entryGroup(1)
    fireEvent.change(within(first).getByLabelText(en.chainProvider), { target: { value: 'custom' } })
    fireEvent.change(within(first).getByLabelText(en.chainModel), { target: { value: 'one' } })
    fireEvent.change(within(first).getByLabelText(en.chainReasoningEffort), { target: { value: 'high' } })
    const second = entryGroup(2)
    fireEvent.change(within(second).getByLabelText(en.chainProvider), { target: { value: 'custom' } })
    fireEvent.change(within(second).getByLabelText(en.chainModel), { target: { value: 'two' } })
    fireEvent.click(applyButton())
    await waitFor(() => { expect(write).toHaveBeenCalledTimes(1) })
    const [, ops] = write.mock.calls[0]!
    expect((ops[0] as Extract<SettingsPathOpView, { op: 'set' }>).value).toEqual([{
      id: 'manual',
      name: 'Manual',
      entries: [
        { provider: 'custom', model: 'one', reasoningEffort: 'high' },
        { provider: 'custom', model: 'two' },
      ],
    }])
  })

  it('cancels an open draft and preserves the stored values when reopened', () => {
    const { write } = mount({ chains: [PRIMARY] })
    fireEvent.click(screen.getByRole('button', { name: 'Edit fallback chain Primary' }))
    fireEvent.change(screen.getByLabelText(en.chainName), { target: { value: 'Discarded' } })
    fireEvent.click(screen.getByRole('button', { name: en.cancel }))
    expect(write).not.toHaveBeenCalled()
    expect(screen.queryByText(en.editFallbackChainTitle)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Edit fallback chain Primary' }))
    expect(screen.getByLabelText<HTMLInputElement>(en.chainName).value).toBe('Primary')
  })

  it('disables writes and opens a read-only draft when the document is read-only', () => {
    mount({ chains: [PRIMARY], readOnly: true })
    const add = screen.getByRole<HTMLButtonElement>('button', { name: en.addFallbackChain })
    expect(add.disabled).toBe(true)
    const remove = screen.getByRole<HTMLButtonElement>('button', { name: 'Delete fallback chain Primary' })
    expect(remove.disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Edit fallback chain Primary' }))
    expect(screen.getByLabelText<HTMLInputElement>(en.chainName).disabled).toBe(true)
    expect(applyButton().disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: en.cancel }).disabled).toBe(false)
  })

  it('keeps the draft open and reports a conflict or Host refusal', async () => {
    const conflict = vi.fn(async (): Promise<SettingsWriteOutcome> => ({ kind: 'conflict', message: 'stale' }))
    const first = mount({ chains: [PRIMARY], write: conflict })
    fireEvent.click(screen.getByRole('button', { name: 'Edit fallback chain Primary' }))
    fireEvent.change(screen.getByLabelText(en.chainName), { target: { value: 'Edited' } })
    fireEvent.click(applyButton())
    expect(await screen.findByText(en.conflict)).toBeTruthy()
    expect(screen.getByLabelText<HTMLInputElement>(en.chainName).value).toBe('Edited')
    expect(conflict).toHaveBeenCalledWith('llm', expect.any(Array), 3)
    cleanup()

    const refused = vi.fn(async (): Promise<SettingsWriteOutcome> => ({ kind: 'refused', message: 'Host refused the write' }))
    mount({ chains: [PRIMARY], write: refused })
    fireEvent.click(screen.getByRole('button', { name: 'Edit fallback chain Primary' }))
    fireEvent.change(screen.getByLabelText(en.chainName), { target: { value: 'Edited again' } })
    fireEvent.click(applyButton())
    expect(await screen.findByText('Host refused the write')).toBeTruthy()
    expect(screen.getByLabelText<HTMLInputElement>(en.chainName).value).toBe('Edited again')
    expect(first.write).toHaveBeenCalledTimes(1)
  })

  it('deletes a chain only after confirmation and reports a refused deletion', async () => {
    const { write, reload } = mount({ chains: [PRIMARY] })
    fireEvent.click(screen.getByRole('button', { name: 'Delete fallback chain Primary' }))
    let dialog = screen.getByRole('dialog', { name: 'Delete fallback chain Primary?' })
    expect(within(dialog).getByText(en.deleteFallbackChainDescription.replace('{chain}', 'Primary'))).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: en.cancel }))
    expect(write).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Delete fallback chain Primary' }))
    dialog = screen.getByRole('dialog', { name: 'Delete fallback chain Primary?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete fallback chain Primary' }))
    await waitFor(() => { expect(write).toHaveBeenCalledTimes(1) })
    expect(write).toHaveBeenCalledWith('llm', [{ op: 'set', path: ['fallbackChains'], value: [] }], 3)
    await waitFor(() => { expect(reload).toHaveBeenCalledTimes(1) })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps the delete confirmation open when the deletion conflicts', async () => {
    const write = vi.fn(async (): Promise<SettingsWriteOutcome> => ({ kind: 'conflict', message: 'stale' }))
    mount({ chains: [PRIMARY], write })
    fireEvent.click(screen.getByRole('button', { name: 'Delete fallback chain Primary' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete fallback chain Primary?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete fallback chain Primary' }))
    expect(await screen.findByText(en.conflict)).toBeTruthy()
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('renders localized copy, labels, and validation messages in Chinese', async () => {
    const { write } = mount({ t: key => zh[key] })
    expect(screen.getByRole('heading', { name: zh.fallbackChains })).toBeTruthy()
    expect(screen.getByText(zh.fallbackChainsEmpty)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: zh.addFallbackChain }))
    fireEvent.click(screen.getByRole('button', { name: zh.apply }))
    expect(write).not.toHaveBeenCalled()
    expect(screen.getByText(zh.chainIdRequired)).toBeTruthy()
    expect(screen.getByText(zh.chainNameRequired)).toBeTruthy()
    expect(screen.getAllByText(zh.chainProviderRequired)).toHaveLength(2)
    expect(screen.getAllByText(zh.chainModelRequired)).toHaveLength(2)
    expect(screen.getAllByRole('button', { name: zh.chainMoveUp.replace('{position}', '2') }).length).toBeGreaterThan(0)
  })

  it('keeps every locale dictionary complete and free of empty copy', () => {
    const englishKeys = Object.keys(en).sort()
    for (const dictionary of [zh, ja, es, fr, de, ru, pt]) {
      expect(Object.keys(dictionary).sort()).toEqual(englishKeys)
      for (const key of englishKeys) {
        expect(dictionary[key as keyof typeof en].trim().length).toBeGreaterThan(0)
      }
    }
  })
})
