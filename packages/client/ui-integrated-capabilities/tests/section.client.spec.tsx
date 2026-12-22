// @vitest-environment jsdom
/** The integrated capabilities settings page as a person sees it. */

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { GlobalStandardProps } from '@deepseek-ai/dsh-client-ui-slots/client'
import { CapabilitiesSection, type CapabilitiesSectionProps } from '../src/client/CapabilitiesSection.tsx'
import type { CapabilitiesState } from '../src/client/capabilities-controller.ts'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

const t = (key: keyof typeof en, params?: Record<string, string | number>) => {
  const text = en[key]
  return params === undefined ? text : text.replace('{count}', String(params.count))
}

/** Render the section with a scripted controller face. */
function renderSection(state: Partial<CapabilitiesState> = {}) {
  const snapshot: CapabilitiesState = {
    loading: false,
    busy: false,
    memoryAvailable: true,
    memoryEnabled: false,
    workflowAvailable: true,
    workflowEnabled: false,
    teamWritable: true,
    teamDefaultEnabled: false,
    teamDefinitions: [],
    errorKey: undefined,
    errorDetail: undefined,
    ...state,
  }
  const store = createSnapshotStore(snapshot)
  const actions = {
    setMemoryEnabled: vi.fn(),
    setWorkflowEnabled: vi.fn(),
    setTeamDefaultEnabled: vi.fn(),
    saveTeamDefinitions: vi.fn(),
  }
  const props = {
    ...({} as GlobalStandardProps),
    t,
    close: () => {},
    useCapabilities: bindSnapshotSelector(store),
    ...actions,
  } as CapabilitiesSectionProps
  render(<CapabilitiesSection {...props} />)
  return actions
}

describe('CapabilitiesSection', () => {
  it('offers one switch for each capability', () => {
    renderSection()
    expect(screen.getByRole('heading', { name: en['section.label'] })).toBeTruthy()
    expect(screen.getByRole('switch', { name: en['memory.toggle'] })).toBeTruthy()
    expect(screen.getByRole('switch', { name: en['workflow.toggle'] })).toBeTruthy()
    expect(screen.getByRole('switch', { name: en['team.defaultEnabled'] })).toBeTruthy()
  })

  it('sends a toggle change to the controller', () => {
    const actions = renderSection()
    fireEvent.click(screen.getByRole('switch', { name: en['workflow.toggle'] }))
    expect(actions.setWorkflowEnabled).toHaveBeenCalledWith(true)
  })

  it('disables switches that the Host cannot write', () => {
    renderSection({ memoryAvailable: false, workflowAvailable: false, teamWritable: false })
    expect(screen.getByRole('switch', { name: en['memory.toggle'] }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByRole('switch', { name: en['workflow.toggle'] }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByRole('switch', { name: en['team.defaultEnabled'] }).hasAttribute('disabled')).toBe(true)
  })

  it('shows a persisted definition and saves a new one from the editor', () => {
    const actions = renderSection({
      teamDefinitions: [{ name: 'alpha', members: [{ category: 'quick-task', prompt: 'Review' }], boundaries: { maxMembers: 4 } }],
    })
    expect(screen.getByText('alpha')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: en['team.addDefinition'] }))
    fireEvent.change(screen.getByLabelText(en['team.name']), { target: { value: 'beta' } })
    fireEvent.click(screen.getByRole('button', { name: en['team.saveDefinition'] }))
    expect(actions.saveTeamDefinitions).toHaveBeenCalledWith([
      { name: 'alpha', members: [{ category: 'quick-task', prompt: 'Review' }], boundaries: { maxMembers: 4 } },
      { name: 'beta', members: [], boundaries: {} },
    ])
  })

  it('rejects an invalid or duplicate definition without overwriting existing ones', () => {
    const actions = renderSection({
      teamDefinitions: [{ name: 'alpha', members: [], boundaries: {} }],
    })
    fireEvent.click(screen.getByRole('button', { name: en['team.addDefinition'] }))
    fireEvent.change(screen.getByLabelText(en['team.name']), { target: { value: 'has space' } })
    fireEvent.click(screen.getByRole('button', { name: en['team.saveDefinition'] }))
    expect(screen.getByText(en['status.invalidDefinition'])).toBeTruthy()
    expect(actions.saveTeamDefinitions).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText(en['team.name']), { target: { value: 'alpha' } })
    fireEvent.click(screen.getByRole('button', { name: en['team.saveDefinition'] }))
    expect(screen.getByText(en['status.invalidDefinition'])).toBeTruthy()
    expect(actions.saveTeamDefinitions).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText(en['team.name']), { target: { value: 'beta' } })
    fireEvent.click(screen.getByRole('button', { name: en['team.addMember'] }))
    fireEvent.change(screen.getByLabelText(en['team.category']), { target: { value: 'quick-task' } })
    fireEvent.change(screen.getByLabelText(en['team.prompt']), { target: { value: 'Review' } })
    fireEvent.change(screen.getByLabelText(en['team.provider']), { target: { value: 'deepseek' } })
    fireEvent.click(screen.getByRole('button', { name: en['team.saveDefinition'] }))
    expect(screen.getByText(en['status.invalidDefinition'])).toBeTruthy()
    expect(actions.saveTeamDefinitions).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText(en['team.model']), { target: { value: 'deepseek-chat' } })
    fireEvent.click(screen.getByRole('button', { name: en['team.saveDefinition'] }))
    expect(actions.saveTeamDefinitions).toHaveBeenCalledWith([
      { name: 'alpha', members: [], boundaries: {} },
      {
        name: 'beta',
        members: [{ category: 'quick-task', provider: 'deepseek', model: 'deepseek-chat', prompt: 'Review' }],
        boundaries: {},
      },
    ])
  })
})
