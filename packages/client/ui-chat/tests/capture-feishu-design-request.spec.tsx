// @vitest-environment jsdom
/** Writes production-component render captures for the Feishu 设计： request before/after evidence. */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { it } from 'vitest'
import { render } from '@testing-library/react'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots/client'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import type { ChatConversationViewNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { ChatNodeViewProps, UserContentInput } from '../src/client/contract/slots.ts'
import type { ContextMessageNode } from '../src/client/contract/snapshot.ts'
import { ContextInjectionRow } from '../src/client/chat/ContextInjectionRow.tsx'
import { UserMessageNodeView } from '../src/client/chat/MessageItem.tsx'
import { contextForm, contextProducer } from '../src/client/conversation-nodes/event-projection.ts'
import { zh } from '../src/client/locale.ts'
import { createUserContentFixture } from './user-content-component-fixture.tsx'
import { unusedImageLoader } from './reasoning-component-fixture.tsx'

const t = makeTranslate(zh, commonZh)
/**
 * The request the person sent in Feishu, and the receipt the host answered it with. The baseline host delivered only the
 * receipt as an injected notice; the changed host delivers the person's own words as a source-labelled relay that still
 * carries the receipt for the model.
 */
const REQUEST = '设计：https://github.com/img2threejs/img2threejs 将这个项目合并进这个项目，像原生的一样，之后使用，不用再clone了'
const receipt = JSON.stringify({ design_ticket: { ticket_id: 'f102f1978f66550fb7bfe50d12dca73a',
  title: REQUEST.replace(/^设计：/, ''), state: 'working/queued', strength: 'explicit',
  design: { opened_at: '2026-12-04T04:48:05.807Z', phase: 'interviewing' }, read: 'ticket/f102f1978f66550fb7bfe50d12dca73a' },
read: 'ticket/f102f1978f66550fb7bfe50d12dca73a', note: 'The host opened this design Ticket from the person\'s 设计： request.' })
/** Baseline source: the receipt as an injected notice, which is what the Web chat had to show. */
const noticeSource = { kind: 'dsh-superagent', form: 'notice', summary: 'Design Ticket f102f1978f66550fb7bfe50d12dca73a opened' }
/** Changed source: the person's message as a source-labelled relay, with the receipt kept as the model-facing body. */
const relaySource = { kind: 'dsh-superagent', form: 'relay', origin: 'feishu', summary: REQUEST }

function cssFor(root: HTMLElement, ...sheets: string[]): string {
  const used = new Set<string>()
  root.querySelectorAll('*').forEach((el) => { el.classList.forEach((name) => { used.add(name) }) })
  return sheets.flatMap((path) => {
    const body = readFileSync(resolve(process.cwd(), path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const rules = [...body.matchAll(/([.#][^{}]+?)\s*\{([^}]*)\}/g)].map(match => ({ selector: match[1]!.trim(), body: match[2]!.trim() }))
    return rules.filter(rule => rule.selector.startsWith('.')).map((rule) => {
      const key = rule.selector.slice(1).split(/[\s,:\[]/)[0]!
      const hashed = [...used].find(name => name.startsWith(`_${key}_`))
      return hashed ? rule.selector.replace(`.${key}`, `.${hashed}`) + ` { ${rule.body} }` : ''
    })
  }).filter(Boolean).join('\n')
}

function page(title: string, css: string, body: string): string {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${title}</title>
<style>:root{--dsw-alias-border-l1:#ddd;--dsw-alias-label-dimmed:#f1f1f1;--dsw-alias-label-primary:#222;--dsw-alias-label-tertiary:#777;--dsw-radius-sm:4px;--dsw-radius-md:6px;--dsw-alias-markdown-code-block:#f5f5f5;--ds-font-family-code:ui-monospace,monospace}
html,body{margin:0;background:#fff;color:#222;font-family:system-ui,"PingFang SC",sans-serif}
.chat{width:720px;padding:28px;box-sizing:border-box}
[data-message-bubble]{max-width:525px;padding:10px 14px;border-radius:12px;background:#e8f0fe}
._root_98397e{font-size:13px}
[data-clock]{display:flex;align-items:center;gap:6px;color:var(--dsw-alias-label-tertiary);font-size:11px}
[data-clock] button{width:16px;height:16px;padding:0;border:0;background:none;color:inherit;cursor:pointer}
${css}
</style></head><body><div class="chat">${body}</div></body></html>`
    .split('\n').map(line => line.trimEnd()).join('\n')
}

it('writes the before/after production captures', () => {
  const beforeView = render(<ContextInjectionRow content={[{ type: 'text', text: receipt }] as ContextMessageNode['content']}
    source={noticeSource} producer={contextProducer(noticeSource)} form={contextForm(noticeSource)} t={t} />)
  writeFileSync(resolve(process.cwd(), 'evidence/feishu-design-request/capture-before.html'),
    page('Feishu design request before', cssFor(beforeView.container,
      'packages/client/ui-chat/src/client/chat/ContextInjectionRow.module.css'), beforeView.container.innerHTML))
  beforeView.unmount()

  const relay = {
    key: 'fixture:relay', id: '9', kind: 'user', target: 'chat', anchorSeq: 9,
    location: { kind: 'session' }, visibility: 'visible',
    data: { kind: 'user', seq: 9, time: Date.parse('2026-12-04T04:48:02.000Z'), content: [{ type: 'text', text: REQUEST }] as never,
      source: relaySource, origin: 'feishu', relayRaw: receipt },
  } as ChatConversationViewNode
  const renderUserContent = createUserContentFixture()
  const renderFactorySlot: ChatNodeViewProps['renderFactorySlot'] = (name, input) => {
    if (name !== 'conversation.chat.user.content') throw new Error(`Unexpected Chat Factory: ${name}`)
    return renderUserContent(input as UserContentInput, () => null, t)
  }
  const slots = {
    renderSlot: () => null,
    renderSlotChain: (_key: string, _owner: unknown, opts?: { fallback?: null }) => opts?.fallback ?? null,
    SessionProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  } as unknown as PropsRenderSlots<'conversation.chat.user.before'>
  const afterView = render(<UserMessageNodeView {...{ node: relay, t, loadImage: unusedImageLoader, renderFactorySlot } as ChatNodeViewProps<'user'>}
    {...slots} renderSlot={() => null} renderSlotChain={() => null} />)
  writeFileSync(resolve(process.cwd(), 'evidence/feishu-design-request/capture-after.html'),
    page('Feishu design request after', cssFor(afterView.container,
      'packages/client/ui-chat/src/client/chat/MessageIconActions.module.css',
      'packages/client/ui-chat/src/client/chat/MessageItem.module.css'), afterView.container.innerHTML))
  afterView.unmount()
})
