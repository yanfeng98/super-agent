/**
 * Typed fake management API server for panel tests. Implements every route in `src/app/api.ts` and records any
 * undeclared query parameter or body mismatch in `server.misuse`, which `usePanelServer` asserts is empty after each test.
 */
import { afterEach, beforeEach, expect, vi } from 'vitest'
import { z } from 'zod'
import type { ConfigForm, ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { Api, ApiResponse, RouteParams } from '../../src/app/api.ts'
import { SKILL_NAME, SKILL_PREFIX, TEAM_SECTIONS, builtInBase, builtInPart, builtInParts, composePrompt, composeSkill, defaultPrompts,
  environmentSection, policySection, promptParts } from '../../src/app/prompts.ts'
import type { DecisionRow, DroppedReply, HistoryView, Problem, PromptsView, SetupView, SourceStatusRow, SourceView, StateView,
  ThreadPageView, ThreadRow, TicketPageView,
  TicketRow, TicketStage,
  TriggerRow } from '../../src/client/api.ts'
import { EvalConfigSchema, ExecutorConfigSchema, PolicyConfigSchema, SettingsSchema } from '../../src/policy.ts'
import { SetupError, type SetupCode } from '../../src/setup.ts'
import { feishuImKind } from '../../src/sources/feishu-im.ts'
import { localKind, OPERATOR } from '../../src/sources/local.ts'
import type { Health } from '../../src/sources/host.ts'
import type { SourceKind } from '../../src/sources/kind.ts'
import { testDeployment } from './deployment.ts'

export const MEMBER = 'ou_alice'
const ALLOWED: Record<string, { id: string; name?: string }[]> = { feishu: [{ id: MEMBER, name: 'Alice' }], local: [{ id: OPERATOR, name: 'Operator' }] }
type Actor = TriggerRow['actor']
/** Resolve an actor display label using the fixture policy's allowed list or the source kind's unnamed fallback. */
export function actor(source: string, id: string, human = true): Actor {
  if (!id) return { source, id }
  const entry = ALLOWED[source]?.find(item => item.id.toLowerCase() === id.toLowerCase())
  const unnamed = source === 'feishu' ? feishuImKind.policy?.unnamed : undefined
  const name = entry ? entry.name || entry.id : unnamed ? undefined : id
  return { source, id, name: name ? { zh: name, en: name } : human ? unnamed!.person : unnamed!.bot }
}
type TicketFields = Omit<TicketRow, 'stage' | 'action'>
const TICKET = {
  id: 't1', title: '修复回归', tags: [] as string[], state: 'open', actions: { retry: false, stop: true }, strength: 'explicit', ended: undefined,
  mergeRequested: false, settlement: 'unfinished',
  attention: undefined, assignments: 1, inputs: 2, undelivered: 0, deliveryError: undefined, sessionId: 'worker-t1', directory: '/w/t1',
  summary: 'working on it', createdAt: '2026-09-22T00:00:00Z', updatedAt: '2026-09-23T00:00:00Z',
  threads: [{ key: 'feishu:oc_1:om_root', source: 'feishu', title: '这个文案好奇怪',
    url: 'https://applink.feishu.cn/client/chat/open?openChatId=oc_1', facts: { chat: { value: '团队群' } } }],
} satisfies TicketFields
export const ticketSummary = (fields: Partial<TicketFields> = {}, stage: TicketStage = { stage: 'working' }): TicketRow =>
  ({ ...TICKET, ...fields, ...stage })
export const threadSummary = (fields: Partial<ThreadRow> = {}): ThreadRow => ({
  key: 'feishu:oc_1:om_root', source: 'feishu', title: '这个文案好奇怪', stage: 'subscribed', latest: undefined, lastAt: '2026-09-23T00:00:00Z',
  createdAt: '2026-09-22T00:00:00Z', subscriptions: 1,
  tickets: [{ id: 't1', number: 1, title: '修复回归', state: 'open', stage: 'working', ended: undefined,
    mergeRequested: false, settlement: 'unfinished' }], evaluating: undefined,
  pending: 0, pollError: undefined, url: undefined, facts: { chat: { value: '团队群' } }, settlement: 'settled', unfinished: false, ...fields,
})
type TriggerFields = Partial<Omit<TriggerRow, 'disposition' | 'actions'>> & { disposition?: Partial<TriggerRow['disposition']> }
/** Build a trigger row on the default thread and compute `actions.requeue` using the host's eligibility rules. */
export function trigger(id: string, at: string, { disposition, ...fields }: TriggerFields = {}): TriggerRow {
  const row = { id, source: 'feishu', actor: actor('feishu', MEMBER), human: true, at, text: `message ${id}`, preview: `message ${id}`,
    url: undefined, threads: ['feishu:oc_1:om_root'], ...fields,
    disposition: { queued: false, evaluating: false, delivered: false, filtered: undefined, fanout: [], handbacks: [], decision: undefined,
      ...disposition } }
  return { ...row, actions: { requeue: requeueable(row) } }
}
const requeueable = ({ human, disposition: d }: Pick<TriggerRow, 'human' | 'disposition'>) => human && !d.queued && !d.evaluating
  && (!!d.filtered || d.decision?.outcome === 'unavailable' || d.delivered || (d.fanout.length > 0 && !d.decision))
type SearchItem = ApiResponse<'GET search'>['items'][number]
export function found(id: string, at: string, { threadTitle, filtered,
  ...fields }: TriggerFields & { threadTitle?: string; filtered?: string } = {}): SearchItem {
  const { text: _text, ...result } = trigger(id, at, fields)
  return filtered === undefined ? { ...result, threadTitle } : { ...result, threadTitle: undefined, filtered }
}
export const promptVersion = (revision: number, config: PromptsView['current']['config']): PromptsView['current'] =>
  ({ revision, previousRevision: revision ? revision - 1 : null, savedAt: '', source: 'panel', config })
/** Build a dropped outbound reply fixture (`feishu` replies to `oc_1`/`om_root`). */
export const droppedReply = (id: string, hoursAgo: number, reason: DroppedReply['dropped']['reason'],
  { ticket, thread }: { ticket?: DroppedReply['ticket']; thread?: false } = {}): DroppedReply => ({
  id, preview: `Reply ${id}`, kind: 'reply', channel: { source: 'feishu', thread: 'feishu:oc_1',
    address: { chatId: 'oc_1', messageId: 'om_root', actorId: MEMBER, botId: 'bot_1' } },
  dropped: { at: new Date(Date.now() - hoursAgo * 3_600_000).toISOString(), reason }, ...ticket ? { ticket } : {},
  ...thread === false ? {} : { thread: 'feishu:oc_1:om_root' },
})
const dayAgo = () => new Date(Date.now() - 86_400_000).toISOString()
export const problemOf = (code: SetupCode, values: Record<string, string> = {}) => new SetupError(code, values).problem
// The kinds' configurations differ, and the fake reads them only as the records the views carry.
const KINDS = [feishuImKind, localKind] as unknown as SourceKind[]
export const MACHINE = { stateDir: '/srv/dsh-superagent', promptMaxChars: 100000, admissionContextMaxPages: 10,
  admissionContextTimeoutMs: 15000 }

type Settings = ReturnType<typeof SettingsSchema.parse>
export interface PanelServer {
  joined?: Record<string, string>; joining?: Record<string, string>
  joinError?: string
  settings: Settings; revisions: Record<string, number>
  prompts: PromptsView
  tickets: { open: TicketRow[]; ended: TicketRow[]; settled: TicketRow[] }; ticketDetails: Record<string, TicketPageView>
  threads: ThreadRow[]
  threadPages: (key: string, query: { before?: string; around?: string }) => ThreadPageView | undefined
  decisions: DecisionRow[]
  person: TicketRow[]; search: Pick<ApiResponse<'GET search'>, 'items' | 'threads'>; history: HistoryView
  notifications: ApiResponse<'GET notifications'>
  mergeQueue: ApiResponse<'GET merge-queue'>
  requests: { path: string; method: string; body?: unknown }[]
  /** Requests with undeclared query params or invalid body presence; asserted empty after each test. */
  misuse: string[]
  queued: Set<string>
  searching?: (query: string) => Promise<void>
  setup: SetupView
  health: Record<string, Health>
  /** The main Session directory the host could not use, when a test simulates a vanished choice. */
  orchestratorFallback?: string
  /** When true, all API requests return an empty 404 to simulate the host plugin being stopped. */
  down: boolean
  /** Count of responses not yet consumed by the client. */
  pending: number
  form?: ConfigForm<Record<string, unknown>> | undefined
  opened: string[]
  dropped: DroppedReply[]
  failing: Extract<Problem, { kind: 'outgoing' }>['outgoing'][]
}
export let server: PanelServer

function resolved() {
  // The deployment is the machine alone: the Feishu bot lives in dsh-im, and only the Source configuration names it.
  return server.setup.accounts ? testDeployment() : undefined
}
/** Default source health: paused during setup; Feishu defaults to `socket closed` unless overridden or paused by setup. */
function healthOf(name: string): Health {
  if (server.setup.problem) return { state: 'paused', detail: 'Waiting for setup', code: 'setupPending' }
  if (server.health[name]) return server.health[name]
  if (name !== 'feishu') return { state: 'ready', detail: '' }
  return { state: 'error', detail: 'socket closed' }
}
function sourceSettings(): SourceView[] {
  return KINDS.map(kind => {
    const config = kind.schema.parse(server.settings.sources[kind.kind]?.config ?? {})
    const { admission: _admission, ...part } = server.settings.policy.sources[kind.kind] ?? { allowed: [], admission: {} }
    const sync = kind.policy?.sync && { label: kind.policy.sync.label, ready: kind.policy.sync.ready(kind.policy.schema.parse(part), config),
      health: server.health[`sync:${kind.kind}`] }
    const policy = kind.policy && { fields: kind.policy.fields, explicit: kind.policy.explicit, ...kind.policy.rows
      ? { rows: kind.policy.rows(config) } : {}, ...sync ? { sync } : {} }
    const labels = kind.kind === 'feishu' ? { oc_team: '团队群', oc_other: '另一个群', ...server.joined } : {}
    return { id: kind.kind, kind: kind.kind, title: kind.title, description: kind.description, installed: true,
      value: { enabled: server.settings.sources[kind.kind]?.enabled ?? true, config },
        revision: server.revisions[`source:${kind.kind}`] ?? 0,
      restarts: [], fields: kind.fields,
      facts: kind.facts?.({ deployment: resolved(), config, labels }) ?? {},
      labels, ...policy ? { policy } : {} }
  })
}
function sourceStatuses(): SourceStatusRow[] {
  return KINDS.map(kind => {
    const enabled = server.settings.sources[kind.kind]?.enabled ?? true
    const health = kind.health.map(name => ({ name, ...healthOf(name) }))
    const state = !enabled ? 'off' : health.some(item => item.state === 'error') ? 'error' : server.setup.problem ? 'setup'
      : health.some(item => item.state === 'starting') ? 'starting' : health.some(item => item.state === 'paused') ? 'paused' : 'ready'
    const feishu = kind.kind === 'feishu'
    return { id: kind.kind, title: kind.title, installed: true, enabled, state, health,
      stats: { received: feishu ? 12 : 0, filtered: feishu ? 2 : 0, lastAt: '2026-09-23T00:00:00Z' },
      filtered: feishu ? [{ id: 'e9', at: '2026-09-23T00:02:00Z', actor: actor('feishu', 'someone'), preview: 'looks wrong',
        reason: { code: 'source_disabled' } }] : [],
      dropped: server.dropped.filter(item => item.channel.source === kind.kind && item.dropped.at >= dayAgo()) }
  })
}
const stateView = (): StateView => ({
  setup: server.setup, load: { running: server.setup.problem ? 0 : 2, queued: 0, maxWorkers: server.settings.executor.maxWorkers },
  masterId: 'master', paused: server.settings.paused,
  // The panel does not read health; the service script does.
  health: {},
})
const settingsView = (): ApiResponse<'GET settings'> => ({
  policyVersion: 'abcdef1234567890',
  blocks: { policy: { value: server.settings.policy, revision: server.revisions.policy ?? 0 },
    eval: { value: server.settings.eval, revision: server.revisions.eval ?? 0 },
    executor: { value: server.settings.executor, revision: server.revisions.executor ?? 0 },
    workspace: { value: server.settings.workspace, revision: server.revisions.workspace ?? 0 } },
  sources: sourceSettings(),
  environment: { root: '/srv/dsh-superagent/work', repository: '/srv/widgets',
    orchestrator: { current: server.settings.workspace.directory || '/srv/dsh-superagent', default: '/srv/dsh-superagent',
      ...server.orchestratorFallback ? { fallback: server.orchestratorFallback } : {} }, variables: [
    { owner: 'executor', enabled: true, variables: [{ key: 'DSH_SUPERAGENT_DIR', description: { zh: '工单的执行目录',
      en: 'The ticket directory' } },
      { key: 'DSH_SUPERAGENT_NAME', description: { zh: '工单短名', en: 'Short name' } }] },
    { owner: 'feishu', enabled: true, variables: [{ key: 'DSH_SUPERAGENT_FEISHU_BOT', description: { zh: '飞书机器人',
      en: 'The Feishu bot' } }, { key: 'DSH_SUPERAGENT_FEISHU_CHAT', description: { zh: '发起工单的飞书群',
      en: 'The Feishu chat that started the ticket' } }] }] },
})
const overviewView = (): ApiResponse<'GET overview'> => {
  const setup = server.setup.problem
  return {
    problems: [...setup ? [{ kind: 'setup' as const, ...setup }] : [],
      ...KINDS.some(kind => server.settings.sources[kind.kind]?.enabled !== false) ? [] : [{ kind: 'no-source' as const }],
      ...server.settings.sources.feishu?.enabled === false ? [] : [{ kind: 'source-error' as const, source: { id: 'feishu',
        title: { zh: '飞书', en: 'Feishu' },
        health: { name: 'feishu', state: 'error' as const, detail: 'socket closed' } } }],
      ...server.threads.filter(thread => thread.evaluating && thread.evaluating.deadline < new Date().toISOString())
        .map(thread => ({ kind: 'eval-overdue' as const, thread })),
      { kind: 'eval-unavailable' as const, decisionId: 'u1', thread: threadSummary(), reason: [{ code: 'timeout' }], triggerId: 'e3' },
      ...server.settings.paused ? [{ kind: 'executor-paused' as const }] : [],
      // As on the host, every entry in error that is not a Source's own, a Policy sync, or the individually listed unavailable Evals is a runtime-error.
      ...Object.entries(server.health).filter(([name, item]) => item.state === 'error' && !KINDS.some(kind => kind.health.includes(name))
        && !name.startsWith('sync:') && name !== 'evals')
        .map(([name, item]) => ({ kind: 'runtime-error' as const, name, detail: item.detail })),
      ...Object.values(server.settings.policy.sources).some(part => part.allowed.length) ? [] : [{ kind: 'no-allowed' as const }],
      ...server.failing.map(outgoing => ({ kind: 'outgoing' as const, outgoing }))],
    person: server.person, executor: { running: 2, queued: 0, maxWorkers: server.settings.executor.maxWorkers, idle: 1 },
    flow: { received: 12, filtered: 2, triggers: 10, judged: 5, accepted: 1, evaluating: 0,
      dropped: server.dropped.filter(item => item.dropped.at >= dayAgo()).length },
    policyVersion: 'abcdef1234567890',
  }
}
/** One Eval row as the Decision log returns it, with a Ticket association when the Decision started work. */
export const decisionRow = (fields: Partial<DecisionRow> = {}): DecisionRow => ({ id: 'd1', kind: 'accept', outcome: 'accept',
  reason: [{ code: 'explicitRouted' }], at: '2026-09-22T00:00:00Z', strength: 'explicit', ticketId: undefined,
  triggerIds: ['e1'], thread: 'feishu:oc_1:om_root', rules: [], preview: '@bot 修一下', ...fields })
export const acceptDecision = (): NonNullable<TicketPageView['decision']> => ({ id: 'd1', kind: 'accept', outcome: 'accept',
  reason: [{ code: 'explicitRouted' }], at: '2026-09-22T00:00:00Z', strength: 'explicit', ticketId: undefined,
  triggerIds: ['e1'], thread: 'feishu:oc_1:om_root', rules: [], preview: '@bot 修一下', ticketTitle: undefined })
const ticketDetail = (): TicketPageView => ({
  ...ticketSummary(), actions: { ...TICKET.actions, reopen: false, approve: false, merge: false, discard: false, rebase: false,
    cleanup: false, check: false, reviewDecision: false, revert: false, push: false, dequeue: false }, review: undefined, merged: undefined, discarded: undefined,
  reverted: undefined, cleaned: undefined, paused: false, workspace: undefined,
  history: [], related: [], blockedBy: [], notes: [],
  request: { text: '修复登录页回归', at: '2026-09-22T00:00:00Z' }, decision: acceptDecision(),
  threads: [threadSummary()],
  mandate: { strength: 'explicit', policyVersion: 'abcdef1234567890', basis: { via: 'addressed', sender: 'Alice', addressed: 'mention' },
    actor: actor('feishu', MEMBER), scope: '修复登录页回归' },
  basis: { facts: [{ name: 'sender', value: 'Alice' }, { name: 'addressed', value: 'mention' }], legacy: false },
  environment: [{ key: 'DSH_SUPERAGENT_DIR', value: '/w/t1', description: { zh: '执行目录', en: 'Directory' }, owner: 'executor' }],
  channels: [{ source: 'feishu', url: 'https://applink.feishu.cn/client/chat/open?openChatId=oc_1', label: { zh: '飞书消息',
    en: 'Feishu message' } }],
  assignments: [{ id: 'a1', state: 'running', createdAt: '2026-09-22T00:00:00Z',
    startedAt: '2026-09-22T00:01:00Z',
    report: { state: 'progress', summary: 'working', at: '2026-09-22T00:02:00Z' } }],
  inputs: [{ id: 'i1', kind: 'trigger', triggerId: 'e2', at: '2026-09-22T00:03:00Z', delivered: false,
    trigger: { id: 'e2', actor: actor('feishu', MEMBER), human: true, preview: '顺便改标题', thread: 'feishu:oc_1:om_root' } },
  { id: 'i2', kind: 'policy-changed', at: '2026-09-22T00:04:00Z', delivered: true, from: 'aaaaaaaaaaaaaaaa', to: 'bbbbbbbbbbbbbbbb' }],
  replies: [{ id: 'r1', kind: 'reply', status: 'sent', text: '已修好，见 PR', at: '2026-09-22T00:05:00Z' }],
})
function threadPage(key: string, { before, around }: { before?: string; around?: string }): ThreadPageView | undefined {
  if (key !== threadSummary().key) return undefined
  const base = { ...threadSummary(), tickets: [ticketSummary()], correlated: [], decisions: [],
    url: 'https://example.test/thread', context: [], deletable: false }
  const decision = { id: 'd1', outcome: 'accept' as const, reason: [{ code: 'said', values: { text: 'x' } }], ticketId: 't1' }
  if (before === 'cursor-1' || around === 'e1') return { ...base, timeline: [trigger('e1', '2026-09-20T00:00:00Z',
    { disposition: { decision } })], earlier: null }
  return { ...base, earlier: 'cursor-1', timeline: [trigger('e3', '2026-09-23T00:00:00Z', { disposition: { fanout: ['t1'] } }),
    trigger('e4', '2026-09-23T00:01:00Z', { disposition: { filtered: { code: 'not_a_member' } } })] }
}
function initial(): PanelServer {
  const settings = SettingsSchema.parse({
    policy: { sources: { feishu: { allowed: [{ id: 'ou_alice', name: 'Alice' }], syncChat: 'oc_team' },
      local: { allowed: [{ id: OPERATOR, name: 'Operator' }] } },
      rules: [{ id: 'copy', name: '文案修改', enabled: true, instruction: '修正明确的文案错误' }] },
    sources: { feishu: { enabled: true, config: { botId: 'bot_1', chats: [{ chatId: 'oc_team', listen: 'mentions' }],
      directMessages: true } }, local: { enabled: true, config: {} } },
    executor: { blockedCommands: ['gh-personal'] },
  })
  const ended = ticketSummary({ id: 't0', title: '旧工单', state: 'ended', actions: { retry: false, stop: false },
    ended: { at: '2026-09-21T00:00:00Z', by: 'human', reason: 'Human asked to stop', outcome: 'stopped' } }, { stage: 'ended' })
  const reply = { source: 'feishu', url: 'https://applink.feishu.cn/client/chat/open?openChatId=oc_1', label: { zh: '飞书消息',
    en: 'Feishu message' } }
  const defaults = { revision: 0, previousRevision: null, savedAt: '', source: 'defaults' }
  return {
    health: {}, down: false, pending: 0, opened: [], requests: [], misuse: [], queued: new Set(), dropped: [], failing: [],
    notifications: { items: [], unread: 0 },
    mergeQueue: { paused: false, items: [] },
    setup: { machine: MACHINE, problem: null,
      accounts: { feishu: { botId: 'ou_bot', name: 'Widgets Bot' } } },
    settings, revisions: { policy: 3, eval: 1, executor: 0 },
    prompts: { masterId: 'master', sections: TEAM_SECTIONS, skillName: SKILL_NAME.source, builtin: ['feishu'],
      skillPrefix: SKILL_PREFIX, revision: 0, current: { ...defaults, config: defaultPrompts() },
      defaults: defaultPrompts(), parts: Object.entries(builtInParts()).map(([key, part]) => ({ key, ...part, base: builtInBase(part.text) })),
      defaultChanged: [], revisions: [{ ...defaults, changed: [] }], sessions: [], notificationPending: false, next_offset: null },
    tickets: { open: [ticketSummary()], ended: [ended], settled: [] }, ticketDetails: { t1: ticketDetail() },
    threads: [threadSummary()], threadPages: threadPage, decisions: [decisionRow()],
    person: [ticketSummary({ attention: { id: 'q1', question: '需要确认按钮颜色' }, note: { text: '需要确认按钮颜色', error: false }, reply },
      { stage: 'person', action: 'answer' }),
      ticketSummary({ id: 't4', title: '截图工具', actions: { retry: true, stop: true }, sessionId: 'worker-t4',
        summary: 'LlmError: no adapter registered for provider "provider-a"',
        note: { text: 'LlmError: no adapter registered for provider "provider-a"', error: true } }, { stage: 'person', action: 'failed' })],
    search: { items: [], threads: [] },
    history: { current: 3, policyVersion: 'abcdef1234567890', items: [
      { revision: 4, savedAt: '2026-09-23T00:00:00Z', source: 'panel', policyVersion: '9876543210fedcba', policyChanged: true, notified: [],
        block: 'source:feishu',
        changes: [{ code: 'sourceRowsAdded', source: 'feishu', field: 'chats', items: ['oc_team'] }] },
      { revision: 3, savedAt: '2026-09-22T00:00:00Z', source: 'panel', policyVersion: 'abcdef1234567890', policyChanged: true,
        notified: [{ id: 't1', title: '修复回归' }], block: 'policy',
        changes: [{ code: 'mode', from: 'off', to: 'observe' }, { code: 'sourceField', source: 'feishu', field: 'directMessages',
          from: true, to: false },
          { code: 'sourceRowsAdded', source: 'feishu', field: 'chats', items: ['oc_other', 'oc_new'] }] }] },
  }
}

/** A refusal response carrying the host's HTTP status code and JSON error body. Returned by route handlers when a request is rejected. */
class Refusal { constructor(readonly status: 400 | 404 | 409 | 500, readonly body: Record<string, unknown>) {} }
const refuse = (status: Refusal['status'], error: string, more: Record<string, unknown> = {}) => new Refusal(status, { error, ...more })
type Query<K extends keyof Api> = Api[K] extends { query?: infer Q } ? keyof NonNullable<Q> & string : never
type Body<K extends keyof Api> = Api[K] extends { body: infer B } ? B : undefined
interface Request<K extends keyof Api> { params: RouteParams<K>; query: Partial<Record<Query<K>, string>>; body: Body<K> }
type Answer<K extends keyof Api> = ApiResponse<K> | Refusal
type Route<K extends keyof Api> = { query?: readonly Query<K>[]; answer: (request: Request<K>) => Answer<K> | Promise<Answer<K>> }
  & ('body' extends keyof Api[K] ? { body?: true } : { body?: never })
const dispatchView: ApiResponse<'GET handoff/dispatch'>[number] = { feature: 'checkout-redesign', state: 'running', parallel: 1,
  authorizations: [], tickets: [], frontier: [], started: [] }
const page = <T>(items: T[]) => ({ items, total: items.length, next_offset: null })
const ticketOf = (id: string) =>
  [...server.tickets.open, ...server.person, ...server.tickets.ended].find(ticket => ticket.id === id) ?? server.ticketDetails[id]
const SourceSave = z.object({ enabled: z.boolean(), config: z.unknown() })

const ROUTES: { [K in keyof Api]: Route<K> } = {
  'GET state': { answer: stateView },
  'GET overview': { answer: overviewView },
  'GET search': { query: ['q', 'offset'], answer: async ({ query }) => {
    const q = query.q ?? ''
    await server.searching?.(q)
    return { tickets: [], threads: server.search.threads, items: server.search.items.filter(item => item.preview.includes(q)),
      more: false, next_offset: null }
  } },
  'GET notifications': { answer: () => server.notifications },
  'POST notifications/:id/read': { answer: ({ params }) => {
    const item = server.notifications.items.find(entry => entry.id === params.id)
    if (!item) return refuse(404, 'Notification not found')
    item.read = true
    server.notifications.unread = server.notifications.items.filter(entry => !entry.read).length
    return { read: true }
  } },
  'POST notifications/read-all': { answer: () => {
    const unread = server.notifications.items.filter(entry => !entry.read).length
    for (const item of server.notifications.items) item.read = true
    server.notifications.unread = 0
    return { read: unread }
  } },
  'GET sources': { answer: sourceStatuses },
  'GET settings': { answer: settingsView },
  'POST sources/:id/labels': { answer: () => {
    // Label refresh failures come from the bot CLI and are returned verbatim.
    if (server.joinError) return refuse(500, server.joinError)
    const added = Object.values(server.joining ?? {}); server.joined = { ...server.joined, ...server.joining }; server.joining = undefined
    return { added }
  } },
  'GET threads': { query: ['filter', 'offset', 'limit'], answer: () => page(server.threads) },
  'GET threads/:key': { query: ['limit', 'before', 'around'], answer: ({ params, query }) => {
    const found = server.threadPages(params.key, query)
    if (!found) return refuse(404, 'Thread not found')
    // A Trigger sent to Eval again is queued and cannot be requeued.
    const queued = (item: TriggerRow) => ({ ...item, disposition: { ...item.disposition, queued: true }, actions: { requeue: false } })
    return { ...found, timeline: found.timeline.map(item => server.queued.has(item.id) ? queued(item) : item) }
  } },
  'POST threads/:key/delete': { answer: ({ params }) => {
    server.threads = server.threads.filter(thread => thread.key !== params.key)
    return { deleted: true }
  } },
  'POST threads/:key/unsubscribe': { answer: ({ params }) => {
    const removed = server.threads.length > 0
    server.threads = []
    return { removed, thread: params.key, context_delivery: 'injected' }
  } },
  'POST triggers/:id/requeue': { answer: ({ params }) => { server.queued.add(params.id); return { queued: true } } },
  'GET decisions': { query: ['kind', 'window', 'offset', 'limit'], answer: ({ query }) =>
    ({ items: query.kind === 'ignore' ? [] : server.decisions, next_offset: null }) },
  'POST decisions/:id/dismiss': { answer: ({ params }) => params.id === 'u1' ? { dismissed: true } : refuse(404,
    'Unavailable Eval not found') },
  'GET tickets': { query: ['state', 'offset', 'limit', 'tag'], answer: ({ query }) => page(server.tickets[query.state === 'ended'
    || query.state === 'settled' ? query.state : 'open'].filter(ticket => !query.tag || ticket.tags.includes(query.tag))) },
  'GET tags': { answer: () => ({ tags: [...new Set([...server.tickets.open, ...server.tickets.ended, ...server.tickets.settled, ...server.person]
    .flatMap(ticket => ticket.tags))].sort() }) },
  'GET tickets/:id': { answer: ({ params }) => server.ticketDetails[params.id] ?? refuse(404, 'Ticket not found') },
  'POST tickets/:id/retry': { answer: ({ params }) => {
    const ticket = ticketOf(params.id)
    if (!ticket) return refuse(404, 'Ticket not found')
    return ticket.actions.retry ? { retried: true } : refuse(400, 'Only an open ticket can be retried, and only when its worker last reported failed or blocked and no person has sent a message since, or when delivering an Input to its worker failed',
      { code: 'notRetryable', values: {} })
  } },
  'POST tickets/:id/stop': { answer: ({ params }) => {
    if (!ticketOf(params.id)) return refuse(404, 'Ticket not found')
    server.tickets.open = []; server.person = server.person.filter(ticket => ticket.id !== params.id)
    return { stopped: true }
  } },
  'POST tickets/:id/reopen': { answer: ({ params }) => {
    if (!ticketOf(params.id)) return refuse(404, 'Ticket not found')
    return { reopened: true }
  } },
  'GET tickets/:id/diff': { query: ['since'], answer: ({ params }) => {
    if (!ticketOf(params.id)) return refuse(404, 'Ticket not found')
    return { diff: 'diff --git a/src/a.ts b/src/a.ts\n-old\n+new\n', truncated: false,
      files: [{ path: 'src/a.ts', status: 'modified' as const, additions: 1, deletions: 1,
        patch: 'diff --git a/src/a.ts b/src/a.ts\n-old\n+new' }] }
  } },
  'POST tickets/:id/merge': { query: ['strategy'], body: true, answer: ({ params }) => {
    if (!ticketOf(params.id)) return refuse(404, 'Ticket not found')
    return { merged: true, branch: 'agent/t', target: 'main' }
  } },
  'POST tickets/:id/discard': { answer: ({ params }) => {
    if (!ticketOf(params.id)) return refuse(404, 'Ticket not found')
    return { discarded: true }
  } },
  'POST tickets/:id/rebase': { answer: ({ params }) => {
    if (!ticketOf(params.id)) return refuse(404, 'Ticket not found')
    return { rebased: true, branch: 'agent/t', target: 'main' }
  } },
  'POST tickets/:id/cleanup': { answer: ({ params }) => {
    if (!ticketOf(params.id)) return refuse(404, 'Ticket not found')
    return { cleaned: true }
  } },
  'POST tickets/:id/notes': { body: true, answer: ({ params, body }) => {
    if (!ticketOf(params.id)) return refuse(404, 'Ticket not found')
    const input = body as { file: string; line?: number; endLine?: number; text: string }
    // A range needs a start line, as the host's own note check says.
    if (input.endLine !== undefined && input.line === undefined) return refuse(400,
      'A note range needs a start line, and its end cannot come before it', { code: 'invalidNoteRange', values: {} })
    return { notes: [{ id: 'n1', file: input.file, ...input.line ? { line: input.line } : {},
      ...input.endLine ? { endLine: input.endLine } : {}, text: input.text, at: '2026-11-18T00:00:00Z' }] }
  } },
  'POST tickets/:id/notes/:noteId/remove': { answer: ({ params }) => {
    if (!ticketOf(params.id)) return refuse(404, 'Ticket not found')
    return { notes: [] }
  } },
  'POST tickets/:id/notes/:noteId/replies': { body: true, answer: ({ params, body }) => {
    const detail = server.ticketDetails[params.id]
    if (!detail) return refuse(404, 'Ticket not found')
    const note = detail.notes?.find(item => item.id === params.noteId)
    if (!note) return refuse(404, 'Unknown note')
    const text = (body as { text: string }).text
    note.replies = [...(note.replies ?? []), { id: `r${note.replies?.length ?? 0}`, text, at: '2026-11-18T00:00:00Z' }]
    return { notes: detail.notes }
  } },
  'POST tickets/:id/notes/:noteId/resolve': { body: true, answer: ({ params, body }) => {
    const detail = server.ticketDetails[params.id]
    if (!detail) return refuse(404, 'Ticket not found')
    const resolved = (body as { resolved: boolean }).resolved
    detail.notes = (detail.notes ?? []).map(note => note.id === params.noteId
      ? { ...note, resolved: resolved ? { at: '2026-11-18T00:00:00Z' } : undefined } : note)
    return { notes: detail.notes }
  } },
  'POST tickets/:id/notes/resolve': { body: true, answer: ({ params, body }) => {
    const detail = server.ticketDetails[params.id]
    if (!detail) return refuse(404, 'Ticket not found')
    const resolved = (body as { resolved: boolean }).resolved
    detail.notes = (detail.notes ?? []).map(note => ({ ...note,
      resolved: resolved ? { at: '2026-11-18T00:00:00Z' } : undefined }))
    return { notes: detail.notes }
  } },
  'POST tickets/:id/handback': { body: true, answer: ({ params, body }) => {
    const detail = server.ticketDetails[params.id]
    if (!detail) return refuse(404, 'Ticket not found')
    const input = body as { text?: string; notes?: boolean; check?: boolean }
    const unsent = input.notes ? (detail.notes ?? []).filter(note => !note.resolved && !note.sent) : []
    detail.notes = (detail.notes ?? []).map(note => unsent.some(item => item.id === note.id)
      ? { ...note, sent: { at: '2026-11-18T00:00:00Z' } } : note)
    return { ticket_id: params.id, resumed: true, sent: unsent.length }
  } },
  'POST tickets/:id/review': { body: true, answer: ({ params, body }) => {
    const detail = server.ticketDetails[params.id]
    if (!detail) return refuse(404, 'Ticket not found')
    const input = body as { decision: 'approved' | 'changes-requested'; note?: string }
    detail.reviewed = { at: '2026-11-18T00:00:00Z', decision: input.decision, ...(input.note ? { note: input.note } : {}) }
    return { reviewed: true, decision: input.decision, at: detail.reviewed.at }
  } },
  'POST tickets/:id/request': { body: true, answer: ({ params, body }) => {
    const detail = server.ticketDetails[params.id]
    if (!detail) return refuse(404, 'Ticket not found')
    const text = (body as { text: string }).text
    detail.request = { ...detail.request!, text, editedAt: '2026-11-18T00:00:00Z' }
    return { request: { text, at: detail.request.at } }
  } },
  'POST tickets/:id/tags': { body: true, answer: ({ params, body }) => {
    const detail = server.ticketDetails[params.id]
    if (!detail) return refuse(404, 'Ticket not found')
    const tags = (body as { tags: string[] }).tags
    detail.tags = tags
    return { tags }
  } },
  'POST tickets/:id/automerge': { body: true, answer: () => ({ auto_merge: false }) },
  'POST tickets/:id/push': { answer: ({ params }) => ({ ticket_id: params.id, pushed: true }) },
  'POST tickets/:id/dequeue': { answer: () => ({ removed: 1, queue: [] }) },
  'GET merge-queue': { answer: () => server.mergeQueue },
  'POST merge-queue/retry': { body: true, answer: ({ body }) => {
    const ids = (body as { ticket_ids: string[] }).ticket_ids
    server.mergeQueue = { ...server.mergeQueue, items: server.mergeQueue.items.map(item =>
      ids.includes(item.ticket_id) ? { ...item, error: undefined } : item) }
    return { retried: ids.length, queue: server.mergeQueue.items.map(item => ({ ticket_id: item.ticket_id,
      position: item.position })) }
  } },
  'POST merge-queue/pause': { body: true, answer: ({ body }) => {
    server.mergeQueue = { ...server.mergeQueue, paused: (body as { paused: boolean }).paused }
    return { paused: server.mergeQueue.paused }
  } },
  'POST tickets/:id/revert': { answer: ({ params }) => {
    if (!ticketOf(params.id)) return refuse(404, 'Ticket not found')
    return { ticket_id: params.id, branch: 'agent/t1', target: 'main', commit: 'a'.repeat(40) }
  } },
  'POST tickets/:id/blockers': { body: true, answer: ({ params, body }) => {
    if (!ticketOf(params.id)) return refuse(404, 'Ticket not found')
    const input = body as { ticket: string; blocked: boolean; start?: boolean }
    return { ticket_id: params.id, blocked_by: input.blocked
      ? [{ id: 't2', number: 2, title: '前置工单', merged: false, discarded: false, start: !!input.start }] : [] }
  } },
  'POST tickets/:id/related': { body: true, answer: ({ params, body }) => {
    if (!ticketOf(params.id)) return refuse(404, 'Ticket not found')
    const input = body as { ticket?: unknown; linked?: unknown }
    return { related: input.linked ? [{ id: 't2', number: 2, title: '相关工单' }] : [] }
  } },
  'POST tickets/:id/check': { answer: ({ params }) => {
    if (!ticketOf(params.id)) return refuse(404, 'Ticket not found')
    return { checks: { command: 'pnpm test', ok: true, exitCode: 0, at: '2026-11-18T00:00:00Z', output: 'passed' } }
  } },
  'POST tickets/:id/title': { body: true, answer: ({ params, body }) => {
    if (!ticketOf(params.id)) return refuse(404, 'Ticket not found')
    return { title: String((body as { title?: unknown }).title ?? '') }
  } },
  'POST tickets/:id/approve': { answer: ({ params }) => {
    if (!ticketOf(params.id)) return refuse(404, 'Ticket not found')
    return { approved: true }
  } },
  'POST handoff/import': { body: true, answer: () => ({ feature: 'checkout-redesign', spec: 'docs/specs/checkout-redesign/spec.md',
    source: 'spec', tickets: [], created: 0, reused: 0, order_notes: [] }) },
  'GET handoff/dispatch': { query: ['feature'], answer: () => [dispatchView] },
  'POST handoff/dispatch': { body: true, answer: () => dispatchView },
  'POST local/requests': { body: true, answer: ({ body }) => ({ request: 'local-1', thread: 'local:local-1', trigger: 'local:local-1',
    file: `/tmp/${String((body as { title?: string }).title ?? 'new')}.md` }) },
  'POST local/followups': { body: true, answer: () => ({ trigger: 'local:f1', thread: 'local:local-1' }) },
  'POST executor/pause': { body: true, answer: ({ body }) => {
    server.settings = { ...server.settings, paused: body.paused }
    server.revisions.pause = (server.revisions.pause ?? 0) + 1
    return { paused: body.paused }
  } },
  'PUT settings/:block': { body: true, answer: ({ params: { block }, body }) => {
    const source = block.startsWith('source:') ? KINDS.find(kind => `source:${kind.kind}` === block) : undefined
    if (!['policy', 'eval', 'executor'].includes(block) && !source) return block.startsWith('source:') ? refuse(404, 'Source not found')
      : refuse(400, 'Invalid settings: block')
    if (body.revision !== (server.revisions[block] ?? 0)) return refuse(409, 'Settings changed. Reload before saving.')
    // No Source field is read by setup, so a Source save takes effect without a restart.
    const restarting = false
    if (block === 'policy') server.settings = { ...server.settings, policy: PolicyConfigSchema.parse(body.value) }
    else if (block === 'executor') server.settings = { ...server.settings, executor: ExecutorConfigSchema.parse(body.value) }
    else if (block === 'eval') server.settings = { ...server.settings, eval: EvalConfigSchema.parse(body.value) }
    else if (source) {
      const { enabled, config: value } = SourceSave.parse(body.value)
      const config = source.schema.parse(value)
      server.settings = { ...server.settings, sources: { ...server.settings.sources, [source.kind]: { enabled, config } } }
    }
    server.revisions[block] = (server.revisions[block] ?? 0) + 1
    return { restarting, revision: server.revisions[block] }
  } },
  'POST main-session/directory': { body: true, answer: ({ body }) => {
    const path = String(body.path ?? '').trim()
    if (path !== '' && !path.startsWith('/')) return refuse(400, 'A main Session directory must be an absolute path')
    server.settings = { ...server.settings, workspace: { directory: path } }
    server.revisions.workspace = (server.revisions.workspace ?? 0) + 1
    return { current: path || '/srv/dsh-superagent' }
  } },
  'GET policy/history': { answer: () => server.history },
  'POST policy-sync/:id': { answer: ({ params }) => ({ policy: server.settings.policy.sources[params.id] }) },
  'POST setup/check': { answer: () => ({ restarting: true }) },
  'GET models': { answer: () => ({ default: { provider: 'host', model: 'default' }, routableProviders: [], failures: [], chains: [],
    groups: [{ id: 'worker-provider', name: 'Worker provider', models: [{ id: 'worker-model', name: 'Worker model',
      reasoning: { efforts: [{ id: 'high', name: 'High' }] } }] }] }) },
  'GET prompts': { query: ['revision', 'offset'], answer: () => server.prompts },
  'PUT prompts': { body: true, answer: ({ body }) => {
    const { revision } = server.prompts
    if (body.baseRevision !== revision) return refuse(409,
      `Prompt version changed to ${revision}; compare the latest version before saving`)
    // As the host does: a template keeps its placeholders, and no overrides are stored as none.
    const { overrides = {}, ...config } = body.config as PromptsView['current']['config']
    for (const [part, override] of Object.entries(overrides)) {
      if (!builtInPart(part)) return refuse(400, 'refused', { code: 'unknownPromptPart', values: { part } })
      const missing = (builtInPart(part)?.placeholders ?? []).filter(placeholder => !override.text.includes(placeholder))
      if (missing.length) return refuse(400, 'refused', { code: 'promptPlaceholders', values: { part, placeholders: missing.join(', ') } })
    }
    server.prompts.revision++
    server.prompts.current = promptVersion(server.prompts.revision, Object.keys(overrides).length ? { ...config, overrides } : config)
    return { revision: server.prompts.revision, context_delivery: 'injected' }
  } },
  'POST prompts/preview': { body: true, answer: ({ body }) => {
    const skills = [...server.setup.accounts?.feishu ? ['feishu'] : [], ...Object.keys(body.skills)].map(name => [name,
      composeSkill(body, name)])
    // The generated parts from their templates, without variables or rules.
    const environment = environmentSection(body, []), policy = policySection(SettingsSchema.parse({ policy: { rules: [] } }), body)
    return { parts: { orchestrator: promptParts(body, 'orchestrator', environment, policy), worker: promptParts(body, 'worker', environment),
      designer: promptParts(body, 'worker', environment, undefined, true) },
      skills: Object.fromEntries(skills),
      orchestrator: composePrompt(body, 'orchestrator'), worker: composePrompt(body, 'worker'),
      designer: composePrompt(body, 'worker', undefined, undefined, true), scope: '' }
  } },
}

function match(method: string, segments: string[]) {
  for (const key of Object.keys(ROUTES) as (keyof Api)[]) {
    const [verb, path] = key.split(' ') as [string, string]
    const pattern = path.split('/')
    if (verb !== method || pattern.length !== segments.length || !pattern.every((part, index) => part.startsWith(':')
      || part === segments[index])) continue
    return { key, params: Object.fromEntries(pattern.flatMap((part, index) => part.startsWith(':') ? [[part.slice(1),
      decodeURIComponent(segments[index]!)]] : [])) }
  }
  return undefined
}
async function run<K extends keyof Api>(key: K, params: Record<string, string>, query: URLSearchParams, body: unknown): Promise<Answer<K>> {
  const route: Route<K> = ROUTES[key]
  const read: readonly string[] = route.query ?? []
  for (const name of query.keys()) if (!read.includes(name)) server.misuse.push(`${key} with the query parameter ${name}`)
  if ((body !== undefined) !== !!route.body) server.misuse.push(`${key} ${body === undefined ? 'without' : 'with'} a body`)
  const values: Partial<Record<Query<K>, string>> = {}
  for (const name of route.query ?? []) { const value = query.get(name); if (value !== null) values[name] = value }
  return route.answer({ params: params as RouteParams<K>, query: values, body: body as Body<K> })
}
/**
 * Response wrapper that increments `server.pending` when constructed and decrements it when `.text()` is consumed.
 * Requests held back by `server.searching` are not constructed until `searching` resolves, so they do not count as pending early.
 */
class Reply extends Response {
  constructor(value: unknown, status: number) { super(JSON.stringify(value), { status,
    headers: { 'content-type': 'application/json' } }); server.pending++ }
  override async text() { server.pending--; return super.text() }
}

export function usePanelServer(cleanup: () => void) {
  beforeEach(() => {
    sessionStorage.clear()
    server = initial()
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit): Promise<Response> => {
      if (server.down) return new Response(null, { status: 404 })
      const address = new URL(url, 'http://127.0.0.1:3082')
      const path = address.pathname.replace('/orchestrator/api/', '')
      const method = init?.method ?? 'GET'
      const body: unknown = init?.body ? JSON.parse(String(init.body)) : undefined
      server.requests.push({ path: decodeURIComponent(`${path}${address.search}`), method, ...body === undefined ? {} : { body } })
      const route = match(method, path.split('/'))
      if (!route) return new Reply({ error: 'Unknown operation' }, 404)
      const answer = await run(route.key, route.params, address.searchParams, body)
      return answer instanceof Refusal ? new Reply(answer.body, answer.status) : new Reply(answer, 200)
    }))
  })
  afterEach(() => {
    try { expect(server.misuse).toEqual([]) }
    finally { cleanup(); vi.unstubAllGlobals() }
  })
}

type Ops = Parameters<ConfigForm<Record<string, unknown>>['mutate']>[0]
/** Fake DSH host configuration form that records mutations and optionally applies them to its snapshot. */
export function fakeForm(writable = true, accept = true) {
  const listeners = new Set<() => void>()
  let snapshot: ConfigFormSnapshot<Record<string, unknown>> = { status: 'ready', value: { ...MACHINE }, base: undefined, user: undefined,
    revision: 1, writable }
  const notify = () => { for (const listener of listeners) listener() }
  const mutations: { ops: Ops; revision: number | undefined }[] = []
  const form: ConfigForm<Record<string, unknown>> = {
    getSnapshot: () => snapshot,
    subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener) } },
    mutate: async (ops, revision) => {
      mutations.push({ ops, revision })
      if (!accept || revision !== snapshot.revision) return false
      const value = { ...snapshot.value }
      for (const op of ops) { if (op.op === 'set') value[op.path[0]!] = op.value; else delete value[op.path[0]!] }
      snapshot = { ...snapshot, value, revision: snapshot.revision! + 1 }
      notify()
      return true
    },
    set: async () => false, unset: async () => false,
  }
  const publish = (patch: Partial<ConfigFormSnapshot<Record<string, unknown>>>) => { snapshot = { ...snapshot, ...patch }; notify() }
  return { form, mutations, publish }
}
