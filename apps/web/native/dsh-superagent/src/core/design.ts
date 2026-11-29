/** Recognition of a design request: the `设计：` prefix a person types in the orchestration session. */
import type { Trigger } from './model.ts'

/**
 * The prefix that opens the design flow, in either colon width. A Feishu group message carries its mentions before the
 * person's words, so leading `@Name` mentions are allowed; the prefix itself must still start the message's own text.
 */
const PREFIX = /^\s*(?:@\S+\s+)*设计\s*[:：]\s*/
/** Longest design Ticket title kept from the question, in characters. */
const TITLE_CHARS = 120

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
 * Whether a Trigger asks for design work: a person's message that opens with `设计：`, or a local request the host recorded
 * from such a message and marked as a design request.
 * @param trigger - The Trigger to inspect; only a person's can start a design Ticket.
 * @returns True when the Trigger carries a non-empty design question.
 */
export function isDesignRequest(trigger: Pick<Trigger, 'human' | 'text' | 'meta'>): boolean {
  if (!trigger.human) return false
  if (typeof trigger.meta.designQuestion === 'string' && trigger.meta.designQuestion.trim()) return true
  return designQuestion(trigger.text) !== undefined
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
