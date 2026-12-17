/**
 * Bounded, redacted recall event stream. Each pushed event is masked before
 * it is truncated to its per-kind code-point cap; events beyond the retained
 * window fold into a code-point-bounded summary that keeps the folded cursor
 * range and as much of the most recently folded text as fits.
 *
 * @module @deepseek-ai/dsh-memory-automation/recall/events
 */

/** Kinds of transcript events tracked by the recall sidecar. */
export type RecallEventKind = 'user' | 'assistant' | 'tool_call' | 'tool_result'

/** One redacted, truncated recall transcript event. */
export interface RecallEvent {
  readonly seq: number
  readonly kind: RecallEventKind
  readonly text: string
}

/** Folded summary of events evicted from the retained window. */
export interface RecallSummary {
  readonly fromSeq: number
  readonly toSeq: number
  readonly text: string
}

/** Per-kind character caps plus retained-window and summary bounds, in Unicode code points. */
export interface RecallEventStreamOptions {
  readonly userPromptChars: number
  readonly assistantTextChars: number
  readonly toolArgsChars: number
  readonly toolResultChars: number
  readonly retainedEvents: number
  readonly summaryChars: number
}

function truncateCodePoints(text: string, maxChars: number): string {
  return Array.from(text).slice(0, Math.max(0, maxChars)).join('')
}

function codePointLength(text: string): number {
  return Array.from(text).length
}

interface FoldedRange {
  readonly from: number
  readonly to: number
}

/**
 * Event stream that redacts, truncates, and retains the latest transcript
 * events while folding older overflow into a bounded summary.
 */
export class RecallEventStream {
  private readonly caps: Readonly<Record<RecallEventKind, number>>
  private readonly retainedEvents: number
  private readonly summaryChars: number
  private readonly recentEvents: RecallEvent[] = []
  private folded: FoldedRange | null = null
  private foldedBody = ''
  private lastSeq = -1

  /**
   * @param options - per-kind caps and retained/summary bounds; negative or fractional values are floored to non-negative integers.
   */
  constructor(options: RecallEventStreamOptions) {
    const bound = (value: number): number => Math.max(0, Math.floor(value))
    this.caps = {
      user: bound(options.userPromptChars),
      assistant: bound(options.assistantTextChars),
      tool_call: bound(options.toolArgsChars),
      tool_result: bound(options.toolResultChars),
    }
    this.retainedEvents = bound(options.retainedEvents)
    this.summaryChars = bound(options.summaryChars)
  }

  /**
   * Redact raw text first, then truncate the masked text to the kind cap and append it to the retained window.
   * @param seq - event sequence number; becomes the stream cursor.
   * @param kind - event kind selecting the truncation cap.
   * @param rawText - unredacted event text.
   * @param mask - redaction applied before truncation.
   * @returns the recorded event, whose text may already be folded when the retained window is empty.
   */
  push(seq: number, kind: RecallEventKind, rawText: string, mask: (text: string) => string): RecallEvent {
    const event: RecallEvent = {
      seq,
      kind,
      text: truncateCodePoints(mask(rawText), this.caps[kind]),
    }
    this.lastSeq = seq
    this.recentEvents.push(event)
    while (this.recentEvents.length > this.retainedEvents) {
      const overflow = this.recentEvents.shift()
      if (overflow === undefined) break
      this.fold(overflow)
    }
    return event
  }

  /**
   * Read the retained event window in ascending push order.
   * @returns a snapshot of the currently retained recent events.
   */
  recent(): readonly RecallEvent[] {
    return this.recentEvents.slice()
  }

  /**
   * Read the folded overflow summary.
   * @returns the summary with the folded cursor range, or `null` when no event has been folded.
   */
  summary(): RecallSummary | null {
    if (this.folded === null) return null
    const header = `[events ${this.folded.from}..${this.folded.to}]\n`
    return {
      fromSeq: this.folded.from,
      toSeq: this.folded.to,
      text: truncateCodePoints(header + this.foldedBody, this.summaryChars),
    }
  }

  /**
   * Read the last sequence number passed to `push`.
   * @returns the stream cursor, or `-1` before the first push.
   */
  cursor(): number {
    return this.lastSeq
  }

  /**
   * Read retained recent events newer than a cursor.
   * @param afterSeq - exclusive sequence lower bound.
   * @returns retained recent events whose sequence number is greater than `afterSeq`.
   */
  eventsSince(afterSeq: number): readonly RecallEvent[] {
    return this.recentEvents.filter(event => event.seq > afterSeq)
  }

  /**
   * Render summary text followed by retained recent event texts, newline-separated, for mention detection.
   * @returns the transcript text assembled from the summary and retained window.
   */
  transcriptText(): string {
    const parts: string[] = []
    const summary = this.summary()
    if (summary !== null) parts.push(summary.text)
    for (const event of this.recentEvents) parts.push(event.text)
    return parts.join('\n')
  }

  private fold(event: RecallEvent): void {
    const from = this.folded === null ? event.seq : Math.min(this.folded.from, event.seq)
    const to = this.folded === null ? event.seq : Math.max(this.folded.to, event.seq)
    const header = `[events ${from}..${to}]\n`
    const allowedBodyChars = Math.max(0, this.summaryChars - codePointLength(header))
    const appended = this.foldedBody === '' ? event.text : `${this.foldedBody}\n${event.text}`
    const chars = Array.from(appended)
    this.foldedBody = chars.slice(Math.max(0, chars.length - allowedBodyChars)).join('')
    this.folded = { from, to }
  }
}
