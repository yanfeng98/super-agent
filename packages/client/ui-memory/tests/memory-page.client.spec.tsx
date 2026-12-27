// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { WorkspaceSnapshot, WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type {
  MemoryJobView, MemoryWorkspaceNote, MemoryWorkspaceNoteDeleteValue, MemoryWorkspaceNoteWriteValue,
  MemoryWorkspaceNoticeAcknowledgeValue, MemoryWorkspaceSnapshot,
} from '@deepseek-ai/dsh-memory/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MemoryCallResult, MemoryPageInjected } from '../src/client/api.ts'
import { MemoryPage, type MemoryPageProps } from '../src/client/MemoryPage.tsx'
import { zh } from '../src/client/locales.ts'

afterEach(cleanup)

const revisionA = 'a'.repeat(40)
const revisionB = 'b'.repeat(40)

const currentWorkspace: WorkspaceView = {
  workspaceId: 'ws-current' as WorkspaceView['workspaceId'],
  defaultEnvironmentId: 'env-current' as WorkspaceView['defaultEnvironmentId'],
  path: '/repo/current',
  title: 'Current Repo',
  sessionIds: ['session-main' as WorkspaceView['sessionIds'][number]],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}
const otherWorkspace: WorkspaceView = {
  workspaceId: 'ws-other' as WorkspaceView['workspaceId'],
  defaultEnvironmentId: 'env-other' as WorkspaceView['defaultEnvironmentId'],
  path: '/repo/other',
  title: 'Other Repo',
  sessionIds: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

function sessions(mainView = true, id = 'session-main' as SessionId): SessionListState {
  return {
    ids: [id],
    byId: {
      [id]: {
        id,
        displayTitle: 'Session',
        running: false,
        blank: false,
        updatedAt: 0,
        retainedBy: mainView ? { mainView: 1 } : {},
      },
    },
    phase: 'ready',
    projectionsBySession: {},
  }
}

function workspaceSnapshot(options: {
  workspaces?: readonly WorkspaceView[]
  phase?: WorkspaceSnapshot['phase']
} = {}): WorkspaceSnapshot {
  return {
    items: options.workspaces ?? [currentWorkspace],
    archivedSessionIds: [],
    pinnedSessionIds: [],
    state: 'idle',
    phase: options.phase ?? 'ready',
    error: null,
  }
}

const snapshot: MemoryWorkspaceSnapshot = {
  identity: '/repo/current',
  repositoryPath: '/memory/repo',
  runtimePath: '/runtime/repo',
  revision: revisionA,
  notes: [
    { path: 'notes/deploy.md', description: 'Deploy steps', system: false },
    { path: 'system/style.md', description: 'Style rules', system: true },
  ],
  model: { source: 'inherited', provider: 'mock', model: 'mock', available: true },
  jobs: [],
}

const note: MemoryWorkspaceNote = {
  revision: revisionA,
  path: 'system/style.md',
  description: 'Style rules',
  content: '---\ndescription: Style rules\n---\nUse tabs.',
}

function okay<T>(value: T): MemoryCallResult<T> {
  return { ok: true, value }
}

function makeProps(overrides: Partial<MemoryPageInjected> = {}, options: {
  workspaces?: WorkspaceSnapshot
  sessions?: SessionListState
  dictionary?: typeof zh
} = {}) {
  const injected: MemoryPageInjected = {
    readSnapshot: vi.fn(async () => okay(snapshot)),
    readNote: vi.fn(async () => okay(note)),
    writeNote: vi.fn(async () => okay<MemoryWorkspaceNoteWriteValue>({
      revision: revisionB, path: 'system/style.md', action: 'updated',
    })),
    deleteNote: vi.fn(async () => okay<MemoryWorkspaceNoteDeleteValue>({
      revision: revisionB, path: 'system/style.md', action: 'deleted',
    })),
    reflect: vi.fn(async () => okay<MemoryJobView>({
      id: 'job-12345678', kind: 'reflection', state: 'queued', trigger: 'manual', createdAt: 1, updatedAt: 1,
      attempts: 0, maxAttempts: 5, modelSource: 'inherited', provider: 'mock', model: 'mock',
    })),
    dream: vi.fn(async () => okay<MemoryJobView>({
      id: 'job-dream-1234', kind: 'dream', state: 'queued', trigger: 'manual', createdAt: 1, updatedAt: 1,
      attempts: 0, maxAttempts: 5, modelSource: 'inherited', provider: 'mock', model: 'mock',
    })),
    retryJob: vi.fn(async () => okay<MemoryJobView>({
      id: 'job-12345678', kind: 'reflection', state: 'queued', trigger: 'manual', createdAt: 1, updatedAt: 1,
      attempts: 0, maxAttempts: 5, modelSource: 'inherited', provider: 'mock', model: 'mock',
    })),
    acknowledgeNotice: vi.fn(async () => okay<MemoryWorkspaceNoticeAcknowledgeValue>({ acknowledged: true })),
    ...overrides,
  }
  const workspaces = options.workspaces ?? workspaceSnapshot()
  const sessionList = options.sessions ?? sessions()
  const t = makeTranslate(options.dictionary ?? zh)
  const props = {
    t,
    ...injected,
    useSessions: <S,>(selector: (value: SessionListState) => S): S => selector(sessionList),
    useWorkspaces: <S,>(selector: (value: WorkspaceSnapshot) => S): S => selector(workspaces),
  } as MemoryPageProps
  return { props, injected }
}

describe('MemoryPage empty and workspace states', () => {
  it('shows the explicit no-workspace state', () => {
    const { props } = makeProps({}, { workspaces: workspaceSnapshot({ workspaces: [] }), sessions: sessions(false) })
    render(<MemoryPage {...props} />)
    expect(screen.getByTestId('memory-page').textContent).toContain('暂无可用工作区')
  })

  it('shows the workspace loading state while the Workspace list is pending', () => {
    const { props } = makeProps({}, {
      workspaces: workspaceSnapshot({ workspaces: [], phase: 'pending' }),
      sessions: sessions(false),
    })
    render(<MemoryPage {...props} />)
    expect(screen.getByTestId('memory-page').textContent).toContain('正在加载工作区…')
  })

  it('scopes to the workspace of the current main Session, not the first registered workspace', async () => {
    const { props, injected } = makeProps({}, {
      workspaces: workspaceSnapshot({ workspaces: [otherWorkspace, currentWorkspace] }),
    })
    render(<MemoryPage {...props} />)
    expect(await screen.findByText('当前工作区：Current Repo')).toBeTruthy()
    await waitFor(() => {
      expect(injected.readSnapshot).toHaveBeenCalledWith('/repo/current', 'session-main', expect.any(AbortSignal))
    })
    expect(await screen.findByText('system/style.md')).toBeTruthy()
  })
})

describe('MemoryPage list, search, editor, and commits', () => {
  it('lists system and other notes, filters by search, and opens a note for editing', async () => {
    const { props, injected } = makeProps()
    render(<MemoryPage {...props} />)
    expect(await screen.findByText('系统笔记')).toBeTruthy()
    expect(screen.getByText('其他笔记')).toBeTruthy()
    expect(screen.getByText('notes/deploy.md')).toBeTruthy()
    expect(screen.getByText('system/style.md')).toBeTruthy()
    expect(screen.getByText('修订 aaaaaaaaaaaa…')).toBeTruthy()
    expect(screen.getByText('2 条笔记')).toBeTruthy()

    const search = screen.getByLabelText('搜索记忆笔记')
    fireEvent.change(search, { target: { value: 'deploy' } })
    expect(screen.queryByText('system/style.md')).toBeNull()
    expect(screen.getByText('notes/deploy.md')).toBeTruthy()
    fireEvent.change(search, { target: { value: 'nothing-here' } })
    expect(screen.getByText('没有匹配“nothing-here”的笔记。')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '清除搜索' }))
    expect(screen.getByText('system/style.md')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /system\/style\.md/ }))
    await waitFor(() => {
      expect(injected.readNote).toHaveBeenCalledWith('/repo/current', 'system/style.md', expect.any(AbortSignal))
    })
    const editor = await screen.findByLabelText('笔记内容（含 frontmatter 的 Markdown）') as HTMLTextAreaElement
    expect(editor.value).toBe(note.content)
    expect(screen.getAllByText('自动投影')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: '保存' })).not.toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '保存' }).disabled).toBe(true)
  })

  it('saves an edited note with its loaded revision and updates meta', async () => {
    const { props, injected } = makeProps()
    render(<MemoryPage {...props} />)
    fireEvent.click(await screen.findByRole('button', { name: /system\/style\.md/ }))
    const editor = await screen.findByLabelText('笔记内容（含 frontmatter 的 Markdown）') as HTMLTextAreaElement
    const next = `${note.content}\nTabs only.`
    fireEvent.change(editor, { target: { value: next } })
    expect(screen.getByText('有未保存的修改')).toBeTruthy()
    const save = screen.getByRole('button', { name: '保存' }) as HTMLButtonElement
    expect(save.disabled).toBe(false)
    fireEvent.click(save)
    await waitFor(() => {
      expect(injected.writeNote).toHaveBeenCalledWith('/repo/current', 'system/style.md', next, revisionA)
    })
    expect(await screen.findByText('已保存，修订为 bbbbbbbbbbbb…。')).toBeTruthy()
    expect(editor.value).toBe(next)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '保存' }).disabled).toBe(true)
    await waitFor(() => {
      expect(injected.readSnapshot).toHaveBeenCalledTimes(2)
    })
  })

  it('localizes frontmatter and credential validation failures and keeps the draft', async () => {
    const writeNote = vi.fn<MemoryPageInjected['writeNote']>()
      .mockResolvedValueOnce({
        ok: false,
        failure: { code: 'memory/invalid-note', message: 'invalid note', details: { path: 'system/style.md' } },
      })
      .mockResolvedValueOnce({
        ok: false,
        failure: { code: 'memory/credential-rejected', message: 'credential', details: { categories: ['assignment'] } },
      })
    const { props } = makeProps({ writeNote })
    render(<MemoryPage {...props} />)
    fireEvent.click(await screen.findByRole('button', { name: /system\/style\.md/ }))
    const editor = await screen.findByLabelText('笔记内容（含 frontmatter 的 Markdown）') as HTMLTextAreaElement
    fireEvent.change(editor, { target: { value: 'bad' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(await screen.findByText('笔记格式无效。请包含带非空 description 的 YAML frontmatter 和有效的 Markdown。')).toBeTruthy()
    expect(editor.value).toBe('bad')
    expect(editor.getAttribute('aria-invalid')).toBe('true')

    fireEvent.change(editor, { target: { value: 'bad password = hunter22' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(await screen.findByText('笔记包含被识别的凭据模式（assignment），未保存。')).toBeTruthy()
    expect(editor.value).toBe('bad password = hunter22')
  })

  it('reports save conflicts, keeps the draft, and reloads the latest note and snapshot', async () => {
    const latest: MemoryWorkspaceNote = {
      ...note,
      revision: revisionB,
      content: '---\ndescription: Style rules\n---\nLatest committed content.',
    }
    const readNote = vi.fn<MemoryPageInjected['readNote']>()
      .mockResolvedValueOnce(okay(note))
      .mockResolvedValueOnce(okay(latest))
    const writeNote = vi.fn<MemoryPageInjected['writeNote']>().mockResolvedValue({
      ok: false,
      failure: {
        code: 'memory/conflict',
        message: 'memory commit conflict',
        details: { currentRevision: revisionB, expectedRevision: revisionA },
      },
    })
    const { props, injected } = makeProps({ readNote, writeNote })
    render(<MemoryPage {...props} />)
    fireEvent.click(await screen.findByRole('button', { name: /system\/style\.md/ }))
    const editor = await screen.findByLabelText('笔记内容（含 frontmatter 的 Markdown）') as HTMLTextAreaElement
    fireEvent.change(editor, { target: { value: 'my unsaved draft' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(await screen.findByText('冲突：记忆已更新到修订 bbbbbbbbbbbb…。你的草稿尚未保存。')).toBeTruthy()
    expect(editor.value).toBe('my unsaved draft')

    fireEvent.click(screen.getByRole('button', { name: '加载最新版本' }))
    await waitFor(() => {
      expect(readNote).toHaveBeenCalledTimes(2)
    })
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLTextAreaElement>('笔记内容（含 frontmatter 的 Markdown）').value).toBe(latest.content)
    })
    expect(injected.readSnapshot).toHaveBeenCalledTimes(2)
    expect(screen.queryByText(/冲突：/)).toBeNull()
  })

  it('confirms deletion, deletes with the loaded revision, and clears the selection', async () => {
    const { props, injected } = makeProps()
    render(<MemoryPage {...props} />)
    fireEvent.click(await screen.findByRole('button', { name: /system\/style\.md/ }))
    await screen.findByLabelText('笔记内容（含 frontmatter 的 Markdown）')
    fireEvent.click(screen.getByRole('button', { name: '删除' }))
    expect(await screen.findByText('删除记忆笔记？')).toBeTruthy()
    expect(screen.getByText('从已提交的工作区记忆中删除 system/style.md？删除会立即提交；更早的修订仍保留在记忆历史中。')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '删除笔记' }))
    await waitFor(() => {
      expect(injected.deleteNote).toHaveBeenCalledWith('/repo/current', 'system/style.md', revisionA)
    })
    expect(await screen.findByText('已删除笔记，修订为 bbbbbbbbbbbb…。')).toBeTruthy()
    expect(screen.queryByText('删除记忆笔记？')).toBeNull()
    expect(screen.queryByLabelText('笔记内容（含 frontmatter 的 Markdown）')).toBeNull()
    await waitFor(() => {
      expect(injected.readSnapshot).toHaveBeenCalledTimes(2)
    })
  })

  it('reports delete conflicts without removing the note', async () => {
    const deleteNote = vi.fn<MemoryPageInjected['deleteNote']>().mockResolvedValue({
      ok: false,
      failure: {
        code: 'memory/conflict',
        message: 'memory commit conflict',
        details: { currentRevision: revisionB, expectedRevision: revisionA },
      },
    })
    const { props } = makeProps({ deleteNote })
    render(<MemoryPage {...props} />)
    fireEvent.click(await screen.findByRole('button', { name: /system\/style\.md/ }))
    await screen.findByLabelText('笔记内容（含 frontmatter 的 Markdown）')
    fireEvent.click(screen.getByRole('button', { name: '删除' }))
    fireEvent.click(await screen.findByRole('button', { name: '删除笔记' }))
    expect(await screen.findByText('冲突：记忆已更新到修订 bbbbbbbbbbbb…。笔记未删除。')).toBeTruthy()
    expect(screen.getByLabelText('笔记内容（含 frontmatter 的 Markdown）')).toBeTruthy()
  })

  it('shows a load failure with retry when the snapshot query fails', async () => {
    const readSnapshot = vi.fn<MemoryPageInjected['readSnapshot']>()
      .mockResolvedValueOnce({
        ok: false,
        failure: { code: 'memory/workspace-unavailable', message: 'workspace unavailable' },
      })
      .mockResolvedValueOnce(okay(snapshot))
    const { props } = makeProps({ readSnapshot })
    render(<MemoryPage {...props} />)
    expect(await screen.findByText('无法加载记忆。')).toBeTruthy()
    expect(screen.getByText('此工作区目录不可用，无法打开它的记忆仓库。')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(await screen.findByText('system/style.md')).toBeTruthy()
  })
})

describe('MemoryPage model status, notices, and automation controls', () => {
  it('shows dedicated and inherited model status with inherited cost copy and degradation', async () => {
    const dedicated: MemoryWorkspaceSnapshot = {
      ...snapshot,
      model: { source: 'dedicated', provider: 'deepseek', model: 'deepseek-chat', available: true },
    }
    const first = makeProps({ readSnapshot: vi.fn(async () => okay(dedicated)) })
    const { unmount } = render(<MemoryPage {...first.props} />)
    expect(await screen.findByText('专用')).toBeTruthy()
    expect(screen.getByText('deepseek/deepseek-chat')).toBeTruthy()
    expect(screen.queryByText(/继承自当前会话/)).toBeNull()
    unmount()

    const inherited: MemoryWorkspaceSnapshot = {
      ...snapshot,
      model: { source: 'inherited', provider: 'mock', model: 'mock', available: true },
    }
    const second = makeProps({ readSnapshot: vi.fn(async () => okay(inherited)) })
    render(<MemoryPage {...second.props} />)
    expect(await screen.findByText('继承')).toBeTruthy()
    expect(screen.getByText('mock/mock')).toBeTruthy()
    expect(screen.getByText('继承自当前会话，后台记忆调用可能增加模型用量。')).toBeTruthy()

    const degraded: MemoryWorkspaceSnapshot = {
      ...snapshot,
      model: { source: 'dedicated', provider: 'missing', model: 'ghost', available: false, degradation: 'provider missing' },
    }
    const third = makeProps({ readSnapshot: vi.fn(async () => okay(degraded)) })
    render(<MemoryPage {...third.props} />)
    expect(await screen.findByText('模型不可用：provider missing')).toBeTruthy()
  })

  it('shows a pending inherited-cost notice and acknowledges it', async () => {
    const withNotice: MemoryWorkspaceSnapshot = {
      ...snapshot,
      notice: {
        id: 'notice-1', sessionId: 'session-main', kind: 'inherited-cost',
        text: 'runtime notice', createdAt: 1,
      },
    }
    const readSnapshot = vi.fn<MemoryPageInjected['readSnapshot']>()
      .mockResolvedValueOnce(okay(withNotice))
      .mockResolvedValueOnce(okay(snapshot))
    const acknowledgeNotice = vi.fn<MemoryPageInjected['acknowledgeNotice']>()
      .mockResolvedValue(okay({ acknowledged: true }))
    const { props } = makeProps({ readSnapshot, acknowledgeNotice })
    render(<MemoryPage {...props} />)
    expect(await screen.findByText('后台记忆任务正在使用继承的会话模型 mock/mock，可能增加模型用量。')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '忽略' }))
    await waitFor(() => {
      expect(acknowledgeNotice).toHaveBeenCalledWith('/repo/current', 'session-main', 'notice-1')
    })
    await waitFor(() => {
      expect(screen.queryByText('后台记忆任务正在使用继承的会话模型 mock/mock，可能增加模型用量。')).toBeNull()
    })
  })

  it('renders facts extraction jobs with the settled-turn trigger label', async () => {
    const factsJob: MemoryJobView = {
      id: 'job-facts-1234', kind: 'facts', state: 'running', trigger: 'turns',
      createdAt: 1, updatedAt: 1, attempts: 1, maxAttempts: 5, modelSource: 'inherited',
      provider: 'mock', model: 'mock',
    }
    const readSnapshot = vi.fn<MemoryPageInjected['readSnapshot']>()
      .mockResolvedValue(okay({ ...snapshot, jobs: [factsJob] }))
    const { props } = makeProps({ readSnapshot })
    render(<MemoryPage {...props} />)
    expect(await screen.findByText('运行中')).toBeTruthy()
    expect(screen.getByText('事实抽取')).toBeTruthy()
    expect(screen.getByText('已结束回合')).toBeTruthy()
  })

  it('shows recall configuration and gate notice text instead of inherited-cost copy', async () => {
    const withNotice: MemoryWorkspaceSnapshot = {
      ...snapshot,
      notice: {
        id: 'notice-recall', sessionId: 'session-main', kind: 'recall-config',
        text: 'Memory recall is unavailable: configure a working provider.', createdAt: 1,
      },
    }
    const readSnapshot = vi.fn<MemoryPageInjected['readSnapshot']>().mockResolvedValue(okay(withNotice))
    const { props } = makeProps({ readSnapshot })
    render(<MemoryPage {...props} />)
    expect(await screen.findByText('Memory recall is unavailable: configure a working provider.')).toBeTruthy()
    expect(screen.queryByText(/后台记忆任务正在使用继承的会话模型/u)).toBeNull()
    expect(screen.getByText('忽略')).toBeTruthy()
  })

  it('lists older parked jobs beyond ten rows so they stay retryable', async () => {
    const jobs: MemoryJobView[] = Array.from({ length: 11 }, (_, index) => ({
      id: `job-${index}`, kind: 'reflection', state: index === 10 ? 'parked' : 'completed', trigger: 'manual',
      createdAt: index, updatedAt: index, attempts: 1, maxAttempts: 5, modelSource: 'inherited',
      ...index === 10 ? { error: { code: 'MEMORY_CONFLICT', message: 'old parked job' } } : {},
    }))
    const readSnapshot = vi.fn<MemoryPageInjected['readSnapshot']>()
      .mockResolvedValue(okay({ ...snapshot, jobs }))
    const { props } = makeProps({ readSnapshot })
    render(<MemoryPage {...props} />)
    expect(await screen.findByText('失败：old parked job')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: '重试' })).toHaveLength(1)
  })

  it('triggers reflection, renders job states, retries parked jobs, and maps failures', async () => {
    const states: NonNullable<MemoryWorkspaceSnapshot['jobs']> = [
      {
        id: 'job-parked-1234', kind: 'reflection', state: 'parked', trigger: 'compaction',
        createdAt: 2, updatedAt: 2, attempts: 5, maxAttempts: 5, modelSource: 'inherited',
        error: { code: 'MEMORY_CONFLICT', message: 'memory commit conflict' },
      },
      {
        id: 'job-done-5678', kind: 'reflection', state: 'completed', trigger: 'manual',
        createdAt: 1, updatedAt: 3, attempts: 1, maxAttempts: 5, modelSource: 'dedicated',
        resultRevision: revisionB, changedNotes: 1,
      },
    ]
    const readSnapshot = vi.fn<MemoryPageInjected['readSnapshot']>()
      .mockResolvedValueOnce(okay({ ...snapshot, jobs: states }))
      .mockResolvedValue(okay({ ...snapshot, jobs: states }))
    const reflect = vi.fn<MemoryPageInjected['reflect']>()
      .mockResolvedValue(okay({
        id: 'job-new-9999', kind: 'reflection', state: 'queued', trigger: 'manual', createdAt: 4, updatedAt: 4,
        attempts: 0, maxAttempts: 5, modelSource: 'inherited',
      }))
    const retryJob = vi.fn<MemoryPageInjected['retryJob']>()
      .mockResolvedValue(okay({
        id: 'job-parked-1234', kind: 'reflection', state: 'queued', trigger: 'compaction', createdAt: 2, updatedAt: 5,
        attempts: 0, maxAttempts: 5, modelSource: 'inherited',
      }))
    const { props } = makeProps({ readSnapshot, reflect, retryJob })
    render(<MemoryPage {...props} />)
    expect(await screen.findByText('已停泊')).toBeTruthy()
    expect(screen.getByText('已完成')).toBeTruthy()
    expect(screen.getByText('失败：memory commit conflict')).toBeTruthy()
    expect(screen.getByText('已提交 1 条笔记，修订 bbbbbbbbbbbb…')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await waitFor(() => {
      expect(retryJob).toHaveBeenCalledWith('/repo/current', 'job-parked-1234')
    })
    expect(await screen.findByText('任务 job-park 已重新排队。')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '立即反思' }))
    await waitFor(() => {
      expect(reflect).toHaveBeenCalledWith('/repo/current', 'session-main')
    })
    expect(await screen.findByText('反思已排队，任务 job-new-。')).toBeTruthy()
  })
})


describe('MemoryPage dream and older-session reflection controls', () => {
  it('selects an older same-workspace session for reflection and triggers dream consolidation', async () => {
    const mainId = 'session-main' as SessionId
    const olderId = 'session-older' as SessionId
    const list: SessionListState = {
      ids: [mainId, olderId],
      byId: {
        [mainId]: {
          id: mainId, displayTitle: 'Current session', running: false, blank: false, updatedAt: 20,
          retainedBy: { mainView: 1 },
        },
        [olderId]: {
          id: olderId, displayTitle: 'Earlier investigation', running: false, blank: false, updatedAt: 10,
          retainedBy: {},
        },
      },
      phase: 'ready',
      projectionsBySession: {},
    }
    const workspaceWithOlder: WorkspaceView = {
      ...currentWorkspace,
      sessionIds: [mainId, olderId],
    }
    const reflect = vi.fn<MemoryPageInjected['reflect']>().mockResolvedValue(okay({
      id: 'job-older-1234', kind: 'reflection', state: 'queued', trigger: 'manual', createdAt: 2, updatedAt: 2,
      attempts: 0, maxAttempts: 5, modelSource: 'inherited', provider: 'mock', model: 'mock',
    }))
    const dream = vi.fn<MemoryPageInjected['dream']>().mockResolvedValue(okay({
      id: 'job-dream-5678', kind: 'dream', state: 'queued', trigger: 'manual', createdAt: 3, updatedAt: 3,
      attempts: 0, maxAttempts: 5, modelSource: 'inherited', provider: 'mock', model: 'mock',
    }))
    const { props } = makeProps({ reflect, dream }, {
      workspaces: workspaceSnapshot({ workspaces: [workspaceWithOlder] }),
      sessions: list,
    })
    render(<MemoryPage {...props} />)
    const selector = await screen.findByLabelText('反思会话') as HTMLSelectElement
    expect(selector.value).toBe(String(mainId))
    expect(screen.getByText('较旧会话：Earlier investigation')).toBeTruthy()
    fireEvent.change(selector, { target: { value: String(olderId) } })
    fireEvent.click(screen.getByRole('button', { name: '立即反思' }))
    await waitFor(() => {
      expect(reflect).toHaveBeenCalledWith('/repo/current', String(olderId))
    })
    expect(await screen.findByText('反思已排队，任务 job-olde。')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '立即整理' }))
    await waitFor(() => {
      expect(dream).toHaveBeenCalledWith('/repo/current', String(mainId))
    })
    expect(await screen.findByText('记忆整理已排队，任务 job-drea。')).toBeTruthy()
  })

  it('renders dream jobs with their kind and idle/close triggers and reports unavailable sessions', async () => {
    const jobs: NonNullable<MemoryWorkspaceSnapshot['jobs']> = [
      {
        id: 'dream-idle-1234', kind: 'dream', state: 'parked', trigger: 'idle', createdAt: 2, updatedAt: 2,
        attempts: 5, maxAttempts: 5, modelSource: 'inherited',
        error: { code: 'MEMORY_WORKER_FAILED', message: 'dream worker failed' },
      },
      {
        id: 'dream-close-5678', kind: 'dream', state: 'completed', trigger: 'close', createdAt: 1, updatedAt: 3,
        attempts: 1, maxAttempts: 5, modelSource: 'dedicated', changedNotes: 2, resultRevision: revisionB,
      },
    ]
    const reflect = vi.fn<MemoryPageInjected['reflect']>().mockResolvedValue({
      ok: false,
      failure: { code: 'memory/session-unavailable', message: 'session unavailable', details: { sessionId: 'older' } },
    })
    const readSnapshot = vi.fn<MemoryPageInjected['readSnapshot']>().mockResolvedValue(
      okay({ ...snapshot, jobs }),
    )
    const { props } = makeProps({ readSnapshot, reflect })
    render(<MemoryPage {...props} />)
    expect(await screen.findByText('空闲')).toBeTruthy()
    expect(screen.getByText('会话关闭')).toBeTruthy()
    expect(screen.getAllByText('整理').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('失败：dream worker failed')).toBeTruthy()
    expect(screen.getByText('已提交 2 条笔记，修订 bbbbbbbbbbbb…')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '立即反思' }))
    expect(await screen.findByText('所选会话不可用、不是顶层工作区会话，或不属于当前工作区。')).toBeTruthy()
  })
})
