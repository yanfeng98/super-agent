/**
 * Design requests: recognition of the `设计：` prefix a person types in the orchestration session, and the phase of the
 * design session its Ticket runs.
 */
import type { Ticket, Trigger } from './model.ts'
import { ticketStage } from './stage.ts'

/**
 * The prefix that opens the design flow, in either colon width. A Feishu group message carries its mentions before the
 * person's words, so leading `@Name` mentions are allowed; the prefix itself must still start the message's own text.
 */
const PREFIX = /^\s*(?:@\S+\s+)*设计\s*[:：]\s*/
/** Longest design Ticket title kept from the question, in characters. */
const TITLE_CHARS = 120
/** The person's exact reply that asks to merge a completed design's artifacts into the target branch. */
export const DESIGN_MERGE_COMMAND = /^\s*(?:@\S+\s+)*合并\s*$/u
/** The person's exact reply that asks to import the landed handoff manifest. */
export const DESIGN_IMPORT_COMMAND = /^\s*(?:@\S+\s+)*按清单做\s*$/u

/** What a person's exact design-handoff reply asks for. */
export type DesignHandoffAction = 'merge' | 'import'

/**
 * The design-handoff action a message asks for, only when the whole message is the command (optionally after the mentions
 * a group message carries). Every other wording is ordinary conversation and asks for neither.
 * @param text - The person's message as their Source delivered it.
 * @returns The action, or undefined.
 */
export function designHandoffAction(text: string): DesignHandoffAction | undefined {
  if (DESIGN_MERGE_COMMAND.test(text)) return 'merge'
  if (DESIGN_IMPORT_COMMAND.test(text)) return 'import'
}

/**
 * The design question a message asks, after its `设计：` prefix, or undefined when the message does not open with it.
 * A prefix with no question after it is not a design request.
 * @param text - The person's message as the Source delivered it.
 * @returns The trimmed question, or undefined.
 */
export function designQuestion(text: string): string | undefined {
  const match = PREFIX.exec(text)
  const question = match ? text.slice(match[0].length).trim() : ''
  return question || undefined
}

/**
 * Whether a Trigger asks for design work. A Source records the question it recognized in `meta.designQuestion`; the core does
 * not infer design work from display text, so a local request whose title happens to start with `设计：` stays a normal one.
 * @param trigger - The Trigger to inspect; only a person's can start a design Ticket.
 * @returns True when the Trigger carries a non-empty recorded design question.
 */
export function isDesignRequest(trigger: Pick<Trigger, 'human' | 'meta'>): boolean {
  return trigger.human && typeof trigger.meta.designQuestion === 'string' && trigger.meta.designQuestion.trim() !== ''
}

/**
 * The design question a design Trigger carries: the question the host recorded for a local request, or the text after the
 * prefix.
 * @param trigger - The design Trigger.
 * @returns The trimmed question.
 * @throws Error when the Trigger carries no design question; callers check `isDesignRequest` first.
 */
export function designQuestionOf(trigger: Pick<Trigger, 'text' | 'meta'>): string {
  const recorded = typeof trigger.meta.designQuestion === 'string' ? trigger.meta.designQuestion.trim() : ''
  const question = recorded || designQuestion(trigger.text)
  if (!question) throw new Error('The design request carries no question')
  return question
}

/**
 * A design Ticket's title: the question's first line, whitespace collapsed, bounded, and never blank.
 * @param question - The design question.
 * @returns The title a person sees in the Ticket list and on the page.
 */
export function designTitle(question: string): string {
  const line = question.split('\n').map(item => item.replace(/\s+/g, ' ').trim()).find(Boolean) ?? ''
  return (line || 'Design request').slice(0, TITLE_CHARS)
}

/**
 * The design session a design Ticket carries: designing, waiting for the person's answer, unable to deliver an Input,
 * blocked or failed, waiting for its result to be reviewed, abandoned, or ended.
 */
export type DesignSessionPhase = 'interviewing' | 'awaiting-answer' | 'delivery-failed' | 'blocked' | 'failed' | 'review'
  | 'abandoned' | 'ended'

/**
 * The phase of the design session a design Ticket runs. It reads the same stage as the Ticket card, so a Retry, a person's
 * answer or a new Assignment moves the phase with the state instead of leaving an old report's phase behind.
 * @param ticket - The Ticket, which must be a design one for a phase to exist.
 * @returns The phase, or undefined when the Ticket is not a design Ticket.
 */
export function designSessionPhase(ticket: Ticket): DesignSessionPhase | undefined {
  if (!ticket.design) return undefined
  if (ticket.design.abandoned || ticket.ended?.outcome === 'stopped') return 'abandoned'
  const stage = ticketStage(ticket)
  if (stage.stage === 'ended') return 'ended'
  if (stage.stage !== 'person') return 'interviewing'
  switch (stage.action) {
    case 'answer': return 'awaiting-answer'
    case 'delivery': return 'delivery-failed'
    case 'blocked': return 'blocked'
    case 'failed': return 'failed'
    case 'review': return 'review'
    case 'approval': return 'interviewing'
  }
}
