/**
 * Validation gate for observational recall reminders. An accepted observation
 * is a single-line, at-most-200-code-point declarative statement with no
 * credential-like text, control characters, second-person address, relevance
 * commentary, or imperative request. Rejections carry generic reasons that
 * never echo the submitted text.
 *
 * @module @deepseek-ai/dsh-memory-automation/recall/gate
 */

/** Maximum Unicode code points accepted in one recall observation. */
export const RECALL_OBSERVATION_MAX_CHARS = 200

/** Result of validating one candidate recall observation. */
export type RecallObservationGateResult =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly reason: string }

const LINE_BREAK = /[\n\r\u2028\u2029]/u
const CONTROL_CHAR = /[\u0000-\u001f\u007f-\u009f]/u
const IMPERATIVE_OPENING = new RegExp([
  '^(?:never|always|do|don[\'’]?t|must|should|remember|verify|ensure|avoid|please|use|run|check|make|keep|',
  'add|remove|update|stop|start|follow|read|ignore|prefer|consider|confirm|ask|tell|try|go|note\\s+that)\\b',
].join(''), 'i')
const SECOND_PERSON = /\b(?:you|your|yours|yourself|you['’]re|you['’]ll|you['’]ve|you['’]d)\b/i
const CJK_SECOND_PERSON = /(?:你|您|你们|您的|你的)|(?:너|당신|네가|귀하)/u
const SENTENCE_BREAK = /(?<=[.!?。！？:：])\s*/u
const RELEVANCE_COMMENTARY = new RegExp([
  '\\b(?:is|are|seems?|appears?)\\s+(?:relevant|irrelevant|worth|useful|applicable)\\b',
  '\\bworth\\s+(?:reminding|mentioning|sharing|noting)\\b',
  '\\bremind\\s+(?:you|the user|the agent)\\b',
].join('|'), 'i')
const KOREAN_REQUEST_ENDING = /(?:하세요|하십시오|하지\s*마|해요|해야|해라|해)\s*[.!?。！？]*$/u
const CHINESE_IMPERATIVE_OPENING = /^(?:请|不要|必须|务必|记得|记住|应该|确保|检查|运行)/u

/**
 * Validate a candidate recall observation for observational wording.
 * @param raw - untrusted observation value.
 * @param options - validation hooks; `mask` returns redacted text and must equal the input for a valid observation.
 * @returns the trimmed observation when accepted, otherwise a generic rejection reason.
 */
export function validateRecallObservation(
  raw: unknown,
  options: { readonly mask: (text: string) => string },
): RecallObservationGateResult {
  if (typeof raw !== 'string') return { ok: false, reason: 'observation must be a string' }
  const trimmed = raw.trim()
  if (trimmed === '') return { ok: false, reason: 'observation is empty' }
  if (LINE_BREAK.test(trimmed)) return { ok: false, reason: 'observation must be a single line' }
  if (Array.from(trimmed).length > RECALL_OBSERVATION_MAX_CHARS) {
    return { ok: false, reason: `observation exceeds ${RECALL_OBSERVATION_MAX_CHARS} characters` }
  }
  if (options.mask(trimmed) !== trimmed) return { ok: false, reason: 'observation contains a credential' }
  if (CONTROL_CHAR.test(trimmed)) return { ok: false, reason: 'observation contains control characters' }
  for (const sentence of trimmed.split(SENTENCE_BREAK).filter(part => part.trim() !== '')) {
    const part = sentence.trim()
    if (IMPERATIVE_OPENING.test(part)) return { ok: false, reason: 'observation must be declarative' }
    if (CHINESE_IMPERATIVE_OPENING.test(part)) return { ok: false, reason: 'observation must be declarative' }
    if (KOREAN_REQUEST_ENDING.test(part)) return { ok: false, reason: 'observation must be declarative' }
  }
  if (SECOND_PERSON.test(trimmed) || CJK_SECOND_PERSON.test(trimmed)) {
    return { ok: false, reason: 'observation must not address the user' }
  }
  if (RELEVANCE_COMMENTARY.test(trimmed)) return { ok: false, reason: 'observation must not comment on relevance' }
  return { ok: true, text: trimmed }
}
