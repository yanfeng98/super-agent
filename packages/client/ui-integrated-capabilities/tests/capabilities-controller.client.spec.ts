import { describe, expect, it, vi } from 'vitest'
import { stubConfigForm } from '@deepseek-ai/dsh-client-test-runtime'
import {
  CapabilitiesController,
  MEMORY_PLUGIN_IDS,
  WORKFLOW_BUNDLE,
  parseTeamDefinitions,
} from '../src/client/capabilities-controller.ts'

/** Build a controller with a scripted Host remote and settings form. */
function bench(options: {
  readonly plugins?: readonly Record<string, unknown>[]
  readonly bundles?: readonly Record<string, unknown>[]
  readonly active?: boolean
  readonly memoryEnabled?: boolean
} = {}) {
  const plugins = options.plugins ?? MEMORY_PLUGIN_IDS.map(id => ({ patchId: id, entryId: id, enabled: options.memoryEnabled ?? false }))
  const bundles = options.bundles ?? [{ name: WORKFLOW_BUNDLE, enabled: false }]
  const team = stubConfigForm<{ defaultEnabled?: boolean; definitions?: string }>()
  team.publish({ status: 'ready', writable: true, value: { defaultEnabled: false, definitions: '[]' }, user: {} })
  const remote = {
    pluginManager: {
      listPlugins: vi.fn(async () => ({ ok: true, value: plugins })),
      listBundles: vi.fn(async () => ({ ok: true, value: bundles })),
      setPluginEnabled: vi.fn(async (_id: string, _enabled: boolean) => ({ ok: true, value: { application: 'applied' } })),
      setBundleEnabled: vi.fn(async () => ({ ok: true, value: { application: 'applied' } })),
    },
  }
  const ctx = {
    remote,
    configForms: { get: vi.fn(() => team.scope) },
  } as never
  const controller = new CapabilitiesController(ctx)
  if (options.active !== false) controller.activate()
  return { controller, remote, team, ctx }
}

describe('parseTeamDefinitions', () => {
  it('returns valid definitions and drops invalid entries', () => {
    expect(parseTeamDefinitions(JSON.stringify([
      { name: 'alpha', members: [{ category: 'quick-task', prompt: 'Review' }], boundaries: { maxMembers: 4 } },
      { name: '' },
      { name: 'bad', boundaries: { maxMembers: -1 } },
    ]))).toEqual([
      {
        name: 'alpha',
        members: [{ category: 'quick-task', prompt: 'Review' }],
        boundaries: { maxMembers: 4 },
      },
      { name: 'bad', members: [], boundaries: {} },
    ])
  })

  it('treats absent or malformed text as empty', () => {
    expect(parseTeamDefinitions(undefined)).toEqual([])
    expect(parseTeamDefinitions('{')).toEqual([])
    expect(parseTeamDefinitions('{}')).toEqual([])
  })
})

describe('CapabilitiesController', () => {
  it('reads the Host state for all three capabilities', async () => {
    const { controller } = bench()
    await vi.waitFor(() => {
      expect(controller.getSnapshot().loading).toBe(false)
    })
    expect(controller.getSnapshot()).toMatchObject({
      memoryAvailable: true,
      memoryEnabled: false,
      workflowAvailable: true,
      workflowEnabled: false,
      teamWritable: true,
      teamDefaultEnabled: false,
    })
  })

  it('does not read Host state until the settings section is active', async () => {
    const { controller, remote } = bench({ active: false })
    expect(remote.pluginManager.listPlugins).not.toHaveBeenCalled()
    expect(remote.pluginManager.listBundles).not.toHaveBeenCalled()
    controller.reconnect()
    expect(remote.pluginManager.listPlugins).not.toHaveBeenCalled()
    controller.activate()
    await vi.waitFor(() => { expect(remote.pluginManager.listPlugins).toHaveBeenCalledOnce() })
    controller.activate()
    expect(remote.pluginManager.listBundles).toHaveBeenCalledOnce()
  })

  it('enables all four memory rows on one action', async () => {
    const { controller, remote } = bench()
    await vi.waitFor(() => { expect(controller.getSnapshot().loading).toBe(false) })
    controller.setMemoryEnabled(true)
    await vi.waitFor(() => {
      expect(remote.pluginManager.setPluginEnabled).toHaveBeenCalledTimes(MEMORY_PLUGIN_IDS.length)
    })
    expect(remote.pluginManager.setPluginEnabled.mock.calls.map(call => call[0]))
      .toEqual([...MEMORY_PLUGIN_IDS])
    expect(remote.pluginManager.setPluginEnabled.mock.calls.every(call => call[1])).toBe(true)
  })

  it('disables memory plugins in reverse dependency order', async () => {
    const { controller, remote } = bench({ memoryEnabled: true })
    await vi.waitFor(() => { expect(controller.getSnapshot().loading).toBe(false) })
    controller.setMemoryEnabled(false)
    await vi.waitFor(() => {
      expect(remote.pluginManager.setPluginEnabled).toHaveBeenCalledTimes(MEMORY_PLUGIN_IDS.length)
    })
    expect(remote.pluginManager.setPluginEnabled.mock.calls.map(call => call[0]))
      .toEqual([...MEMORY_PLUGIN_IDS].reverse())
    expect(remote.pluginManager.setPluginEnabled.mock.calls.every(call => call[1])).toBe(false)
  })

  it('toggles the workflow bundle', async () => {
    const { controller, remote } = bench()
    await vi.waitFor(() => { expect(controller.getSnapshot().loading).toBe(false) })
    controller.setWorkflowEnabled(true)
    await vi.waitFor(() => {
      expect(remote.pluginManager.setBundleEnabled).toHaveBeenCalledWith(WORKFLOW_BUNDLE, true)
    })
  })

  it('writes team default and named definitions through the settings form', async () => {
    const { controller, team } = bench()
    await vi.waitFor(() => { expect(controller.getSnapshot().loading).toBe(false) })
    controller.setTeamDefaultEnabled(true)
    await vi.waitFor(() => { expect(team.set).toHaveBeenCalledWith('defaultEnabled', true) })
    controller.saveTeamDefinitions([{ name: 'alpha', members: [], boundaries: {} }])
    await vi.waitFor(() => { expect(team.set).toHaveBeenCalledWith('definitions', expect.stringContaining('alpha')) })
  })

  it('reports unavailable memory rows without calling setPluginEnabled', async () => {
    const { controller, remote } = bench({ plugins: [{ patchId: 'memory', entryId: 'memory', readOnlyReason: 'management-required' }] })
    await vi.waitFor(() => { expect(controller.getSnapshot().loading).toBe(false) })
    expect(controller.getSnapshot().memoryAvailable).toBe(false)
    controller.setMemoryEnabled(true)
    await vi.waitFor(() => { expect(controller.getSnapshot().busy).toBe(false) })
    expect(remote.pluginManager.setPluginEnabled).not.toHaveBeenCalled()
    expect(controller.getSnapshot().errorKey).toBe('status.memoryUnavailable')
  })
})
