/**
 * Failure-recovery guard: appends concise, logged corrective context after a
 * model-direct tool call fails because of malformed JSON arguments, invalid
 * schema arguments, a stale edit/hashline anchor, or a rejected patch. It never
 * blocks or rewrites the tool result.
 * @module @deepseek-ai/dsh-tool-recovery
 */

import type { Context } from '@deepseek-ai/cordis'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { ContextFormed } from '@deepseek-ai/dsh-llm'
import type { UserMessage } from '@deepseek-ai/dsh-session'
import type { PostToolDecision, ToolExecution, ToolExecutionResult } from '@deepseek-ai/dsh-tools'

declare module '@deepseek-ai/dsh-llm/types' {
  interface MessageSourceMap {
    'tool-recovery': { kind: 'tool-recovery' } & ContextFormed
  }
}

/** Cordis plugin name used by loader diagnostics. */
export const name = 'tool-recovery'

/** The tool registry service whose post-execute waterfall this guard enriches. */
export const inject = ['tools']

interface RecoveryAdvice {
  readonly summary: string
  readonly text: string
}

const JSON_ARGUMENTS_ADVICE: RecoveryAdvice = {
  summary: 'tool arguments JSON repair',
  text: 'Tool call arguments must be a single valid JSON object. The call did not run because its arguments could not be read as a JSON object. '
    + 'Correct the JSON syntax (braces, quotes, commas) or top-level type, then retry with the corrected call instead of repeating the same arguments.',
}

const SCHEMA_ARGUMENTS_ADVICE: RecoveryAdvice = {
  summary: 'tool argument schema mismatch',
  text: 'The tool rejected its arguments against its declared schema. '
    + 'Fix every field named in the error above, keep the argument types and required fields the schema declares, then retry with corrected arguments instead of repeating the same call.',
}

const EDIT_MISMATCH_ADVICE: RecoveryAdvice = {
  summary: 'edit text did not match',
  text: 'The edit did not match the file\'s current content. Re-read the file, copy the exact text you want to replace '
    + '(include enough surrounding context to make the match unique, or set replace_all), then retry instead of repeating the same old_string.',
}

const EDIT_NOOP_ADVICE: RecoveryAdvice = {
  summary: 'edit would not change the file',
  text: 'The edit would not change the file because old_string and new_string are identical. Provide a different replacement or skip this edit.',
}

const HASHLINE_MISMATCH_ADVICE: RecoveryAdvice = {
  summary: 'hashline anchor mismatch',
  text: 'The file changed since you read it or an anchor no longer matches its line. '
    + 'Copy the updated LINE#HASH anchors marked with ">>>" in the mismatch output above, or re-read the file, then retry with the current anchors.',
}

const HASHLINE_NO_CHANGES_ADVICE: RecoveryAdvice = {
  summary: 'hashline edits made no changes',
  text: 'The hash-anchored edits produced identical file content, so nothing was written. Re-read the file and provide replacement lines that differ from the current lines.',
}

const HASHLINE_INVALID_ADVICE: RecoveryAdvice = {
  summary: 'invalid hashline operation',
  text: 'The hash-anchored edit was rejected before any write. Re-read the file, copy exact LINE#HASH anchors, '
    + 'ensure replace ranges do not overlap and each operation carries lines, then retry with corrected edits.',
}

const HASHLINE_MISSING_FILE_ADVICE: RecoveryAdvice = {
  summary: 'hashline target file missing',
  text: 'The target file does not exist. Verify the path, or create it with append/prepend edits that have no anchor.',
}

const PATCH_REJECTED_ADVICE: RecoveryAdvice = {
  summary: 'patch rejected before changes',
  text: 'The patch was rejected before any change. Re-read the affected files, regenerate the patch from their current content '
    + 'with enough matching context, and retry with a fresh patch instead of reusing the rejected text.',
}

const JSON_PATTERN = /\bjson\b[^\n]*(?:parse|syntax|unexpected|malformed)|unexpected (?:end|token)[^\n]*json/i
const JSON_PATTERN_EXCLUDED_TOOLS = new Set([
  'bash', 'bash_persistent', 'pwsh', 'pwsh_persistent', 'read', 'read_image', 'glob', 'grep',
  'web_fetch', 'web_search', 'todo_write', 'ask_user_question',
])

function contentText(result: Readonly<ToolExecutionResult>): string {
  return result.content.map(block => block.type === 'text' ? block.text : '').join('\n')
}

function adviceFor(exec: ToolExecution, result: Readonly<ToolExecutionResult>): RecoveryAdvice | undefined {
  if (!result.isError) return undefined
  const info = result.error.info
  const code = info?.code
  const message = result.error.message
  const tool = exec.name.toLowerCase()
  const output = contentText(result)

  const jsonFailure = JSON_PATTERN.test(output) || JSON_PATTERN.test(message)
  if ((typeof exec.arguments === 'string' && (code === 'INVALID_ARGS' || code === 'INVALID_TOOL_ARGUMENTS' || jsonFailure))
    || code === 'INVALID_TOOL_ARGUMENTS'
    || (!JSON_PATTERN_EXCLUDED_TOOLS.has(tool) && jsonFailure)) {
    return JSON_ARGUMENTS_ADVICE
  }

  if (tool === 'edit' || tool === 'str_replace_editor') {
    if (code === 'FS_EDIT_NOT_FOUND' || code === 'FS_AMBIGUOUS_EDIT') return EDIT_MISMATCH_ADVICE
    if (code === 'INVALID_ARGS' && /must differ/i.test(message)) return EDIT_NOOP_ADVICE
  }

  if (tool === 'hashline_edit') {
    if (code === 'HASHLINE_MISMATCH') return HASHLINE_MISMATCH_ADVICE
    if (code === 'HASHLINE_NO_CHANGES') return HASHLINE_NO_CHANGES_ADVICE
    if (code === 'HASHLINE_INVALID_REF' || code === 'HASHLINE_OVERLAP' || code === 'HASHLINE_INVALID_EDIT') {
      return HASHLINE_INVALID_ADVICE
    }
    if (code === 'FS_NOT_FOUND') return HASHLINE_MISSING_FILE_ADVICE
  }

  if (tool === 'apply_patch' && (code === 'PATCH_SYNTAX' || code === 'FS_PATCH_MISMATCH')) {
    return PATCH_REJECTED_ADVICE
  }

  if (code === 'INVALID_ARGS') return SCHEMA_ARGUMENTS_ADVICE
  return undefined
}

function recoveryMessage(advice: RecoveryAdvice): UserMessage {
  return createUserMessage({
    content: [{ type: 'text', text: advice.text }],
    source: { kind: 'tool-recovery', form: 'notice', summary: advice.summary },
  })
}

/**
 * Install the failure-recovery listener. Calls without an Agent, nested program
 * calls, and successful results receive no added context.
 * @param ctx - plugin context; listeners are scoped to it and disposed with it.
 */
export function apply(ctx: Context): void {
  ctx.on('tools/post-execute', async (exec, result, next): Promise<PostToolDecision> => {
    const downstream = await next()
    if (!result.isError || exec.agent === undefined || exec.parent !== undefined) return downstream
    const advice = adviceFor(exec, result)
    if (advice === undefined) return downstream
    return {
      ...downstream,
      additionalContexts: [recoveryMessage(advice), ...downstream.additionalContexts ?? []],
    }
  })
}
