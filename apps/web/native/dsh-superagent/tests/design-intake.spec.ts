import { afterEach, describe, expect, it } from 'vitest'
import type { Ticket } from '../src/core/index.ts'
import { ticketDetail } from '../src/app/views/tickets.ts'
import { feishu, loadDesignPhases, startRuntime, type Host } from './fixtures/host.ts'

let host: Host | undefined
afterEach(async () => { await host?.stop(); host = undefined })

/** Waits for a value a background listener records, then returns it. */
async function waitFor<T>(read: () => T | undefined, timeoutMs = 5000): Promise<T> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = read()
    if (value !== undefined) return value
    if (Date.now() > deadline) throw new Error('timed out waiting for design intake')
    await new Promise(resolve => setTimeout(resolve, 10))
  }
}

const designTickets = (h: Host): Ticket[] => h.runtime.store.tickets.list().filter(ticket => ticket.design !== undefined)

describe('design intake from the orchestration session', () => {
  it('opens a design Ticket for a typed 设计： message, without a candidate or an implementation Ticket', async () => {
    host = await startRuntime(undefined, { local: true })
    host.userMessage('设计：把搜索做成离线可用')
    const ticket = await waitFor(() => designTickets(host!).at(0))
    expect(ticket.title).toBe('把搜索做成离线可用')
    expect(ticket.request).toBeUndefined()
    expect(ticket.mandate).toMatchObject({ strength: 'explicit', basis: { via: 'design' } })
    expect(ticket.design).toEqual({ question: '把搜索做成离线可用', at: expect.any(String) })
    // The design Ticket has the ordinary worktree/assignment machinery, with a brief that forbids implementation.
    expect(ticket.execution?.name).toMatch(/^design-/)
    expect(ticket.execution?.assignment).toContain('design Ticket')
    expect(ticket.execution?.assignment).toContain('do not implement product code')
    // A linked repository is the design session's to read; the host clones it read-only, and the person must not have to.
    expect(ticket.execution?.assignment).toContain('clone it with orchestrator_design_clone')
    expect(ticket.execution?.assignment).toContain('Never ask')
    expect(ticket.execution?.assignment).toContain('the person to clone it for you')
    // The host decided it from the prefix: no candidate card was sent for the orchestrator to assess.
    expect(host.candidates()).toHaveLength(0)
    // The conversation was told what the host opened, so the model neither records the request again nor implements it.
    const injected = (sessionId: string) => host!.agents.get(sessionId)!.inject.mock.calls
      .map(([message]) => (message as { content: readonly { type: string; text?: string }[] }).content
        .flatMap(block => block.type === 'text' && block.text !== undefined ? [block.text] : []).join('\n'))
    // The receipt names the recorded request; the Ticket itself is what the Eval made of it a moment later.
    expect(await waitFor(() => injected(host!.runtime.masterId).find(text => text.includes('design_recorded')), 3000))
      .toContain('trigger')
    expect(injected(host!.runtime.masterId).some(text => text.includes('design_ticket'))).toBe(true)
  }, 20_000)

  it('opens a design Ticket for a message typed in a conversation forked from the main Session, and answers it there', async () => {
    host = await startRuntime(undefined, { local: true })
    const masterId = host.runtime.masterId
    // A fork of the main Session keeps the orchestrator hint the plugin recorded on it, so it is still an orchestration
    // conversation to a person, even though its Session id is its own.
    const forkId = 'session-forked-chat'
    host.agents.set(forkId, host.agents.get(masterId)!)
    host.controller.workspaceGroupOf.mockImplementation((session: { id?: string }) =>
      (session as { id?: string }).id === forkId ? { path: '/projects/super-agent', role: 'orchestrator' } : null)
    host.userMessage('设计：给面板加一个搜索快捷键', forkId)
    const ticket = await waitFor(() => designTickets(host!).at(0))
    expect(ticket.title).toBe('给面板加一个搜索快捷键')
    expect(host.candidates()).toHaveLength(0)
    // The receipt lands in the conversation the person wrote in, so they know a Ticket exists without watching the panel.
    const receipt = await waitFor(() => host!.lastInjected(forkId), 3000)
    expect(receipt).toContain('design_recorded')
  }, 20_000)

  it('ignores the prefix typed in a Session that carries no orchestration, such as a Ticket worker chat', async () => {
    host = await startRuntime(undefined, { local: true })
    host.controller.workspaceGroupOf.mockImplementation(() => ({ path: '/projects/super-agent', role: 'ticket' }))
    host.userMessage('设计：不该从工单会话开工单', 'worker-unknown')
    await new Promise(resolve => setTimeout(resolve, 100))
    expect(designTickets(host)).toHaveLength(0)
  })

  it('leaves ordinary messages and bug reports alone', async () => {
    host = await startRuntime(undefined, { local: true })
    host.userMessage('这个按钮点不动，修一下')
    host.userMessage('修完以后请设计：一个离线模式')
    // Give any listener a turn to act before asserting that nothing happened.
    await new Promise(resolve => setTimeout(resolve, 100))
    expect(host.runtime.store.tickets.list()).toHaveLength(0)
    expect(host.runtime.store.threads.active()).toHaveLength(0)
  })

  it('ignores the prefix in a message no person typed, such as a relay or a notice', async () => {
    host = await startRuntime(undefined, { local: true })
    host.ctx.emit('session/event', { id: host.runtime.masterId } as never, { type: 'user/message',
      data: { id: 'relay-1', role: 'user', content: [{ type: 'text', text: '设计：来自转发的消息' }],
        source: { kind: 'dsh-superagent', form: 'relay' } } } as never)
    await new Promise(resolve => setTimeout(resolve, 100))
    expect(designTickets(host)).toHaveLength(0)
  })

  it('abandons a design Ticket from the panel with its reason, keeps its work, and leaves it out of merge expectations', async () => {
    host = await startRuntime(undefined, { local: true })
    host.userMessage('设计：把搜索做成离线可用')
    const ticket = await waitFor(() => designTickets(host!).at(0))
    // The panel's stop action carries the person's abandonment reason.
    expect((await host.api('POST', `tickets/${ticket.id}/stop`, { reason: '算了，方向不对' })).status).toBe(200)
    const stopped = host.runtime.store.tickets.get(ticket.id)!
    expect(stopped.ended).toMatchObject({ by: 'human', outcome: 'stopped', reason: '算了，方向不对' })
    expect(stopped.discarded).toBeUndefined()
    expect(stopped.design?.abandoned).toMatchObject({ reason: '算了，方向不对' })
    // A design Ticket expects no merge, so the merge tool's waiting list does not include it.
    expect(host.runtime.pendingMerges().waiting.map(item => item.title)).not.toContain(ticket.title)
    // The panel marks it, says a person abandoned the design, and offers no reopen that would reuse half-finished work.
    const detail = ticketDetail({ store: host.runtime.store, sources: host.runtime.sources, links: host.runtime.links() }, ticket.id)!
    expect(detail.design?.abandoned).toMatchObject({ reason: '算了，方向不对' })
    expect(detail.request).toMatchObject({ text: '把搜索做成离线可用' })
    expect(detail.request).not.toHaveProperty('editedAt')
    expect(detail.actions.reopen).toBe(false)
  })

  it('recognizes the prefix in a Feishu message after a multi-word mention and keeps the other messages on the normal path', async () => {
    host = await startRuntime()
    host.runtime.receive(feishu('700', '@_user_1 设计：把导出做成离线可用', { mentions: [{ id: 'ou_bot', name: 'Some Bot' }] }))
    const ticket = await waitFor(() => designTickets(host!).at(0))
    expect(ticket.design?.question).toBe('把导出做成离线可用')
    expect(ticket.channels[0]?.source).toBe('feishu')
    // No candidate reached the orchestrator for the design message.
    expect(host.candidates()).toHaveLength(0)
    // A bug report stays an ordinary assessed message and opens no design Ticket.
    host.runtime.receive(feishu('701', '这个按钮点不动'))
    await host.runtime.idle()
    expect(host.candidates()).toHaveLength(1)
    expect(designTickets(host)).toHaveLength(1)
  })

  it('shows a Feishu design request in the conversation as the person\'s own message with its source label', async () => {
    host = await startRuntime()
    host.runtime.receive(feishu('702', '@_user_1 设计：把导出做成离线可用', { mentions: [{ id: 'ou_bot', name: 'Some Bot' }] }))
    await waitFor(() => designTickets(host!).at(0))
    await host.runtime.idle()
    // The person wrote this in Feishu, so the Web conversation renders their words rather than only the receipt JSON the
    // model reads: without the display text the row is an opaque injection and the message looks missing.
    const shown = host.agents.get(host.runtime.masterId)!.steer.mock.calls
      .map(([message]) => (message as { source: { kind?: string; form?: string; origin?: string; summary?: string } }).source)
      .filter(source => source.origin === 'feishu')
    expect(shown).toEqual([expect.objectContaining({ kind: 'dsh-superagent', form: 'relay', origin: 'feishu',
      summary: expect.stringContaining('把导出做成离线可用') })])
    // Its model-facing body still carries the Ticket receipt, so the orchestrator knows not to record or implement it twice.
    expect(host.relays(host.runtime.masterId)).toContainEqual(expect.objectContaining({ kind: 'design_request' }))
  })

  it('opens a new design Ticket for a later 设计： request instead of reusing an abandoned one', async () => {
    host = await startRuntime(undefined, { local: true })
    host.userMessage('设计：第一个方向')
    const first = await waitFor(() => designTickets(host!).at(0))
    await host.runTool(host.runtime.masterId, 'orchestrator_ticket_abandon', { ticket_id: first.id, reason: '算了' })
    host.userMessage('设计：第二个方向')
    const second = await waitFor(() => designTickets(host!).find(ticket => ticket.id !== first.id))
    expect(second.id).not.toBe(first.id)
    expect(second.design?.question).toBe('第二个方向')
    expect(second.design?.abandoned).toBeUndefined()
  })
})

describe('design session Q&A forwarding', () => {
  const designTicket = async (h: Host, question = '把搜索做成离线可用'): Promise<Ticket> => {
    h.userMessage(`设计：${question}`)
    const ticket = await waitFor(() => designTickets(h).at(0))
    // The design session is the Ticket's Executor Session: wait for its launch, which registers its tools and prompt.
    await waitFor(() => h.tools.get(`worker-${ticket.id}`)?.get('orchestrator_report'))
    await loadDesignPhases(h, ticket.id, 'interview')
    return ticket
  }
  /** The design session asks one question through the ordinary report path and waits. */
  const ask = async (h: Host, ticket: Ticket, question: string) => {
    const worker = `worker-${ticket.id}`
    return await h.runTool(worker, 'orchestrator_report', { state: 'progress', summary: `需要你决定：${question}`,
      human_action: question, question_for_trigger_id: ticket.origin.triggerId })
  }
  /** The person answers in the orchestration session; the orchestrator forwards it to the same design Ticket. */
  const answer = async (h: Host, ticket: Ticket, text: string) => {
    h.userMessage(text)
    return await h.runTool(h.runtime.masterId, 'orchestrator_answer', { ticket_id: ticket.id, text })
  }
  const inputs = (h: Host, ticket: Ticket) => h.runtime.store.tickets.get(ticket.id)!.inputs

  it('gives a design Ticket the design-session prompt instead of the implementation worker prompt', async () => {
    host = await startRuntime(undefined, { local: true })
    const ticket = await designTicket(host)
    const prompt = host.prompt(`worker-${ticket.id}`)
    expect(prompt).toBeDefined()
    expect(prompt).toContain('You are the design session of a design Ticket.')
    expect(prompt).toContain('## design work')
    // The design session submits structured content; the host validates it, writes it at its fixed path and commits it.
    expect(prompt).toContain('You write no file and run no git')
    expect(prompt).toContain('orchestrator_design_submit')
    expect(prompt).toContain('`kind: glossary`')
    expect(prompt).toContain('`kind: adr`')
    expect(prompt).toContain('`kind: spec`')
    expect(prompt).toContain('`kind: manifest`')
    expect(prompt).toContain('`GLOSSARY.md`')
    expect(prompt).toContain('`.agents/notes/implemented/process/`')
    expect(prompt).toContain("the repository's pairing contract")
    expect(prompt).toContain('`docs/specs/<feature>/spec.md`')
    expect(prompt).toContain('the slicing granularity confirmation')
    expect(prompt).toContain('`docs/specs/<feature>/superagent.yml`')
    expect(prompt).toContain('The host validates the manifest with the importer')
    expect(prompt).toContain('A question that confirms nothing is not a confirmation')
    expect(prompt).toContain('A question holds at most 1,000 characters')
    expect(prompt).toContain('present it in labeled parts')
    expect(prompt).toContain('each part ends by asking the person to continue')
    expect(prompt).toContain('Never truncate or omit a point to fit')
    expect(prompt).toContain('An answer to a part never confirms the whole proposal')
    expect(prompt).toContain('ask a separate final question')
    expect(prompt).toContain('that round accepts only a confirmation or an adjustment')
    expect(prompt).toContain('only a confirmation there authorizes the manifest')
    expect(prompt).toContain('If the person stops before confirming, keep the proposal you gave and submit no manifest')
    // The structured submission tool is the design session's only way to write a document.
    expect(host.tools.get(`worker-${ticket.id}`)?.get('orchestrator_design_submit')).toBeDefined()
    // The implementation role and its scope and delivery sections are not part of a design session's prompt.
    expect(prompt).not.toContain('You are a worker.')
    expect(prompt).not.toContain('## Ticket scope')
    expect(prompt).not.toContain('## Delivery requirements')
    // The orchestration Session never reads the design role.
    expect(host.prompt(host.runtime.masterId)).not.toContain('You are the design session')
  }, 20_000)

  it('refuses a phase\'s work before its skills load, while a blocked report can still ask the person', async () => {
    host = await startRuntime(undefined, { local: true })
    host.userMessage('设计：把搜索做成离线可用')
    const ticket = await waitFor(() => designTickets(host!).at(0))
    const worker = `worker-${ticket.id}`
    await waitFor(() => host!.tools.get(worker)?.get('orchestrator_design_submit'))
    // A progress question is a step of the interview, so it needs the interview skills.
    await expect(host!.runTool(worker, 'orchestrator_report', { state: 'progress', summary: '需要你决定',
      human_action: '范围多大？' })).rejects.toThrow('Load the interview skill')
    // A submission is a phase's output, so it needs that phase's skills too.
    await expect(host!.runTool(worker, 'orchestrator_design_submit',
      { kind: 'glossary', entries: [{ term: 'Hit', term_zh: '命中', definition: 'A line.', definition_zh: '一行。' }] }))
      .rejects.toThrow('Load the interview skill')
    await loadDesignPhases(host!, ticket.id, 'interview')
    await expect(host!.runTool(worker, 'orchestrator_design_submit',
      { kind: 'spec', feature: 'offline-search', sections: { problem_statement: 'p', solution: 's', user_stories: 'u',
        implementation_decisions: 'i', testing_decisions: 't', out_of_scope: 'o', further_notes: 'f' } }))
      .rejects.toThrow('Load the spec skill first')
    // A blocked report may carry the question that names the missing skill, so the person can decide.
    const blocked = await host!.runTool(worker, 'orchestrator_report', { state: 'blocked', summary: '需要你决定',
      human_action: '技能不可用，要怎么处理？' }) as { attention?: { question: string } }
    expect(blocked.attention).toMatchObject({ question: '技能不可用，要怎么处理？' })
  }, 20_000)

  it('carries three question-and-answer rounds through the orchestration Session into the same design session', async () => {
    host = await startRuntime(undefined, { local: true })
    const ticket = await designTicket(host)
    const worker = `worker-${ticket.id}`
    const answers = ['离线搜索，先从本地文档开始', '只覆盖 Markdown 文档，不做 PDF', '切片粒度按“索引、查询、UI”三片']
    for (const [round, text] of answers.entries()) {
      const asked = await ask(host, ticket, `第 ${round + 1} 轮：${text.slice(0, 6)}？`)
      expect(asked.attention).toMatchObject({ question: expect.stringContaining(`第 ${round + 1} 轮`) })
      // The question reaches the orchestration Session as a structured worker_attention relay.
      await host.runtime.idle()
      expect(host.relays(host.runtime.masterId).some(item => item.kind === 'worker_attention'
        && (item.ticket as { ticket_id: string }).ticket_id === ticket.id)).toBe(true)
      await answer(host, ticket, text)
      await host.runtime.idle()
      const current = host.runtime.store.tickets.get(ticket.id)!
      // Answering closes the open question, so the ticket no longer reads as waiting for the person.
      expect(current.attention).toBeUndefined()
      // The answer reaches the design session verbatim, in order, as a follow-up on the Ticket.
      expect(host.deliveries.mock.calls.some(([call]) => call.sessionId === worker && call.text.includes(text))).toBe(true)
    }
    const current = host.runtime.store.tickets.get(ticket.id)!
    // Three rounds ran in one Assignment and one persistent Session, so the interview's context stayed in one place.
    expect(current.assignments).toHaveLength(1)
    expect(host!.agents.has(worker)).toBe(true)
    const answered = inputs(host, current).flatMap(input => input.kind === 'trigger' && (input.human || input.unverified)
      ? [host!.runtime.store.triggers.get(input.triggerId)?.text ?? ''] : [])
    expect(answered).toEqual(answers)
  }, 30_000)

  it('continues after an interrupted assignment in the same design session', async () => {
    host = await startRuntime(undefined, { local: true })
    const ticket = await designTicket(host)
    const worker = `worker-${ticket.id}`
    await ask(host, ticket, '第一个问题？')
    await answer(host, ticket, '第一个回答')
    await ask(host, ticket, '第二个问题？')
    // A host restart interrupts the handed-off Assignment: it starts again while the open question waits.
    const running = host.runtime.store.tickets.get(ticket.id)!.assignments.at(-1)!
    host.runtime.engine.assignmentInterrupted(ticket.id, running.id)
    await host.runtime.idle()
    const resumed = host.runtime.store.tickets.get(ticket.id)!
    expect(resumed.attention).toMatchObject({ question: '第二个问题？' })
    expect(resumed.assignments.length).toBeGreaterThan(1)
    // The person answers after the interruption, and the same design Session carries the interview on.
    await answer(host, ticket, '第二个回答')
    await host.runtime.idle()
    await ask(host, ticket, '第三个问题？')
    await answer(host, ticket, '第三个回答')
    await host.runtime.idle()
    const current = host.runtime.store.tickets.get(ticket.id)!
    expect(current.attention).toBeUndefined()
    expect(host!.agents.has(worker)).toBe(true)
    const texts = inputs(host, current).flatMap(input => input.kind === 'trigger' && (input.human || input.unverified)
      ? [host!.runtime.store.triggers.get(input.triggerId)?.text ?? ''] : [])
    expect(texts).toEqual(['第一个回答', '第二个回答', '第三个回答'])
  }, 30_000)

  it('takes a Feishu design answer from its own Thread into the same design session', async () => {
    host = await startRuntime()
    host.runtime.receive(feishu('800', '设计：把导出做成离线可用'))
    const ticket = await waitFor(() => designTickets(host!).at(0))
    const worker = `worker-${ticket.id}`
    await waitFor(() => host!.tools.get(worker)?.get('orchestrator_report'))
    await loadDesignPhases(host!, ticket.id, 'interview')
    await host.runTool(worker, 'orchestrator_report', { state: 'progress', summary: 'need the format',
      human_action: '导出格式选哪个？', question_for_trigger_id: ticket.origin.triggerId })
    expect(host.runtime.store.tickets.get(ticket.id)!.attention).toMatchObject({ question: '导出格式选哪个？' })
    // The answer is a later Feishu message on the same Topic: no orchestrator_answer call is involved.
    const answer = feishu('801', '只做 Markdown 导出。', { root_id: 'om_800' })
    host.runtime.receive(answer)
    await host.runtime.idle()
    const answered = host.runtime.store.tickets.get(ticket.id)!
    expect(answered.attention).toBeUndefined()
    expect(answered.inputs).toEqual([expect.objectContaining({ kind: 'trigger', triggerId: answer.id, human: true })])
    expect(host.deliveries.mock.calls.some(([call]) => call.sessionId === worker && call.text.includes('只做 Markdown 导出。'))).toBe(true)
  }, 20_000)

  it('abandons the design session, refuses its report and asks nothing more', async () => {
    host = await startRuntime(undefined, { local: true })
    const ticket = await designTicket(host)
    await ask(host, ticket, '还想问一个问题？')
    await host.runtime.idle()
    expect((await host.api('POST', `tickets/${ticket.id}/stop`, { reason: '方向不对' })).status).toBe(200)
    const stopped = host.runtime.store.tickets.get(ticket.id)!
    expect(stopped.ended).toMatchObject({ outcome: 'stopped' })
    expect(stopped.design?.abandoned).toMatchObject({ reason: '方向不对' })
    // The finished design session can no longer report a question for the abandoned Ticket.
    await expect(host.runTool(`worker-${ticket.id}`, 'orchestrator_report',
      { state: 'progress', summary: '再问一个', human_action: '还能继续吗？' })).rejects.toThrow('Ticket ended')
    // A later person's answer cannot revive the abandoned design Ticket or become a new candidate.
    const before = host.candidates().length
    await expect(host.runTool(host.runtime.masterId, 'orchestrator_answer', { ticket_id: ticket.id, text: '继续' }))
      .rejects.toThrow(/stopped/i)
    await host.runtime.idle()
    const after = host.runtime.store.tickets.get(ticket.id)!
    expect(after.attention).toBeUndefined()
    expect(after.inputs).toHaveLength(stopped.inputs.length)
    expect(host.candidates()).toHaveLength(before)
  }, 20_000)
})

describe('design abandonment from every stop path', () => {
  it('records design.abandoned when a routed stop ends the design Ticket', async () => {
    host = await startRuntime(undefined, { local: true })
    host.userMessage('设计：把搜索做成离线可用')
    const ticket = await waitFor(() => designTickets(host!).at(0))
    // The main Session's route stop reaches the Engine's decide path, not the panel's stop.
    const decision = host.runtime.engine.decide(ticket.origin.triggerId, { kind: 'stop', ticketId: ticket.id,
      reason: { code: 'humanStop' } })
    expect(decision.kind).toBe('stop')
    const stopped = host.runtime.store.tickets.get(ticket.id)!
    expect(stopped.ended).toMatchObject({ by: 'human', outcome: 'stopped' })
    expect(stopped.design?.abandoned).toMatchObject({ at: expect.any(String) })
  }, 20_000)
})
