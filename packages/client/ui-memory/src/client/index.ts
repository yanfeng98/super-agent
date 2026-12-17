/**
 * Workspace Memory browser plugin: the root-scoped Memory sidebar panel and
 * management page plus dedicated memory context/update rendering in Chat.
 * @module @deepseek-ai/dsh-client-ui-memory/client
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-chat/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type {
  MemoryJobView, MemoryWorkspaceNote, MemoryWorkspaceNoteDeleteValue, MemoryWorkspaceNoteWriteValue,
  MemoryWorkspaceNoticeAcknowledgeValue, MemoryWorkspaceSnapshot,
} from '@deepseek-ai/dsh-memory/client'
import type { MemoryCallResult, MemoryPageInjected } from './api.ts'
import { MemoryContextBlock, memoryContextView } from './MemoryContextBlock.tsx'
import { MemoryIcon } from './MemoryIcon.tsx'
import { MemoryPage } from './MemoryPage.tsx'
import { en, ja, es, fr, de, ru, pt, zh, type MemoryKey } from './locales.ts'

export type { MemoryKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Workspace memory page and memory context block copy. */
    memory: MemoryKey
  }
}

const NS = 'memory'
const PANEL_ID = 'memory' as MainPanelId

/** Services for the memory panel, page, and context block renderer. */
export const inject = ['slots', 'locale', 'remote', 'remote.memory']

async function settle<T>(operation: () => Promise<RemoteResult<T>>): Promise<MemoryCallResult<T>> {
  try {
    const result = await operation()
    if (result.ok) return { ok: true, value: result.value }
    return {
      ok: false,
      failure: { code: result.error.code, message: result.error.message, details: result.error.details },
    }
  } catch (error) {
    return {
      ok: false,
      failure: {
        code: 'gateway/internal',
        message: error instanceof Error ? error.message : String(error),
      },
    }
  }
}

/**
 * Register the Workspace Memory main panel, sidebar entry, and Chat context
 * presentation, plus their localized dictionaries.
 * @param ctx - client root context carrying slots, locale, and the memory Remote namespace.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'ui-memory: dictionaries')
  const t = ctx.locale.bind(NS)
  const injected = (): MemoryPageInjected => ({
    readSnapshot: (workspacePath, sessionId, signal): Promise<MemoryCallResult<MemoryWorkspaceSnapshot>> =>
      settle(() => ctx.remote.memory.workspaceSnapshot({
        workspacePath,
        ...sessionId === undefined ? {} : { sessionId },
      }, signal)),
    readNote: (workspacePath, path, signal): Promise<MemoryCallResult<MemoryWorkspaceNote>> =>
      settle(() => ctx.remote.memory.workspaceRead({ workspacePath, path }, signal)),
    writeNote: (workspacePath, path, content, expectedRevision): Promise<MemoryCallResult<MemoryWorkspaceNoteWriteValue>> =>
      settle(() => ctx.remote.memory.workspaceWrite({ workspacePath, path, content, expectedRevision })),
    deleteNote: (workspacePath, path, expectedRevision): Promise<MemoryCallResult<MemoryWorkspaceNoteDeleteValue>> =>
      settle(() => ctx.remote.memory.workspaceDelete({ workspacePath, path, expectedRevision })),
    reflect: (workspacePath, sessionId): Promise<MemoryCallResult<MemoryJobView>> =>
      settle(() => ctx.remote.memory.workspaceReflect({ workspacePath, sessionId })),
    dream: (workspacePath, sessionId): Promise<MemoryCallResult<MemoryJobView>> =>
      settle(() => ctx.remote.memory.workspaceDream({
        workspacePath,
        ...sessionId === undefined ? {} : { sessionId },
      })),
    retryJob: (workspacePath, jobId): Promise<MemoryCallResult<MemoryJobView>> =>
      settle(() => ctx.remote.memory.workspaceRetry({
        workspacePath,
        ...jobId === undefined ? {} : { jobId },
      })),
    acknowledgeNotice: (
      workspacePath,
      sessionId,
      noticeId,
    ): Promise<MemoryCallResult<MemoryWorkspaceNoticeAcknowledgeValue>> =>
      settle(() => ctx.remote.memory.workspaceAcknowledgeNotice({ workspacePath, sessionId, noticeId })),
  })

  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: PANEL_ID,
    locale: NS,
    inject: injected,
  }, MemoryPage))
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: 15,
    locale: NS,
    label: () => t('panel'),
  }, MemoryIcon))
  ctx.slots.inject('conversation.chat.context', () => ctx.slots.register({
    name: 'conversation.chat.context',
    locale: NS,
    select: ({ source }) => memoryContextView(source),
  }, MemoryContextBlock))
}
