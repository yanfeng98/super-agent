/** Host-side recognition of the `设计：` prefix and the design-handoff replies in the orchestration session's chat. */
import type { Context } from '@deepseek-ai/cordis'
import type { Session } from '@deepseek-ai/dsh-session'
import { designQuestion } from '../core/index.ts'
import { designHandoffAction, type DesignHandoffAction } from './design-handoff.ts'
import type { LocalDesignRequest, LocalRequest, LocalRequestResult } from '../sources/local.ts'

/** Host dependencies used by `DesignIntake`. */
export interface DesignIntakeHost {
  /** DSH Cordis context: the main Session's `session/event` stream. */
  readonly context: Context
  /**
   * Whether this Session is an orchestration conversation: the recorded main Session, or a conversation a person forked from
   * it, which carries the same orchestrator hint. A design request typed in either one is the person's request.
   */
  orchestrates(session: Session): boolean
  /** Whether the host is shutting down, so a message arriving meanwhile is ignored. */
  closing(): boolean
  /** Whether a request may be recorded now; the local Source is part of the check. */
  configured(): boolean
  /** Records the person's design request as a local Trigger, which the Evals accept as a design Ticket. */
  localRequest(input: LocalRequest, options: { design: LocalDesignRequest }): Promise<LocalRequestResult>
  /** Schedules a pass so the recorded design request's Eval runs without waiting for the interval. */
  requestPass(): void
  /** Delivers a notice to the Session the person wrote in, so the receipt lands next to their message. */
  deliver(sessionId: string, name: string, value: Record<string, unknown>, summary: string): void
  /** Applies a person's exact design-handoff reply, `合并` or `按清单做`, to the design Ticket it names. */
  designHandoff(action: DesignHandoffAction): Promise<void>
}

/**
 * Watches the main Session's typed messages for the design prefix and the exact design-handoff replies. A message that
 * opens with `设计：` is recorded once as a local request marked as a design request; the resulting Trigger decides a design
 * Ticket through Eval, so the orchestrator model neither routes it nor opens an implementation Ticket for it. A message
 * that is exactly `合并` or `按清单做` reaches the host's handoff command, and every other message is left alone.
 */
export class DesignIntake {
  private readonly disposers: (() => void)[] = []

  constructor(private readonly host: DesignIntakeHost) {}

  /** Subscribes to the main Session's messages. Call once at startup. */
  install(): void {
    this.disposers.push(this.host.context.on('session/event', (session, event) => {
      if (this.host.closing() || !this.host.orchestrates(session)) return
      if (event.type !== 'user/message' || event.data.source.kind !== 'user') return
      const text = event.data.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n')
      const question = designQuestion(text)
      if (question) { void this.record(String(event.data.id), question, session.id); return }
      // The two design-handoff replies are exact commands; any other wording stays ordinary conversation.
      const action = designHandoffAction(text)
      if (action) void this.host.designHandoff(action)
    }))
  }

  /** Unsubscribes from the main Session's messages. */
  dispose(): void { for (const dispose of this.disposers.splice(0)) dispose() }

  /**
   * Records one design request under the message's own idempotency key, so a replayed message opens one design Ticket, and
   * asks for a pass that decides it. A failure is told to the main Session, since the person's message asked for design work.
   */
  private async record(messageId: string, question: string, sessionId: string): Promise<void> {
    if (!this.host.configured()) { this.failed(messageId, 'dsh-superagent is waiting for its setup check', sessionId); return }
    try {
      const recorded = await this.host.localRequest({ title: question, text: question, key: `design:${messageId}` }, { design: { question } })
      // A receipt next to the message, because nothing else in that conversation would show that a Ticket now exists.
      const summary = `设计请求已记录（工单请求 ${recorded.trigger}）；评估通过后会开工单并出现设计会话。`
      this.host.deliver(sessionId, `design-intake:${messageId}`, { design_recorded: { trigger: recorded.trigger, thread: recorded.thread,
        file: recorded.file } }, summary)
      this.host.requestPass()
    } catch (error) {
      this.failed(messageId, error instanceof Error ? error.message : String(error), sessionId)
    }
  }

  /** Tells the conversation that asked for design work that the host could not record it, without failing its turn. */
  private failed(messageId: string, detail: string, sessionId: string): void {
    const summary = `Design request could not be opened: ${detail}`
    this.host.deliver(sessionId, `design-intake:${messageId}`, { design_intake_error: detail, message_id: messageId }, summary)
  }
}
