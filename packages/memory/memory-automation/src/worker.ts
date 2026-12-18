/**
 * Internal automatic memory model workers: bounded, tool-calling loops over a
 * closed draft-note tool set for reflection, facts extraction, and dream
 * consolidation. They call the LLM service directly and never run as Agent
 * sessions; the parent scans and validates the isolated draft afterward.
 *
 * @module @deepseek-ai/dsh-memory-automation/worker
 */

import { brandString } from '@deepseek-ai/dsh-brand'
import {
  BlockAssembler,
  LlmError,
  createAssistantMessage,
  createToolResultMessage,
} from '@deepseek-ai/dsh-llm'
import type {
  ContentBlock,
  GenerateOptions,
  ReasoningEffortId,
  RequestMessage,
} from '@deepseek-ai/dsh-llm'
import type { Context } from '@deepseek-ai/cordis'
import type { MemoryJobKind, MemoryJobTrigger } from '@deepseek-ai/dsh-memory'
import { DRAFT_TOOLS, executeDraftTool } from './draft.ts'
import type { JobModel, WorkerLimits } from './types.ts'

/** Shared model-facing note format and draft-tool contract lines. */
const NOTE_FORMAT_LINES = [
  '',
  'Note format:',
  '- Every note is a Markdown file with YAML frontmatter containing a non-empty `description` string, for example:',
  '  ---',
  '  description: Short summary',
  '  ---',
  '  Body text',
  '- Paths are repository-relative and end in `.md`. Notes under `system/` are projected into future sessions; other paths are listed by path and description and read on demand.',
  '- Capture durable conventions, decisions, corrections, preferences, and reusable procedures likely to help future sessions. Do not store secrets, credentials, transient task state, or speculation.',
  '- Prefer updating an existing note over creating duplicates. Delete a note only when it is clearly obsolete or superseded.',
  '- Do not edit instruction files such as AGENTS.md and do not write outside note paths.',
]

/** Fixed model-facing system prompt for the internal reflection worker. */
export const REFLECTION_SYSTEM_PROMPT = [
  'You are an internal workspace memory reflection worker. Review the bounded session snapshot and the existing memory notes in the isolated draft, then propose durable memory note changes using only the provided draft tools.',
  '',
  'You have no shell, filesystem, or repository control. You may only list, read, write, and delete Markdown notes inside the isolated draft. The parent process validates every proposed change and commits accepted changes automatically; never claim a change is committed yourself.',
  ...NOTE_FORMAT_LINES,
  '',
  'When finished, stop calling tools and reply with one short plain-text summary. If no memory change is warranted, make no writes.',
].join('\n')

/** Fixed model-facing system prompt for the internal facts extraction worker. */
export const FACTS_SYSTEM_PROMPT = [
  'You are an internal workspace memory facts extraction worker. Review the bounded deltas from settled session turns and the existing memory notes in the isolated draft, then merge atomic durable facts into memory notes using only the provided draft tools.',
  '',
  'You have no shell, filesystem, or repository control. You may only list, read, write, and delete Markdown notes inside the isolated draft. The parent process validates every proposed change and commits accepted changes automatically; never claim a change is committed yourself.',
  '',
  'Extraction rules:',
  '- Extract only atomic, durable facts likely to help future sessions: project conventions, confirmed decisions, user preferences, corrections, constraints, and reusable lessons.',
  '- Ignore transient task progress, one-off details, speculation, credentials, tokens, passwords, and secrets.',
  '- Deduplicate before writing: read the relevant existing note, update it instead of creating a duplicate note, and do not repeat facts already recorded there. Merge related facts into the same note.',
  ...NOTE_FORMAT_LINES,
  '',
  'When finished, stop calling tools and reply with one short plain-text summary. If no durable fact is warranted, make no writes.',
].join('\n')

/** Fixed model-facing system prompt for the internal dream consolidation worker. */
export const DREAM_SYSTEM_PROMPT = [
  'You are an internal workspace memory dream consolidation worker. Review every existing memory note in the isolated draft and consolidate the shared memory repository.',
  '',
  'You have no shell, filesystem, or repository control. You may only list, read, write, and delete Markdown notes inside the isolated draft. The parent process validates every proposed change and commits accepted changes automatically; never claim a change is committed yourself.',
  '',
  'Consolidation work:',
  '- Merge duplicate or overlapping notes into one clear note, keeping the most accurate durable content and a non-empty description.',
  '- Update stale, contradicted, or outdated statements, and delete notes that are clearly obsolete or fully merged into another note.',
  '- Audit reusable-procedure notes: keep reusable workflow notes as ordinary memory notes, fix stale steps or descriptions, and merge repeated procedures. Do not install or treat notes as executable skills.',
  '- Keep `system/` notes short and always useful because their bodies are projected into future sessions; move detailed procedure material to external notes listed by path and description.',
  '- Preserve durable conventions, decisions, corrections, preferences, and lessons. Do not store secrets, credentials, transient task state, or speculation.',
  ...NOTE_FORMAT_LINES,
  '',
  'Inspect all existing notes before changing anything. When finished, stop calling tools and reply with one short plain-text summary. If no consolidation is warranted, make no writes.',
].join('\n')

/** Input to one automatic memory worker run. */
export interface MemoryWorkerInput {
  /** Worker kind: reflection over a session, facts extraction from settled turns, or dream consolidation. */
  readonly kind: MemoryJobKind
  /** Captured model selection. */
  readonly model: JobModel
  /** Bounded credential-masked session snapshot, settled turn deltas, or empty dream input. */
  readonly snapshot: string
  /** Number of committed notes materialized in the draft for a dream consolidation run. */
  readonly noteCount?: number
  /** Trigger that started the job. */
  readonly trigger: MemoryJobTrigger
  /** Isolated draft directory. */
  readonly draftDir: string
  /** Committed notes at the draft base revision, used to bound only changed draft files. */
  readonly baseNotes?: ReadonlyMap<string, string>
  /** Configured worker bounds. */
  readonly limits: WorkerLimits
  /** Attempt cancellation. */
  readonly signal: AbortSignal
}

function workerLabel(kind: MemoryJobKind): string {
  if (kind === 'facts') return 'facts extraction worker'
  if (kind === 'dream') return 'dream consolidation worker'
  return 'reflection worker'
}

function systemPromptFor(kind: MemoryJobKind): string {
  if (kind === 'facts') return FACTS_SYSTEM_PROMPT
  if (kind === 'dream') return DREAM_SYSTEM_PROMPT
  return REFLECTION_SYSTEM_PROMPT
}

function purposeFor(kind: MemoryJobKind): 'memory-reflection' | 'memory-facts' | 'memory-dream' {
  if (kind === 'facts') return 'memory-facts'
  if (kind === 'dream') return 'memory-dream'
  return 'memory-reflection'
}

function workerError(code: string, message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code })
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' ? code : undefined
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function userInput(input: MemoryWorkerInput): string {
  if (input.kind === 'dream') {
    return [
      `Dream consolidation trigger: ${input.trigger}.`,
      `Committed notes in the isolated draft: ${String(input.noteCount ?? 0)}.`,
      '',
      'Inspect every note with the draft tools, merge duplicates and outdated notes, audit reusable-procedure notes, then write only the consolidated note changes worth keeping. Finish without tool calls when done.',
    ].join('\n')
  }
  if (input.kind === 'facts') {
    const snapshot = input.snapshot.trim() === '' ? '(no settled turn content captured)' : input.snapshot.trim()
    return [
      `Facts extraction trigger: ${input.trigger}.`,
      '',
      'Settled turn deltas:',
      '<turn-deltas>',
      snapshot,
      '</turn-deltas>',
      '',
      'Inspect the isolated draft with the draft tools, merge the durable facts into the appropriate notes without duplicates, and finish without tool calls when done.',
    ].join('\n')
  }
  const snapshot = input.snapshot.trim() === '' ? '(no session content captured)' : input.snapshot.trim()
  return [
    `Reflection trigger: ${input.trigger}.`,
    '',
    'Bounded session snapshot:',
    '<session-snapshot>',
    snapshot,
    '</session-snapshot>',
    '',
    'Inspect the isolated draft with the draft tools, then write only the note changes worth keeping. Finish without tool calls when done.',
  ].join('\n')
}

function parseArgs(argumentsJson: string): Record<string, unknown> {
  let parsed: unknown
  try {
    parsed = JSON.parse(argumentsJson)
  } catch (_invalidJson) {
    throw workerError('MEMORY_WORKER_INVALID_TOOL_ARGS', 'tool arguments are not valid JSON')
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw workerError('MEMORY_WORKER_INVALID_TOOL_ARGS', 'tool arguments must be a JSON object')
  }
  return parsed as Record<string, unknown>
}

function blocksSummary(blocks: readonly ContentBlock[]): string {
  const texts: string[] = []
  for (const block of blocks) {
    if (block.type === 'text' && block.text.trim() !== '') texts.push(block.text.trim())
  }
  return texts.join('\n').slice(0, 2_000)
}

/**
 * Run one automatic memory worker attempt to completion. The worker edits only
 * the isolated draft directory and returns when the model finishes without
 * tool calls; failures escape for the parent's backoff or parking decision.
 * @param ctx - plugin context carrying the memory service and LLM runtime.
 * @param input - worker kind, model selection, snapshot, draft, bounds, and cancellation.
 * @returns the final plain-text summary.
 */
export async function runMemoryWorker(ctx: Context, input: MemoryWorkerInput): Promise<string> {
  const llm = ctx.get('llm')
  const label = workerLabel(input.kind)
  if (llm === undefined) {
    throw workerError('MEMORY_MODEL_UNAVAILABLE', `the language model service is unavailable for memory ${input.kind}`)
  }
  const { model } = input
  if (model.provider === undefined || model.model === undefined) {
    throw workerError(
      'MEMORY_MODEL_UNAVAILABLE',
      model.source === 'inherited'
        ? 'no session model selection is available for inherited memory work'
        : 'dedicated memory model configuration is incomplete',
    )
  }
  const messages: RequestMessage[] = [{
    role: 'user',
    content: [{ type: 'text', text: userInput(input) }],
  }]
  let toolCalls = 0
  let lastText = ''
  for (let step = 0; step < input.limits.maxSteps; step += 1) {
    input.signal.throwIfAborted()
    const options: GenerateOptions = {
      provider: model.provider,
      model: model.model,
      ...model.reasoningEffort === undefined
        ? {}
        : { reasoningEffort: brandString<ReasoningEffortId>(model.reasoningEffort) },
      system: systemPromptFor(input.kind),
      messages: [...messages],
      tools: [...DRAFT_TOOLS],
      maxTokens: input.limits.maxTokens,
      purpose: purposeFor(input.kind),
      signal: input.signal,
    }
    const assembler = new BlockAssembler()
    try {
      for await (const chunk of llm.stream(options)) {
        input.signal.throwIfAborted()
        assembler.push(chunk)
      }
    } catch (error) {
      if (input.signal.aborted) throw error
      throw error
    }
    const finish = assembler.finish
    if (finish.kind === 'error' || finish.kind === 'aborted') {
      throw LlmError.fromFailure(finish.failure)
    }
    if (finish.kind === 'max-tokens') {
      throw workerError('MEMORY_WORKER_MAX_TOKENS', `${label} response reached the output-token cap`)
    }
    const blocks = assembler.blocks()
    const summary = blocksSummary(blocks)
    if (summary !== '') lastText = summary
    const calls = blocks.filter((block): block is Extract<ContentBlock, { type: 'tool-call' }> => block.type === 'tool-call')
    if (calls.length === 0) return lastText
    messages.push(createAssistantMessage({
      content: blocks,
      source: { provider: model.provider, model: model.model },
    }))
    for (const call of calls) {
      if (toolCalls >= input.limits.maxToolCalls) {
        throw workerError('MEMORY_WORKER_TOOL_BUDGET', `${label} exceeded ${input.limits.maxToolCalls} draft tool calls`)
      }
      toolCalls += 1
      let resultText: string
      let isError = false
      try {
        const args = parseArgs(call.arguments)
        const result = await executeDraftTool(
          ctx,
          input.draftDir,
          input.limits.maxNoteBytes,
          call.name,
          args,
          input.baseNotes,
        )
        resultText = JSON.stringify(result)
      } catch (error) {
        isError = true
        const code = errorCode(error)
        const message = ctx.memory.mask(errorMessage(error))
        resultText = JSON.stringify({
          error: { code: code ?? 'MEMORY_WORKER_FAILED', message },
        })
      }
      messages.push(createToolResultMessage({
        callId: call.id,
        content: [{ type: 'text', text: resultText }],
        isError,
      }))
    }
    if (step === input.limits.maxSteps - 1) {
      throw workerError('MEMORY_WORKER_MAX_STEPS', `${label} exceeded ${input.limits.maxSteps} model steps`)
    }
  }
  throw workerError('MEMORY_WORKER_MAX_STEPS', `${label} exceeded ${input.limits.maxSteps} model steps`)
}
