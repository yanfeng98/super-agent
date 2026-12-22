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
    expect(screen.getByRole('switch', { name: en['memory.toggle'] }).disabled).toBe(true)
    expect(screen.getByRole('switch', { name: en['workflow.toggle'] }).disabled).toBe(true)
    expect(screen.getByRole('switch', { name: en['team.defaultEnabled'] }).disabled).toBe(true)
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
})
