/** Feishu Source backed by dsh-im's exclusive text consumer, with no lark-cli or separate bot credentials. */
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { FileAttachmentRef, ImageAttachmentRef, ImageMediaType } from '@deepseek-ai/dsh-attachment'
import type {} from '@deepseek-ai/dsh-llm'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { designHandoffAction, designQuestion, key, threadKey, type DesignHandoffAction, type OutboundMessage, type Trigger } from '../core/index.ts'
import { checkedImText } from '../infra/text.ts'
import { admissionFileKeys, admissionImageKeys, feishuChatLink, SOURCE, withMentionNames } from './feishu-shared.ts'
import { dshIm, dshImOf, setDshIm, type DshImBotDescription, type DshImEvent, type DshImHistory, type DshImMessage, type DshImService } from './dsh-im.ts'
import { endImageGroup, imageGroupRoot } from './feishu-image-groups.ts'
import { runFeishuImBackfill } from './feishu-im-loops.ts'
import { consumerRetry } from './poll.ts'
import { KV } from '../kv.ts'
import { health, sourceContext, type Health, type SourceContext } from './host.ts'
import type { ContextMessage, ContextPart, Localized, SourceKind, ThreadContext } from './kind.ts'
import type { SourceRegistry } from './registry.ts'

const POLL_MS = 2_000
/** How long a failed message stays visible in the Source's health, cleared earlier by the next message that is handled. */
const EVENT_FAILURE_MS = 10 * 60_000
let currentConfig: FeishuConfig | undefined
interface CachedBot { botId: string; fingerprint: string; name: string; brand: 'feishu' | 'lark' }
const cachedBots = new Map<string, CachedBot>()
/** Sets the config the Channel uses; the watch loop keeps it current, and tests set it directly. */
export const setFeishuConfig = (value: FeishuConfig | undefined): void => { currentConfig = value }
/** dsh-im's page cap for a history read; Feishu itself lists at most this many messages a page. */
const PAGE_LIMIT = 50
/** The page size an unset configuration reads, matching what earlier versions saved. */
const DEFAULT_PAGE = 20

const FeishuConfigSchema = z.object({
  botId: z.string().trim().max(128).default(''),
  chats: z.array(z.object({ chatId: z.string().regex(/^oc_[a-zA-Z0-9]+$/), name: z.string().trim().max(60).optional(), listen: z.enum(['mentions', 'all']) }).strict())
    .refine(chats => new Set(chats.map(chat => chat.chatId)).size === chats.length, 'Duplicate chat IDs')
    .default([]),
  directMessages: z.boolean().default(true),
  otherChats: z.enum(['none', 'mentions']).default('none'),
  readPageSize: z.number().int().min(1).max(PAGE_LIMIT).default(DEFAULT_PAGE),
  linkTimeoutMs: z.number().int().min(1).max(90_000).default(5_000),
  /** Longest gap between two consecutive images that still join one Thread, in milliseconds. */
  imageGroupWindowMs: z.number().int().min(0).max(10 * 60_000).default(30_000),
  /**
   * How a reply renders in Feishu. Plain text works in every client; a Markdown card can be unreadable on older ones.
   */
  replyFormat: z.enum(['text', 'markdown']).default('text'),
})
export type FeishuConfig = z.infer<typeof FeishuConfigSchema>
/** Parses a stored Feishu Source config, ignoring keys it does not use. */
export const feishuImConfig = (value: unknown): FeishuConfig => FeishuConfigSchema.parse(value ?? {})

/** Returns the cached account facts of one dsh-im Feishu bot, verifying it only when the cache misses. */
export const feishuBotFor = (im: DshImService, botId: string): Promise<CachedBot> => botFor(im, botId)
const botFor = async (im: DshImService, botId: string): Promise<CachedBot> => {
  const cached = cachedBots.get(botId)
  if (cached) return cached
  const described = await im.describeBot(botId)
  const bot = { botId, fingerprint: described.account.fingerprint, name: described.account.name || botId,
    brand: described.domain === 'lark' ? 'lark' as const : 'feishu' as const }
  cachedBots.set(botId, bot)
  return bot
}
const routeOf = (address: Record<string, string>): DshImEvent['reply'] => {
  const messageId = address.messageId ?? ''
  const conversationId = address.conversationId ?? address.chatId ?? ''
  const actorId = address.actorId ?? ''
  if (!messageId || !conversationId) throw new Error('The Feishu reply route is incomplete')
  // A Trigger recorded before the handoff retained no author, and dsh-im resolves a route only for the author it was read as.
  if (!actorId) throw new Error('This Feishu message was recorded before the handoff to dsh-im, so it has no reply route')
  return { messageId, conversationId, actorId, ...address.threadId ? { threadId: address.threadId } : {},
    ...address.rootId ? { rootId: address.rootId } : {}, ...address.parentId ? { parentId: address.parentId } : {} }
}
const routeAddress = (event: DshImEvent): Record<string, string> => ({
  chatId: event.conversation.id, messageId: event.messageId, actorId: event.actor.id,
  ...event.reply.threadId ? { threadId: event.reply.threadId } : {},
  ...event.reply.rootId ? { rootId: event.reply.rootId } : {},
  ...event.reply.parentId ? { parentId: event.reply.parentId } : {},
})

/**
 * The person's text after the mentions a group message carries before its own words. Every leading mention key is removed,
 * whether or not whitespace separates it from the next mention or the text, with the longest key tried first so
 * `@_user_1` cannot consume the prefix of `@_user_10`; the trigger also records this text for a later exact reply.
 * @param event - The authenticated inbound or recovered message.
 * @returns The message text after its leading mentions.
 */
function textAfterMentions(event: DshImEvent): string {
  // Longest key first so @_user_1 cannot consume the prefix of @_user_10; no separating whitespace is required.
  const keys = event.mentions.flatMap(mention => mention.key ? [mention.key] : []).sort((left, right) => right.length - left.length)
  const escaped = keys.map(mention => mention.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  return keys.length ? event.text.replace(new RegExp(`^\\s*(?:(?:${escaped})\\s*)*`), '') : event.text
}
function designMeta(event: DshImEvent): { design?: true; designQuestion?: string } {
  if (event.actor.kind !== 'user') return {}
  const question = designQuestion(textAfterMentions(event))
  return question ? { design: true, designQuestion: question } : {}
}

/**
 * The design-handoff reply a Feishu message asks for, when the whole message is the exact command after its mentions.
 * @param event - The authenticated inbound message.
 * @returns The action, or undefined for every other message.
 */
export function designHandoffCommand(event: DshImEvent): DesignHandoffAction | undefined {
  return event.actor.kind === 'user' ? designHandoffAction(textAfterMentions(event)) : undefined
}

/**
 * Converts one authenticated dsh-im event into a domain Trigger; its id is the Feishu message id.
 *
 * The Thread is keyed by the message that opened the conversation's Topic: Feishu gives that message a `thread_id` but no
 * `root_id`, while its replies name it as their root, so only the root message id keeps both in one Thread. `root` names it
 * for a reply Feishu left `root_id` off; the reply route itself stays exactly as dsh-im reported it, because dsh-im refuses
 * a read or reply whose route does not match the message.
 *
 * @param event Authenticated inbound or recovered message.
 * @param root Message that opened the event's Topic, when the event does not name it itself.
 * @returns The Trigger, whose id is the Feishu message id.
 */
export function imTrigger(event: DshImEvent, root = event.reply.rootId): Trigger {
  const direct = event.conversation.kind === 'dm'
  const design = designMeta(event)
  return {
    id: key(SOURCE, event.messageId), source: SOURCE,
    threads: [{ source: SOURCE, id: `${event.conversation.id}:${root ?? event.messageId}` }],
    actor: { source: SOURCE, id: event.actor.id }, human: event.actor.kind === 'user',
    ...(direct ? { addressed: 'direct' as const } : event.mentionedAccount ? { addressed: 'mention' as const } : {}),
    at: event.at, text: withMentionNames(event.text, event.mentions),
    channel: { source: SOURCE, thread: `feishu:${event.conversation.id}`, address: { ...routeAddress(event), botId: event.botId, ...direct ? { direct: 'true' } : {} } },
    // dsh-im already read the AppLink, so the link needs no second lookup; an older dsh-im resolves it later.
    ...event.appLink ? { url: event.appLink } : {},
    meta: { botId: event.botId, chatId: event.conversation.id, messageId: event.messageId, direct, mentioned: event.mentionedAccount,
      textAfterMentions: textAfterMentions(event), ...design,
      ...event.messageType ? { messageType: event.messageType } : {},
      ...event.images?.length ? { images: event.images } : {},
      ...event.actor.kind === 'bot' ? { bot: true } : {},
      ...event.reply.threadId ? { threadId: event.reply.threadId } : {},
      ...event.reply.rootId ? { rootId: event.reply.rootId } : {},
      ...event.reply.parentId ? { parentId: event.reply.parentId } : {} },
  }
}
/** The Source's answer to a `/stop`: which ticket ended, or that the Thread had none. One short line, within the IM limit. */
const stoppedText = (stopped: readonly { title: string }[]): string => {
  if (!stopped.length) return 'No ticket is running on this thread.'
  if (stopped.length > 1) return `Stopped ${stopped.length} tickets.`
  const title = stopped[0]!.title
  return `Stopped: ${title.length > 80 ? `${title.slice(0, 80)}…` : title}`
}

/** A person's stop command: `/stop` alone, optionally after the mentions a group message carries in its raw text. */
const STOP_COMMAND = /^\s*(?:@[A-Za-z0-9_]+\s+)*\/stop\s*$/i
/** Message kinds whose body is the person's own words: plain text, a rich-text body rendered to text, or a transcript. */
const STOP_KINDS = new Set(['text', 'post', 'audio'])
/**
 * Whether one inbound event asks to stop the work on its Thread rather than to start or continue work.
 * @param event - The authenticated inbound message, whose `text` is a voice message's transcript when dsh-im read one.
 * @returns True for a `/stop` a person wrote or spoke as the whole message.
 */
export const isStopCommand = (event: DshImEvent): boolean =>
  event.actor.kind === 'user' && (event.messageType === undefined || STOP_KINDS.has(event.messageType))
  && STOP_COMMAND.test(event.text)

/** The Trigger id of the message a Feishu reply answers, when Feishu supplied the parent id. */
export const imRepliesTo = (trigger: Trigger): string | undefined =>
  typeof trigger.meta.parentId === 'string' ? key(SOURCE, trigger.meta.parentId) : undefined

const eventView = (event: DshImEvent): ContextMessage => ({
  id: event.messageId, from: event.actor.name || event.actor.id, at: event.at,
  text: withMentionNames(event.text, event.mentions),
  ...event.actor.kind === 'bot' ? { bot: true as const } : {},
  ...event.deleted ? { deleted: true as const } : {},
  ...event.reply.parentId ? { reply_to: event.reply.parentId } : {},
  ...event.appLink ? { url: event.appLink } : {},
})
const messageView = (message: DshImMessage): ContextMessage => ({
  id: message.messageId, from: message.sender.name || message.sender.id, at: message.at, text: message.text,
  ...message.sender.kind === 'bot' ? { bot: true as const } : {},
  ...message.deleted ? { deleted: true as const } : {},
  ...message.parentId ? { reply_to: message.parentId } : {},
  ...message.appLink ? { url: message.appLink } : {},
})
/**
 * One history page as the assessing Session sees it: the messages it reads, never dsh-im's event records, account
 * fingerprint, or replay flags. `window` states the bounds of a neighbouring-chat read.
 */
const pageBody = (status: string, page: DshImHistory): Record<string, unknown> => ({
  status, scope: page.scope, messages: page.events.map(eventView), omitted: page.omitted, hasMore: page.hasMore,
  ...page.nextCursor ? { nextCursor: page.nextCursor } : {}, ...page.window ? { window: page.window } : {},
  coverage: page.coverage,
})
/** What reading one message by id produced: the record, or why there is none to show. */
type MessageRead = { status: 'available'; message: DshImMessage } | { status: 'deleted' | 'unavailable' }
/** Reads one message of the trigger's chat by id; the retained route proves access to that chat. */
async function readMessage(im: DshImService, botId: string, bot: CachedBot, route: DshImEvent['reply'],
  messageId: string): Promise<MessageRead> {
  if (!im.messageChecked) return { status: 'unavailable' }
  try {
    return { status: 'available', message: await im.messageChecked(botId, route, { expectedFingerprint: bot.fingerprint,
      messageId, signal: AbortSignal.timeout(30_000) }) }
  } catch (error) {
    const code = (error as { code?: string }).code
    if (code === 'account-changed') cachedBots.delete(botId)
    // A recalled message has a record and no body; one dsh-im cannot render, or a route that stopped resolving, has neither.
    if (code === 'message-deleted') return { status: 'deleted' }
    if (code === 'stale-route' || code === 'message-unavailable') return { status: 'unavailable' }
    throw error
  }
}
const empty = (status: string): ContextPart => ({ messages: [], body: { status }, status })
/** Media type of an image by its magic bytes; Feishu resources carry no extension the caller can trust. */
function imageMediaType(data: Uint8Array): ImageMediaType | undefined {
  const ascii = (start: number, end: number): string => String.fromCharCode(...data.slice(start, end))
  if (data.length >= 8 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) return 'image/png'
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg'
  if (data.length >= 6 && ascii(0, 3) === 'GIF') return 'image/gif'
  if (data.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  return undefined
}

/** Reads one image of any message in the Trigger's Thread through dsh-im and commits it as a model-visible attachment. */
export async function readFeishuImImage(agent: Agent, trigger: Trigger, message: { id: string; text: string },
  key: string, signal: AbortSignal): Promise<{ source_message_id: string; image_key: string; image: ImageAttachmentRef }> {
  if (!admissionImageKeys(message.text).includes(key)) throw new Error('Choose an image key from this source message')
  const im = dshIm()
  const botId = typeof trigger.meta.botId === 'string' ? trigger.meta.botId : currentConfig?.botId ?? ''
  if (!im?.resourceChecked || !botId) throw new Error('Image reading is unavailable: dsh-im does not expose Feishu resources')
  const attachments = agent.ctx.get('attachments')
  if (!attachments) throw new Error('Image reading is unavailable: no attachment service is mounted')
  const route = agent.session.requestHeader()?.config
  const provider = route?.provider ?? agent.options.provider
  const model = route?.model ?? agent.options.model
  const llm = agent.ctx.get('llm')
  if (!llm || !provider || !model) throw new Error('Image reading is unavailable: the current model route is unresolved')
  const info = await llm.resolveModelInfo(provider, model, signal)
  if (!info.inputModalities?.includes('image')) throw new Error(`Model ${model} does not support image input; the image has not been inspected`)
  const bot = await botFor(im, botId)
  const limit = Math.min(attachments.imageLimits.maxImageBytes, attachments.imageLimits.maxMessageImageBytes)
  // The image may belong to any message of the Thread, so name it: the retained route still proves access to the chat.
  const resource = await im.resourceChecked(botId, routeOf(trigger.channel?.address ?? {}),
    { fileKey: key, type: 'image', maxBytes: limit },
    { expectedFingerprint: bot.fingerprint, messageId: message.id, signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]) })
  const mediaType = imageMediaType(resource.data)
  if (!mediaType) throw new Error('The downloaded resource is not a supported PNG/JPEG/WebP/GIF image')
  const image = await attachments.saveImage({ data: resource.data, mediaType, name: `${key}.${mediaType.split('/')[1]}` })
  return { source_message_id: message.id, image_key: key, image }
}

/**
 * Reads one file, voice message, or video of any message in the Trigger's Thread through dsh-im and commits it verbatim,
 * so the main Session receives a readable saved path instead of bytes no provider accepts.
 */
export async function readFeishuImFile(agent: Agent, trigger: Trigger, message: { id: string; text: string },
  key: string, signal: AbortSignal): Promise<{ source_message_id: string; file_key: string; file: FileAttachmentRef }> {
  if (!admissionFileKeys(message.text).includes(key)) throw new Error('Choose a file key from this source message')
  const im = dshIm()
  const botId = typeof trigger.meta.botId === 'string' ? trigger.meta.botId : currentConfig?.botId ?? ''
  if (!im?.resourceChecked || !botId) throw new Error('File reading is unavailable: dsh-im does not expose Feishu resources')
  const attachments = agent.ctx.get('attachments')
  if (!attachments) throw new Error('File reading is unavailable: no attachment service is mounted')
  const bot = await botFor(im, botId)
  // The file may belong to any message of the Thread, so name it: the retained route still proves access to the chat.
  const resource = await im.resourceChecked(botId, routeOf(trigger.channel?.address ?? {}),
    { fileKey: key, type: 'file' },
    { expectedFingerprint: bot.fingerprint, messageId: message.id, signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]) })
  const file = await attachments.saveFile({ data: resource.data, name: key })
  return { source_message_id: message.id, file_key: key, file }
}

/** Reads Feishu context through dsh-im's bounded, authenticated text history. */
export const feishuImThreadContext: ThreadContext<FeishuConfig> = {
  messageId: trigger => String(trigger.meta.messageId ?? ''),
  async read(_commands, trigger, part, cursor, config) {
    // A Trigger recorded before the handoff retained no reply route, so dsh-im cannot read any of its context.
    if (!trigger.channel?.address.actorId) return empty('unavailable')
    const im = dshIm()
    if (!im) throw new Error('dsh-im is not mounted')
    const botId = typeof trigger.meta.botId === 'string' ? trigger.meta.botId : config.botId
    if (!botId) throw new Error('Choose an IM Feishu bot first')
    const bot = await botFor(im, botId)
    const route = routeOf(trigger.channel?.address ?? {})
    if (part === 'root' || part === 'parent' || part === 'message') {
      const id = part === 'root' ? route.rootId : part === 'parent' ? route.parentId : route.messageId
      if (!id) return empty(`no_${part}`)
      const found = await readMessage(im, botId, bot, route, id)
      // A recalled message reports `deleted` and a message with no body `unavailable`, so a reader does not mistake
      // either for an empty conversation.
      if (found.status !== 'available') return empty(found.status)
      const message = messageView(found.message)
      return { messages: [message], body: { status: 'available', message }, status: 'available' }
    }
    let page: DshImHistory
    try {
      // A topic is read oldest-first through its own history, so the message that started it is on the first page — the
      // anchor an assessment window begins from. An older dsh-im has only the newest-first topic page, and the chat
      // around a message is always the neighbouring window.
      // A context window is the conversation as the reader saw it: the Source's own answers stay in it, and a recalled
      // message keeps its place as a placeholder rather than disappearing from the window.
      if (part === 'thread' && route.threadId && im.threadHistoryChecked) {
        page = await im.threadHistoryChecked(botId, { chatId: route.conversationId, threadId: route.threadId,
          limit: config.readPageSize, includeBots: true, includeSelf: true, includeDeleted: true,
          ...cursor ? { cursor } : {} },
          { expectedFingerprint: bot.fingerprint, signal: AbortSignal.timeout(30_000) })
      } else {
        const scope: 'nearby' | 'thread' = part === 'thread' && route.threadId ? 'thread' : 'nearby'
        page = await im.historyChecked(botId, route, {
          scope, limit: config.readPageSize, includeBots: true, includeDeleted: true, ...cursor ? { cursor } : {},
          // `around` walks back through older messages, a provider page per call, until dsh-im's 500-record side limit;
          // an assessment window asks for the nearest five so the Trigger stays at the centre of a bounded read.
          ...scope === 'nearby' ? { beforeCount: part === 'around' ? 500 : 5, afterCount: 5 } : {},
        }, { expectedFingerprint: bot.fingerprint, signal: AbortSignal.timeout(30_000) })
      }
    } catch (error) {
      const code = (error as { code?: string }).code
      if (code === 'account-changed') cachedBots.delete(botId)
      // A neighbouring window names the Trigger's own message, so dsh-im refusing its route means that message was
      // recalled or no longer resolves: the window cannot be read, which is an answer rather than a failure.
      if (code === 'stale-route') return empty('unavailable')
      throw error
    }
    // A `thread` read of a message Feishu placed in no Topic is the chat around it, as the chat container holds no
    // replies; the status says so, so an assessment does not read the window as the whole conversation.
    const status = part === 'thread' && !route.threadId ? 'chat_neighbours' : 'available'
    return { messages: page.events.map(eventView), next: page.nextCursor, body: pageBody(status, page), status }
  },
  images: text => admissionImageKeys(text),
  image: (agent, _commands, trigger, message, key, _stateDir, signal) => readFeishuImImage(agent, trigger, message, key, signal),
  files: text => admissionFileKeys(text),
  file: (agent, _commands, trigger, message, key, _stateDir, signal) => readFeishuImFile(agent, trigger, message, key, signal),
}

/**
 * Sends one queued reply through dsh-im's checked original-message route.
 *
 * A Trigger recorded before the handoff retained no route, so its reply can never be delivered: it settles as `gone`
 * instead of retrying against a route dsh-im cannot resolve.
 */
export async function sendFeishuIm(_host: Pick<SourceContext, 'commands'>, message: OutboundMessage): Promise<'sent' | 'gone'> {
  const config = currentConfig
  if (!message.channel.address.actorId) return 'gone'
  const im = dshIm()
  const botId = message.channel.address.botId || config?.botId || ''
  if (!im || !botId) throw new Error('dsh-im is not ready for Feishu replies')
  const bot = await botFor(im, botId)
  try {
    await im.replyChecked(botId, routeOf(message.channel.address), checkedImText(message.text),
      { expectedFingerprint: bot.fingerprint, signal: AbortSignal.timeout(30_000), uuid: message.id,
        format: config?.replyFormat ?? 'text', replyInThread: true })
    return 'sent'
  } catch (error) {
    // `reply-result-unknown` is retryable: the same receipt id is sent as Feishu's `uuid`, so a retry after an
    // ambiguous result is deduplicated instead of producing a second reply.
    if ((error as { code?: string }).code === 'stale-route') return 'gone'
    if ((error as { code?: string }).code === 'account-changed') cachedBots.delete(botId)
    throw error
  }
}
/** Publishes the chat name and chat link on each Thread a Trigger opened, so the panel needs no extra read. */
function describeThreads(full: SourceContext | undefined, event: DshImEvent, trigger: Trigger): void {
  if (!full?.threads?.describe) return
  const labels = full.state.get(KV.sources.labels(SOURCE)) ?? {}
  const chat = event.conversation.kind === 'dm'
    ? { value: { zh: '私聊', en: 'Direct message' } }
    : { value: labels[event.conversation.id] ?? event.conversation.id }
  const url = feishuChatLink(cachedBots.get(event.botId)?.brand ?? 'feishu', event.conversation.id)
  for (const ref of trigger.threads) full.threads.describe(threadKey(ref), { url, facts: { chat } })
}
const feishuLink = (address: Record<string, string>) => ({
  url: feishuChatLink(cachedBots.get(address.botId ?? '')?.brand ?? 'feishu', address.chatId ?? ''),
  label: { zh: '飞书消息', en: 'Feishu message' },
  ...address.messageId ? { triggerId: key(SOURCE, address.messageId) } : {},
})

export const feishuImKind: SourceKind<FeishuConfig> = {
  kind: SOURCE,
  title: { zh: '飞书', en: 'Feishu' },
  description: { zh: '接收 dsh-im 飞书机器人的文本消息；在 dsh-im 里打开“交给 Superagent”后生效。', en: 'Receives text from a dsh-im Feishu bot after its Hand to Superagent switch is on.' },
  schema: FeishuConfigSchema,
  fields: [
    { key: 'botId', type: 'text', choose: { zh: '选择 IM 飞书机器人', en: 'Choose an IM Feishu bot' },
      label: { zh: 'IM 飞书机器人', en: 'IM Feishu bot' },
      hint: { zh: '在 dsh-im 里已经配置好的机器人。它的设置页打开“交给 Superagent”后，这个来源才会接管消息。', en: 'A bot already configured in dsh-im. This Source takes its messages only after Hand to Superagent is on in that bot\'s settings.' } },
    { key: 'chats', type: 'rows', label: { zh: '接收的群', en: 'Chats' },
      hint: { zh: '“仅 @”只接收 @ 机器人的消息和已有工单的线程；“全部消息”也接收其余消息，需要 dsh-im 机器人有读取全部消息的权限。', en: '"@ only" receives messages that mention the bot and Threads that have Tickets; "All" also receives the rest and needs the dsh-im bot permission for all messages.' },
      columns: [
        { key: 'chatId', type: 'text', label: { zh: '群', en: 'Chat' }, pattern: 'oc_[a-zA-Z0-9]+', choose: { zh: '选择机器人已加入的群', en: 'Choose a chat the bot has joined' }, refresh: { zh: '刷新群列表', en: 'Refresh chats' } },
        { key: 'listen', type: 'select', label: { zh: '接收', en: 'Receive' }, options: [{ value: 'mentions', label: { zh: '仅 @', en: '@ only' } }, { value: 'all', label: { zh: '全部消息', en: 'All' } }] },
      ] },
    { key: 'otherChats', type: 'select', label: { zh: '其他群', en: 'Other chats' }, options: [{ value: 'none', label: { zh: '不接收', en: 'Not received' } }, { value: 'mentions', label: { zh: '仅 @', en: '@ only' } }],
      hint: { zh: '机器人已加入、但没列在上面的群。“仅 @”接收那里 @ 机器人的消息；谁的消息能发起工作看策略里的准入。', en: 'Chats the bot has joined that are not listed above. "@ only" receives messages there that mention the bot; whose messages may originate work is the Policy\'s admission.' } },
    { key: 'directMessages', type: 'switch', label: { zh: '接收私聊', en: 'Direct messages' } },
    { key: 'readPageSize', type: 'number', advanced: true, min: 1, max: PAGE_LIMIT, label: { zh: '每页消息数', en: 'Messages per page' }, hint: { zh: '智能体读取线程和群历史时，每页的消息数，最多 50 条（dsh-im 单页上限，也是飞书的上限）；默认 20。', en: 'Messages per page when agents read Threads and chat history, at most 50 (both the dsh-im and the Feishu page limit); the default is 20.' } },
    { key: 'linkTimeoutMs', type: 'number', advanced: true, min: 1, max: 90_000, label: { zh: '原消息链接的查询时限 / 毫秒', en: 'Original message link time limit / ms' },
      hint: { zh: '查询原消息链接最多等待的时间；超时后智能体改为直接读取原消息。', en: 'How long to wait for an original message\'s link; after that, agents read the message itself.' } },
    { key: 'imageGroupWindowMs', type: 'number', advanced: true, min: 0, max: 10 * 60_000,
      label: { zh: '连续图片合并时限 / 毫秒', en: 'Consecutive image grouping window / ms' },
      hint: { zh: '同一人连续发的独立图片在这个间隔内会进入同一个会话；中间发别的消息会断开。默认 30 秒，设为 0 表示不合并。', en: 'Standalone images from one sender within this gap join one Thread; another message from that sender breaks the run. Default 30 seconds; 0 disables grouping.' } },
    { key: 'replyFormat', type: 'select', advanced: true,
      label: { zh: '回复格式', en: 'Reply format' },
      options: [{ value: 'text', label: { zh: '纯文本', en: 'Plain text' } }, { value: 'markdown', label: { zh: 'Markdown 卡片', en: 'Markdown card' } }],
      hint: { zh: '纯文本在所有飞书客户端都能显示；Markdown 卡片在旧客户端会显示为升级提示。', en: 'Plain text renders in every Feishu client; older clients show an upgrade prompt instead of a Markdown card.' } },
  ],
  health: ['feishu', 'history'],
  scope({ meta }, config) {
    if (meta.direct === true) return config.directMessages ? { listened: true, observed: false, row: 'direct' } : { listened: false, reason: 'direct_messages_not_allowed' }
    const chat = config.chats.find(item => item.chatId === meta.chatId)
    if (chat) return { listened: true, observed: chat.listen === 'all', row: chat.chatId }
    return config.otherChats === 'mentions' ? { listened: true, observed: false, row: 'other' } : { listened: false, reason: 'chat_not_allowed' }
  },
  channel: {
    allowed: (address, config) =>
      feishuImKind.scope!({ meta: { chatId: address.chatId ?? '', direct: address.direct === 'true' } }, config).listened,
    send: sendFeishuIm, link: feishuLink,
  },
  threadContext: feishuImThreadContext,
  repliesTo: imRepliesTo,
  find: query => ({ threads: [], terms: [...new Set(query.match(/om_[A-Za-z0-9_-]+/g) ?? [])] }),
  policy: {
    unnamed: { person: { zh: '飞书用户', en: 'Feishu user' }, bot: { zh: '飞书机器人', en: 'Feishu bot' } },
    schema: z.object({
      allowed: z.array(z.object({ id: z.string().regex(/^ou_[a-zA-Z0-9]+$/), name: z.string().trim().max(100).optional() }).strict())
        .refine(users => new Set(users.map(user => user.id)).size === users.length, 'Duplicate open_ids').default([]),
      syncChat: z.string().regex(/^(oc_[a-zA-Z0-9]+)?$/).default(''),
      bots: z.array(z.object({ id: z.string().regex(/^(cli|ou)_[a-zA-Z0-9]+$/), name: z.string().trim().max(100).optional() }).strict())
        .refine(bots => new Set(bots.map(bot => bot.id)).size === bots.length, 'Duplicate bot ids').optional(),
      /** Owner open_ids already taken into the list once; an id stays here after a person removes it, so it never rejoins. */
      adoptedOwners: z.array(z.string().regex(/^ou_[a-zA-Z0-9]+$/))
        .refine(ids => new Set(ids).size === ids.length, 'Duplicate owner ids').optional(),
    }).strict(),
    fields: [
      { key: 'allowed', type: 'rows', label: { zh: '能发起工作的飞书用户', en: 'Feishu users who may originate work' },
        hint: { zh: '所选机器人的主人在首次同步时加入；从名单里删掉的主人不会再自动加回，之后机器人新增的主人仍会在同步时加入。', en: 'The chosen bot\'s owners join at their first sync; an owner removed from this list never rejoins automatically, while owners added to the bot later still join.' },
        columns: [{ key: 'id', type: 'text', label: { zh: 'open_id', en: 'open_id' }, pattern: 'ou_[a-zA-Z0-9]+' }, { key: 'name', type: 'text', label: { zh: '名字', en: 'Name' }, optional: true }] },
      { key: 'syncChat', type: 'text', pattern: '(oc_[a-zA-Z0-9]+)?', label: { zh: '同步来源群', en: 'Sync chat' }, choose: { zh: '不同步', en: 'Do not sync' },
        hint: { zh: '设置后，名单由这个群的成员加上机器人的主人共同决定：新成员加入，离开的人移除，名字取群里的名字；启动时和点同步时进行。', en: 'When set, the list is this chat\'s members together with the bot\'s owners: new members join, people who left are removed, and names follow the chat. It runs at startup and on Sync.' } },
      { key: 'bots', type: 'rows', label: { zh: '消息可以成为候选的机器人', en: 'Bots whose messages may become candidates' },
        hint: { zh: '名单里的机器人在接收的群里发的消息成为推断的候选，交给评估；它们不能发起明确的请求，也不能停止工单。', en: 'Messages of a bot on this list, in chats the Source receives, become inferred candidates for an assessment; they never make an explicit request or stop a ticket.' },
        columns: [{ key: 'id', type: 'text', label: { zh: 'App ID 或 open_id', en: 'App ID or open_id' }, pattern: '(cli|ou)_[a-zA-Z0-9]+' },
          { key: 'name', type: 'text', label: { zh: '名字', en: 'Name' }, optional: true }] },
    ],
    explicit: { zh: '名单内的人 @ 机器人或私聊机器人，总是明确的请求，不需要配置。', en: 'Someone on the list who mentions the bot or messages it directly always makes an explicit request; that needs no setting.' },
    rows(stored) {
      const config = FeishuConfigSchema.parse(stored)
      const mentions = { zh: '仅 @', en: '@ only' }
      return [
        ...config.chats.map(chat => ({ id: chat.chatId, label: chat.name || chat.chatId, note: chat.listen === 'all' ? { zh: '全部消息', en: 'All' } : mentions,
          cells: { listedUnaddressed: chat.listen === 'all', unlistedAddressed: true, unlistedUnaddressed: chat.listen === 'all' } })),
        { id: 'other', label: { zh: '其他群', en: 'Other chats' }, note: config.otherChats === 'mentions' ? mentions : { zh: '不接收', en: 'Not received' },
          cells: { listedUnaddressed: false, unlistedAddressed: config.otherChats === 'mentions', unlistedUnaddressed: false } },
        { id: 'direct', label: { zh: '私聊', en: 'Direct messages' }, note: config.directMessages ? { zh: '接收', en: 'Received' } : { zh: '不接收', en: 'Not received' },
          cells: { listedUnaddressed: false, unlistedAddressed: config.directMessages, unlistedUnaddressed: false } },
      ]
    },
    sync: {
      label: { zh: '立即同步', en: 'Sync now' },
      // A bound bot always has owners to adopt; a sync chat also refreshes the people in that chat.
      ready: (part, config) => !!part.syncChat || !!config.botId,
      async run(host, part, signal) {
        const im = dshIm()
        const botId = host.sources.instance<FeishuConfig>(SOURCE)?.config.botId
        if (!im) throw new Error('dsh-im is not mounted, so the handoff bot\'s owners cannot be read')
        if (!botId) throw new Error('Choose an IM Feishu bot first')
        // The handoff status is a local read; the account is verified only when a chat's members must be read.
        const status = im.inboundStatus ? await im.inboundStatus(botId) : undefined
        let described: DshImBotDescription | undefined
        let allowed = part.allowed
        if (part.syncChat) {
          if (!im.chatMembersChecked) throw new Error('This dsh-im does not expose Feishu chat members')
          described = await im.describeBot(botId)
          const members = await im.chatMembersChecked(botId, { chatId: String(part.syncChat) },
            { expectedFingerprint: described.account.fingerprint, signal: signal ?? AbortSignal.timeout(30_000) })
          const users = new Map(members.users.map(user => [user.id, user.name ?? '']))
          const known = new Set(allowed.map(entry => entry.id))
          allowed = [
            ...allowed.filter(entry => users.has(entry.id)).map(entry => ({ ...entry, name: users.get(entry.id) || entry.name })),
            ...members.users.filter(user => !known.has(user.id)).map(user => ({ id: user.id, name: user.name ?? '' })),
          ]
        }
        // The people who turned the handoff on in dsh-im already authorized this bot's messages, so the Source takes each
        // into its allowed senders once instead of asking for the same identities again: without a sync chat the list is a
        // person's to edit, so an owner removed from it never rejoins, while an owner added to the bot later still joins at
        // the next sync. With a sync chat the roster governs, and the owners always stand beside its members.
        const owners = (status?.ownerOpenIds ?? (described ??= await im.describeBot(botId)).ownerOpenIds ?? [])
          .filter(id => /^ou_[a-zA-Z0-9]+$/.test(id))
        // The kind interface types a Policy part generically; `policyPart` parses `adoptedOwners` through the schema above.
        const seen: readonly string[] = Array.isArray(part.adoptedOwners) ? part.adoptedOwners : []
        const adoptedOwners = [...new Set([...seen, ...owners])]
        const present = new Set(allowed.map(entry => entry.id))
        const joining = (part.syncChat ? owners : owners.filter(id => !seen.includes(id)))
          .filter(id => !present.has(id))
        return { ...part, allowed: [...allowed, ...joining.map(id => ({ id }))],
          ...adoptedOwners.length ? { adoptedOwners } : {} }
      },
    },
  },
  environment: {
    variables: [
      { key: 'DSH_SUPERAGENT_FEISHU_BOT', description: { zh: 'dsh-im 飞书机器人；回复由 dsh-im 发送', en: 'The dsh-im Feishu bot; dsh-im sends the replies' } },
      { key: 'DSH_SUPERAGENT_FEISHU_CHAT', description: { zh: '接下工单的飞书群 chat_id；工单不是从飞书来的时为空', en: 'chat_id of the Feishu chat that started the ticket; empty when the ticket did not start on Feishu' } },
    ],
    values: ({ config, trigger }) => {
      const botId = trigger?.source === SOURCE && typeof trigger.meta.botId === 'string' ? trigger.meta.botId : config.botId
      return {
        // The bot's name reads better in prompts; the id remains the fallback before its account is read.
        DSH_SUPERAGENT_FEISHU_BOT: cachedBots.get(botId)?.name || botId,
        DSH_SUPERAGENT_FEISHU_CHAT: trigger?.source === SOURCE ? String(trigger.meta.chatId ?? '') : '',
      }
    },
  },
  facts: ({ config, labels }): Record<string, Localized | string> => {
    const botId = typeof config.botId === 'string' ? config.botId : ''
    const name = botId ? labels[botId] : undefined
    return name ? { botId: { zh: `当前机器人 ${name}`, en: `Current bot ${name}` } } : {}
  },
  async refreshLabels(host) {
    const im = dshIm()
    if (!im) return {}
    const state = host.context(feishuImKind).state
    const labels: Record<string, string> = { ...(state.get(KV.sources.labels(SOURCE)) ?? {}) }
    try {
      for (const bot of (await im.listBots()).filter(bot => bot.channel === 'feishu')) {
        try { const described = await im.describeBot(bot.botId); labels[bot.botId] = described.account.name || bot.botId }
        catch { labels[bot.botId] = bot.botId }
      }
    } catch { /* The bot list is a display aid; the Source still shows the saved id. */ }
    const config = host.sources.instance<FeishuConfig>(SOURCE)?.config
    if (config?.botId) {
      // Every chat the bot joined, so the picker offers more than the chats dsh-im already delivers to.
      if (im.chatListChecked) {
        try {
          const described = await im.describeBot(config.botId)
          const listed = await im.chatListChecked(config.botId, { expectedFingerprint: described.account.fingerprint,
            signal: AbortSignal.timeout(30_000) })
          for (const chat of listed.chats) if (chat.name) labels[chat.chatId] = chat.name
        } catch { /* A read needs the handoff; the delivery targets below still name chats. */ }
      }
      try {
        for (const target of await im.listTargets(config.botId)) {
          const chatId = target.route?.chatId
          // A target without a name still makes its chat selectable, but never replaces a name already read.
          if (target.kind === 'group' && chatId) labels[chatId] = target.name || labels[chatId] || chatId
        }
      } catch { /* Targets are a display aid. */ }
    }
    state.set(KV.sources.labels(SOURCE), labels)
    return labels
  },
}

/** Returns the Feishu Source's settings, falling back to defaults while the plugin is disabled. */
export const feishuSettings = (sources: SourceRegistry): FeishuConfig =>
  sources.instance<FeishuConfig>(SOURCE)?.config ?? FeishuConfigSchema.parse({})

/** The subset of `SourceContext` the handoff watcher uses; tests supply it directly. */
export interface FeishuWatchContext {
  readonly ready: Promise<void>
  config(kind: string): FeishuConfig | undefined
  configured(): boolean
  receive(trigger: Trigger): unknown
  report(entry: string, health: Health): void
}
/** Watches dsh-im's handoff switch and owns the exclusive consumer while it is on; `full` enables backfill and polling. */
export async function watchFeishuIm(ctx: FeishuWatchContext, serviceOf: () => DshImService | undefined, signal: AbortSignal,
  full?: SourceContext): Promise<void> {
  await ctx.ready
  let release: (() => void) | undefined
  let controller: AbortController | undefined
  let backfill: AbortController | undefined
  let backfillRun: Promise<void> | undefined
  let botId = ''
  let botName = ''
  // A failing account or consumer read backs off instead of polling the network every couple of seconds.
  let retry: number | undefined
  // When the current attempt started, so only an attempt that ran for a minute resets the backoff.
  let runningSince = Date.now()
  // A message whose handling failed is lost: keep it visible instead of letting the next ready report hide it.
  let eventFailure: { at: number; detail: string } | undefined
  const listening = (name: string): void => {
    if (eventFailure && Date.now() - eventFailure.at < EVENT_FAILURE_MS) {
      ctx.report('feishu', { state: 'error', detail: eventFailure.detail, at: new Date(eventFailure.at).toISOString() })
      return
    }
    eventFailure = undefined
    ctx.report('feishu', { state: 'ready', detail: `Listening for ${name}`, at: new Date().toISOString() })
  }
  const stop = (): void => {
    controller?.abort(); backfill?.abort(); release?.()
    controller = undefined; backfill = undefined; release = undefined; backfillRun = undefined
  }
  try {
    while (!signal.aborted) {
      const im = serviceOf()
      setDshIm(im)
      const config = ctx.config(SOURCE)
      currentConfig = config
      if (!im) {
        stop(); ctx.report('feishu', health('paused', 'imMissing'))
        await delay(POLL_MS, undefined, { signal }).catch(() => {})
        continue
      }
      if (!config) {
        stop(); ctx.report('feishu', health('paused', 'sourceOff'))
        await delay(POLL_MS, undefined, { signal }).catch(() => {})
        continue
      }
      if (!config.botId) {
        stop(); ctx.report('feishu', health('paused', 'imBotUnset'))
        await delay(POLL_MS, undefined, { signal }).catch(() => {})
        continue
      }
      if (botId !== config.botId) { stop(); botId = config.botId; botName = ''; eventFailure = undefined; cachedBots.clear() }
      runningSince = Date.now()
      try {
        // `inboundStatus` is a cheap local read; `describeBot` verifies the account over the network, so only registration pays for it.
        const status = im.inboundStatus ? await im.inboundStatus(config.botId) : await im.describeBot(config.botId)
        if (!status.superagent) {
          stop(); ctx.report('feishu', health('paused', 'imHandoffOff'))
        } else {
          // dsh-im can release the consumer without aborting our lease (switch off, restart, or a replacement runtime).
          if (release && !status.superagentActive) stop()
          if (!release) {
            if (status.superagentActive) {
              ctx.report('feishu', health('error', 'imConsumerTaken'))
            } else {
              const bot = await im.describeBot(config.botId)
              const cached = { botId: config.botId, fingerprint: bot.account.fingerprint, name: bot.account.name || config.botId,
                brand: bot.domain === 'lark' ? 'lark' as const : 'feishu' as const }
              cachedBots.set(config.botId, cached)
              botName = cached.name
              // The panel names the bot from the label map; store the name the account read returned so it needs no manual refresh.
              if (full) {
                const labels = full.state.get(KV.sources.labels(SOURCE)) ?? {}
                if (labels[config.botId] !== botName) full.state.set(KV.sources.labels(SOURCE), { ...labels, [config.botId]: botName })
              }
              controller = new AbortController()
              const lease = AbortSignal.any([signal, controller.signal])
              release = await im.consumeInbound(config.botId, {
                expectedFingerprint: bot.account.fingerprint, signal: lease, superagent: true, includeBots: true,
                onEvent: async (event: DshImEvent) => {
                  const current = ctx.config(SOURCE)
                  if (current && ctx.configured()) {
                    // Consecutive standalone images join one Thread; the reply route stays exactly as dsh-im reported it.
                    let grouped: string | undefined
                    if (full) {
                      endImageGroup(full.state, event)
                      const windowMs = feishuImConfig(current).imageGroupWindowMs
                      if (windowMs > 0) grouped = imageGroupRoot(full.state, event, windowMs)
                    }
                    const trigger = imTrigger(event, grouped ?? event.reply.rootId)
                    try {
                      // A person's exact design-handoff reply merges the design artifacts or imports the landed
                      // manifest; the host answers it on this Thread and it never becomes assessment work. A message
                      // that is not that requester's command for a waiting handoff stays ordinary.
                      const command = full && event.actor.kind === 'user' ? designHandoffCommand(event) : undefined
                      const handled = command && full ? await full.designHandoff(trigger, command) : undefined
                      // A person's `/stop` is a control message: it ends this Thread's work instead of becoming
                      // assessment work, and the Source answers it so the person sees what happened. A sender the Policy
                      // does not admit on this Thread falls through and is handled like any other message.
                      const stopped = full && isStopCommand(event) ? await full.tickets.stopOnThread(trigger) : undefined
                      if (full && handled) {
                        if (trigger.channel)
                          full.notify({ id: key('reply', trigger.id), channel: trigger.channel, text: handled.text, kind: 'reply' })
                      } else if (full && stopped) {
                        if (trigger.channel)
                          full.notify({ id: key('reply', trigger.id), channel: trigger.channel, text: stoppedText(stopped), kind: 'reply' })
                      } else {
                        await ctx.receive(trigger)
                        describeThreads(full, event, trigger)
                      }
                    } catch (error) {
                      // dsh-im only logs the rejection, so the Source reports it too instead of letting the next ready report hide it.
                      eventFailure = { at: Date.now(), detail: `Handling ${trigger.id} failed: ${(error instanceof Error ? error.message : String(error)).slice(0, 300)}` }
                      ctx.report('feishu', { state: 'error', detail: eventFailure.detail, at: new Date(eventFailure.at).toISOString() })
                      throw error
                    }
                    eventFailure = undefined
                  }
                  if (full && event.conversation.kind === 'dm') {
                    const chats = full.state.get(KV.feishu.chats) ?? {}
                    if (chats[event.conversation.id] !== true)
                      full.state.set(KV.feishu.chats, { ...chats, [event.conversation.id]: true })
                  }
                  return { accepted: true }
                },
              })
              if (full) {
                backfill = new AbortController()
                const signal = AbortSignal.any([lease, backfill.signal])
                backfillRun = runFeishuImBackfill({ ctx: full, im, botId: config.botId, fingerprint: bot.account.fingerprint,
                  config: () => ctx.config(SOURCE), toTrigger: imTrigger,
                  describe: (event, trigger) => describeThreads(full, event, trigger),
                  report: (entry, health) => ctx.report(entry, health), signal })
                backfillRun.catch(error => {
                  if (!signal.aborted) ctx.report('history', { state: 'error', detail: String(error) })
                })
              }
              listening(botName)
            }
          } else {
            listening(botName || config.botId)
          }
        }
        retry = undefined
      } catch (error) {
        if ((error as { code?: string }).code === 'account-changed') cachedBots.clear()
        stop()
        ctx.report('feishu', { state: 'error', detail: String(error) })
        retry = consumerRetry(retry, Date.now() - runningSince)
      }
      await delay(retry ?? POLL_MS, undefined, { signal }).catch(() => {})
    }
  } finally {
    const running = backfillRun
    stop()
    await running?.catch(() => {})
    setDshIm(undefined)
    currentConfig = undefined
    cachedBots.clear()
  }
}

export const name = 'dsh-superagent-feishu'
export const inject = ['orchestrator']
export function apply(ctx: Context): void {
  setDshIm(dshImOf(ctx))
  ctx.effect(() => ctx.orchestrator.sources.register(feishuImKind), 'feishu: source kind')
  ctx.effect(() => {
    const controller = new AbortController()
    const full = sourceContext(ctx.orchestrator, feishuImKind)
    const running = watchFeishuIm(full, () => dshImOf(ctx), controller.signal, full)
    return async () => { controller.abort(); await running }
  })
}
