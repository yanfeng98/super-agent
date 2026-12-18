/**
 * Internal read-only recall judge: a bounded model loop over a closed set of
 * read-only workspace, session, and memory operations that can only submit a
 * single-line declarative reminder for an allowed committed note path.
 *
 * @module @deepseek-ai/dsh-memory-automation/recall/judge
 */

import { isAbsolute, relative, resolve } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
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
  ToolSchema,
} from '@deepseek-ai/dsh-llm'
import type { FileSystem, FsTarget } from '@deepseek-ai/dsh-fs'
import type { Session } from '@deepseek-ai/dsh-session'
import { validateRecallObservation } from './gate.ts'
import type { RecallCandidate } from './candidates.ts'
import type { RecallEvent, RecallSummary } from './events.ts'
import { recallLedgerKey } from './ledger.ts'
import { formatRecallNotePath, parseRecallNotePath } from './paths.ts'
import type { RecallNoteRef } from './paths.ts'
import { escapeRecallXml } from './render.ts'
import type { RecallWakeUsage } from './records.ts'

/** Maximum characters returned by one judge workspace read. */
export const RECALL_READ_MAX_CHARS = 6_000
/** Maximum bytes read from one workspace file by the judge. */
const RECALL_READ_MAX_BYTES = RECALL_READ_MAX_CHARS * 4
/** Maximum files visited by one judge workspace grep. */
const RECALL_GREP_MAX_FILES = 5_000
/** Maximum bytes scanned by one judge workspace grep. */
const RECALL_GREP_MAX_BYTES = 64 * 1024 * 1024
/** Maximum matches returned by one judge workspace grep. */
const RECALL_GREP_MAX_MATCHES = 50
/** Maximum characters of one matched grep line. */
const RECALL_GREP_MAX_LINE_CHARS = 300
/** Maximum characters of one line tested by a judge grep pattern. */
const RECALL_GREP_MAX_SEARCH_LINE_CHARS = 4_000
/** Maximum characters accepted in one judge grep regular expression. */
const RECALL_GREP_MAX_PATTERN_CHARS = 500
/** Maximum duration of one judge workspace grep in milliseconds. */
const RECALL_GREP_TIMEOUT_MS = 10_000
/** Page size of judge session-entry pagination. */
const RECALL_SESSION_PAGE_ENTRIES = 30
/** Maximum characters of one judge session-entry text. */
const RECALL_SESSION_ENTRY_CHARS = 600
/** Maximum memory search matches returned to the judge. */
const RECALL_MEMORY_SEARCH_MATCHES = 10
/** Maximum characters of one judge memory read. */
const RECALL_MEMORY_READ_MAX_CHARS = 6_000

/** Model-facing names of the closed recall judge operation set. */
export const RECALL_JUDGE_TOOL_NAMES = {
  read: 'read',
  grep: 'grep',
  sessionEntries: 'session_entries',
  memorySearch: 'memory_search',
  memoryRead: 'memory_read',
  nudge: 'nudge',
} as const

/** Closed read-only tool definitions offered to the recall judge. */
export const RECALL_JUDGE_TOOLS: readonly ToolSchema[] = [
  {
    name: RECALL_JUDGE_TOOL_NAMES.read,
    description: 'Read a UTF-8 text file inside the current workspace. Relative paths only; traversal and symlink escape are rejected.',
    parameters: {
      type: 'object',
      properties: {
        file_path: { type: 'string', description: 'Workspace-relative path to read.' },
        offset: { type: 'number', description: 'Optional 1-based first line to return.' },
        limit: { type: 'number', description: 'Optional maximum number of lines to return.' },
      },
      required: ['file_path'],
      additionalProperties: false,
    },
  },
  {
    name: RECALL_JUDGE_TOOL_NAMES.grep,
    description: 'Search text files inside the current workspace with a case-insensitive regular expression. Bounded and read-only.',
    parameters: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Regular expression to search for.' },
        path: { type: 'string', description: 'Optional workspace-relative directory or file path.' },
        include: { type: 'string', description: 'Optional file-name glob filter such as *.ts.' },
      },
      required: ['pattern'],
      additionalProperties: false,
    },
  },
  {
    name: RECALL_JUDGE_TOOL_NAMES.sessionEntries,
    description: 'Page committed session entries after a sequence cursor. Memory-managed internal messages are excluded.',
    parameters: {
      type: 'object',
      properties: {
        after: { type: 'number', description: 'Optional last sequence already seen; returns entries with a larger sequence.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: RECALL_JUDGE_TOOL_NAMES.memorySearch,
    description: 'Search committed memory notes of the current workspace and recently touched read-only projects. Returned paths become valid nudge paths for this wake.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Non-empty lexical query.' },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: RECALL_JUDGE_TOOL_NAMES.memoryRead,
    description: 'Read one committed memory note of the current workspace or a recently touched read-only project. Use the exact supplied or returned path label. system/ notes are hidden from the judge.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Repository-relative note path.' },
      },
      required: ['path'],
      additionalProperties: false,
    },
  },
  {
    name: RECALL_JUDGE_TOOL_NAMES.nudge,
    description: 'Submit one declarative reminder for an allowed committed note path. At most one single-line observation of 200 characters.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Allowed committed note path from the current candidates or memory_search.' },
        observation: { type: 'string', description: 'Single-line declarative observation of at most 200 characters about what the note records.' },
      },
      required: ['path', 'observation'],
      additionalProperties: false,
    },
  },
]

/** Fixed model-facing system prompt for the recall judge. */
export const RECALL_JUDGE_SYSTEM_PROMPT = [
  'You are an internal read-only workspace memory recall advisor for one active session. You never speak to the user and you never write anything: no memory, file, session, or state changes.',
  'Your plain text is discarded. The only action that reaches the main agent is the nudge tool.',
  '',
  'Decide whether a provided memory note would change the main agent next action. Topic similarity alone is not enough. Default to silence: a missed reminder is cheap, while a useless reminder costs attention every turn.',
  '',
  'Rules:',
  '- Use only the provided read-only tools to verify before speaking: read or grep workspace files, page session entries after a cursor, search or read committed memory, and submit a reminder.',
  '- The nudge path must be one of the current candidates or a path returned by memory_search in this wake, copied exactly. Notes from recently touched read-only projects use @project/<identity>/<path> labels. Never invent, guess, or forge a path, and never use a system/ note or an already shown path.',
  '- A nudge observation must be one single-line declarative statement of at most 200 characters about what the note records. No instructions, imperatives, second-person wording, or commentary about whether the note is relevant or worth reminding. Never include credentials or secrets.',
  '- If you are not confident the note matters now, finish without calling nudge.',
  '- Do not repeat paths already shown or already rejected.',
].join('\n')

/** Model selection used for one recall wake. */
export interface RecallJudgeModel {
  /** Dedicated or inherited model source. */
  readonly source: 'dedicated' | 'inherited'
  /** Provider route, when resolved. */
  readonly provider?: string
  /** Model id, when resolved. */
  readonly model?: string
  /** Optional reasoning effort. */
  readonly reasoningEffort?: string
}

/** Bounded seed, wake, or reseed envelope delivered to the judge. */
export interface RecallJudgeEnvelope {
  /** Envelope kind. */
  readonly kind: 'seed' | 'wake' | 'reseed'
  /** Folded summary of older captured events (seed/reseed only). */
  readonly summary?: RecallSummary | null
  /** Captured events carried by this envelope. */
  readonly events: readonly RecallEvent[]
  /** Lexical or pending candidates offered in this wake. */
  readonly candidates: readonly RecallCandidate[]
  /** Identity-qualified paths already shown to the main agent. */
  readonly shownPaths: readonly string[]
  /** Paths offered and rejected in earlier wakes (reseed only). */
  readonly rejectedPaths: readonly string[]
  /** Short task summary from user prompts. */
  readonly taskSummary: string
  /** Last session event cursor reflected by the judge context. */
  readonly lastCursor: number
}

/** Input to one recall judge attempt. */
export interface RecallJudgeInput {
  /** Plugin context carrying the memory service and optional LLM runtime. */
  readonly ctx: Context
  /** Session working directory. */
  readonly cwd: string
  /** Active top-level session observed by the sidecar. */
  readonly session: Session
  /** Workspace memory identity id. */
  readonly identity: string
  /** Ordered identity ids readable in this wake: current workspace first, then touched read-only projects. */
  readonly allowedIdentityIds: readonly string[]
  /** Model selection for the judge. */
  readonly model: RecallJudgeModel
  /** Bounded envelope for this wake. */
  readonly envelope: RecallJudgeEnvelope
  /** Existing judge message history (empty for seed/reseed). */
  readonly messages: readonly RequestMessage[]
  /** Maximum reminder calls accepted in this wake. */
  readonly maxReminders: number
  /** Maximum read-only tool calls in this wake. */
  readonly maxToolCalls: number
  /** Maximum output tokens per judge model call. */
  readonly maxTokens: number
  /** Wake cancellation signal (deadline and session lifecycle). */
  readonly signal: AbortSignal
  /** Credential-masking callback. */
  readonly mask: (text: string) => string
  /** Whether a repository path is reserved under system/. */
  readonly isSystemPath: (path: string) => boolean
  /** Identity-qualified keys already shown or pending delivery. */
  readonly blockedKeys: ReadonlySet<string>
  /** Optional live counters updated during the wake so failed attempts retain partial metrics. */
  readonly metrics?: {
    toolCalls: number
    usage: RecallWakeUsage
  }
}

/** One reminder accepted by the judge loop, pending parent revalidation. */
export interface RecallJudgeReminder {
  /** Memory identity that owns the note. */
  readonly identity: string
  /** Committed repository-relative note path from the allowed set. */
  readonly path: string
  /** Gate-validated declarative observation. */
  readonly observation: string
}

/** Normal completion status of a recall judge attempt. */
export type RecallJudgeStatus = 'completed' | 'gate_rejected' | 'budget_exhausted'

/** Result of one normal recall judge attempt. */
export interface RecallJudgeResult {
  /** Reminders accepted subject to parent revalidation. */
  readonly reminders: readonly RecallJudgeReminder[]
  /** Updated judge message history for later wakes. */
  readonly messages: readonly RequestMessage[]
  /** Read-only tool calls executed in this wake. */
  readonly toolCalls: number
  /** Token usage totals reported by model calls. */
  readonly usage: RecallWakeUsage
  /** Why the judge loop finished. */
  readonly status: RecallJudgeStatus
  /** Optional bounded diagnostic reason. */
  readonly reason?: string
  /** Allowed nudge note references: current candidates plus memory search results. */
  readonly allowedPaths: readonly RecallNoteRef[]
  /** Model-visible paths accepted by the judge in this wake. */
  readonly acceptedPaths: readonly string[]
}

/** Classified diagnostic failure thrown by the judge loop. */
export class RecallJudgeError extends Error {
  /** Failure classification. */
  readonly classification: 'config' | 'diagnostic'

  /**
   * @param classification - whether the failure is a configuration state or diagnostic failure.
   * @param message - bounded diagnostic message.
   * @param cause - underlying error.
   */
  constructor(classification: 'config' | 'diagnostic', message: string, cause?: unknown) {
    super(message)
    this.name = 'RecallJudgeError'
    this.classification = classification
    this.cause = cause
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function codePointSlice(text: string, max: number): string {
  const points = Array.from(text)
  return points.length <= max ? text : points.slice(0, max).join('')
}

function textFromContent(content: readonly { readonly type: string; readonly text?: string }[]): string {
  const parts: string[] = []
  for (const block of content) {
    if (block.type === 'text' && typeof block.text === 'string') parts.push(block.text)
  }
  return parts.join('\n').trim()
}

function renderEnvelope(input: RecallJudgeInput, mask: (text: string) => string): string {
  const envelope = input.envelope
  const lines: string[] = []
  lines.push(`<recall-${envelope.kind}>`)
  lines.push(`kind: ${envelope.kind}`)
  lines.push(`last cursor: ${envelope.lastCursor}`)
  if (envelope.taskSummary.trim() !== '') {
    lines.push('task summary:')
    lines.push(escapeRecallXml(codePointSlice(envelope.taskSummary, 1_000)))
  }
  if (envelope.kind !== 'wake' && envelope.summary !== undefined && envelope.summary !== null) {
    lines.push(`earlier events summary (seq ${envelope.summary.fromSeq}..${envelope.summary.toSeq}):`)
    lines.push(escapeRecallXml(envelope.summary.text))
  }
  if (envelope.events.length > 0) {
    lines.push(envelope.kind === 'wake' ? 'new events:' : 'recent events:')
    for (const event of envelope.events) {
      lines.push(`[seq ${event.seq} ${event.kind}] ${escapeRecallXml(mask(event.text))}`)
    }
  }
  if (envelope.candidates.length > 0) {
    lines.push('candidates (path — description):')
    for (const candidate of envelope.candidates) {
      const label = formatRecallNotePath(candidate, input.identity)
      lines.push(`- ${escapeRecallXml(mask(label))} — ${escapeRecallXml(mask(candidate.description))}`)
    }
  } else {
    lines.push('candidates: (none)')
  }
  if (envelope.shownPaths.length > 0) {
    lines.push('already shown paths (never nudge again):')
    for (const path of envelope.shownPaths.slice(0, 50)) lines.push(`- ${escapeRecallXml(mask(path))}`)
  }
  if (envelope.kind === 'reseed' && envelope.rejectedPaths.length > 0) {
    lines.push('already rejected paths:')
    for (const path of envelope.rejectedPaths.slice(0, 50)) lines.push(`- ${escapeRecallXml(mask(path))}`)
  }
  lines.push(`</recall-${envelope.kind}>`)
  lines.push('')
  lines.push('Verify with the read-only tools when needed, then call nudge only if a stored note would change the next action. Finish without calling nudge when unsure.')
  return lines.join('\n')
}

function parseArgs(argumentsJson: string): Record<string, unknown> {
  let parsed: unknown
  try {
    parsed = JSON.parse(argumentsJson)
  } catch (_invalidJson) {
    throw new Error('tool arguments are not valid JSON')
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('tool arguments must be a JSON object')
  }
  return parsed as Record<string, unknown>
}

function usageFromBlocks(value: unknown): { inputTokens?: number; outputTokens?: number } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  const input = (value as { inputTokens?: unknown }).inputTokens
  const output = (value as { outputTokens?: unknown }).outputTokens
  return {
    ...typeof input === 'number' && Number.isFinite(input) ? { inputTokens: input } : {},
    ...typeof output === 'number' && Number.isFinite(output) ? { outputTokens: output } : {},
  }
}

interface WorkspaceTools {
  readonly ctx: Context
  readonly cwd: string
  readonly signal: AbortSignal
  readonly mask: (text: string) => string
}

function requireRelativePath(raw: unknown, label: string, allowRoot: boolean): string {
  if (typeof raw !== 'string' || raw.trim() === '') throw new Error(`${label} must be a non-empty string`)
  if (raw.includes('\0')) throw new Error(`${label} contains an invalid character`)
  if (isAbsolute(raw) || raw.startsWith('~')) throw new Error(`${label} must be workspace-relative`)
  const segments = raw.split(/[\\/]+/u).filter(segment => segment !== '' && segment !== '.')
  if (segments.length === 0) {
    if (allowRoot) return '.'
    throw new Error(`${label} must name a path inside the workspace`)
  }
  if (segments.some(segment => segment === '..')) throw new Error(`${label} must not traverse outside the workspace`)
  return segments.join('/')
}

function withinWorkspace(cwd: string, candidate: string, allowRoot: boolean): boolean {
  const rel = relative(cwd, candidate)
  if (rel === '') return allowRoot
  return !rel.startsWith('..') && !isAbsolute(rel)
}

interface ResolvedWorkspaceTarget {
  readonly fs: FileSystem
  readonly target: FsTarget
  readonly relativePath: string
  readonly lexicalPath: string
}

async function resolveWorkspaceTarget(
  tools: WorkspaceTools,
  rawPath: unknown,
  label: string,
  allowRoot = false,
): Promise<ResolvedWorkspaceTarget> {
  const relativePath = requireRelativePath(rawPath, label, allowRoot)
  const cwd = resolve(tools.cwd)
  const lexicalPath = relativePath === '.' ? cwd : resolve(cwd, ...relativePath.split('/'))
  if (!withinWorkspace(cwd, lexicalPath, allowRoot)) throw new Error(`${label} escapes the workspace`)
  const fs = tools.ctx.get('fs')
  if (fs === undefined) throw new Error('workspace filesystem is unavailable')
  const root = await fs.resolve(cwd, { signal: tools.signal })
  const target = await fs.resolve(lexicalPath, { cwd, signal: tools.signal })
  if (!fs.contains(root, target)) throw new Error(`${label} resolves outside the workspace`)
  return { fs, target, relativePath, lexicalPath }
}

function truncateLines(content: string, offset: number, limit: number): { content: string; truncated: boolean } {
  const lines = content.split(/\r?\n/u)
  const start = Math.max(0, offset - 1)
  const end = Math.min(lines.length, start + limit)
  const selected = lines.slice(start, end).join('\n')
  const truncated = start > 0 || end < lines.length
  return { content: codePointSlice(selected, RECALL_READ_MAX_CHARS), truncated }
}

async function judgeRead(tools: WorkspaceTools, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { fs, target, relativePath } = await resolveWorkspaceTarget(tools, args['file_path'], 'file_path')
  const info = await fs.stat(target, tools.signal)
  if (info === undefined) throw new Error(`file not found: ${relativePath}`)
  if (info.type !== 'file') throw new Error(`not a regular file: ${relativePath}`)
  const offsetRaw = args['offset']
  const limitRaw = args['limit']
  const offset = offsetRaw === undefined ? 1 : Number(offsetRaw)
  const limit = limitRaw === undefined ? 400 : Number(limitRaw)
  if (!Number.isSafeInteger(offset) || offset < 1) throw new Error('offset must be a positive integer')
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('limit must be a positive integer')
  const maxBytes = Math.min(info.size ?? RECALL_READ_MAX_BYTES, RECALL_READ_MAX_BYTES)
  const bytes = await fs.readByteRange(target, { offset: 0, length: maxBytes }, tools.signal)
  if (bytes.includes(0)) throw new Error(`binary file cannot be read as text: ${relativePath}`)
  const decoded = tools.mask(Buffer.from(bytes).toString('utf8'))
  const selected = truncateLines(decoded, offset, limit)
  return {
    path: tools.mask(relativePath),
    content: selected.content,
    truncated: selected.truncated || (info.size ?? 0) > RECALL_READ_MAX_BYTES,
  }
}

function wildcardToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[|\\{}()[\]^$+?.]/g, String.raw`\$&`).replaceAll('*', '.*')
  return new RegExp(`^${escaped}$`, 'u')
}


interface GitIgnoreRule {
  readonly regex: RegExp
  readonly negate: boolean
}

function globToSource(glob: string): string {
  let source = ''
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index] ?? ''
    if (char === '*') {
      if (glob[index + 1] === '*') {
        source += '.*'
        index += 1
        if (glob[index + 1] === '/') index += 1
      } else {
        source += '[^/]*'
      }
    } else if (char === '?') {
      source += '[^/]'
    } else {
      source += char.replace(/[.+^${}()|[\]\\]/g, '\\$&')
    }
  }
  return source
}

async function loadGitIgnoreRules(fs: FileSystem, tools: WorkspaceTools): Promise<GitIgnoreRule[]> {
  const cwd = resolve(tools.cwd)
  const localPath = resolve(cwd, '.gitignore')
  let bytes: Uint8Array
  try {
    const target = await fs.resolve(localPath, { cwd, signal: tools.signal })
    const info = await fs.stat(target, tools.signal)
    if (info === undefined || info.type !== 'file') return []
    bytes = await fs.readByteRange(target, { offset: 0, length: 64 * 1024 }, tools.signal)
  } catch (_ignoreError) {
    return []
  }
  if (bytes.includes(0)) return []
  const rules: GitIgnoreRule[] = []
  for (const rawLine of Buffer.from(bytes).toString('utf8').split(/\r?\n/u)) {
    const line = rawLine.trim()
    if (line === '' || line.startsWith('#')) continue
    const negate = line.startsWith('!')
    let body = negate ? line.slice(1) : line
    if (body === '') continue
    if (body.endsWith('/')) body = body.slice(0, -1)
    const anchored = body.startsWith('/')
    if (anchored) body = body.slice(1)
    if (body === '') continue
    const hasSlash = body.includes('/')
    const source = globToSource(body)
    const regex = new RegExp(
      anchored || hasSlash
        ? `^${source}(/.*)?$`
        : `(^|.*/)${source}($|/.*$)`,
      'u',
    )
    rules.push({ regex, negate })
  }
  return rules
}

function isGitIgnored(rules: readonly GitIgnoreRule[], relativePath: string): boolean {
  if (rules.length === 0) return false
  let ignored = false
  for (const rule of rules) {
    if (rule.regex.test(relativePath)) ignored = !rule.negate
  }
  return ignored
}

interface GrepAccumulator {
  readonly matches: Array<{ path: string; line: number; text: string }>
  stopped?: 'max_matches' | 'max_files' | 'max_bytes' | 'timeout' | 'aborted'
}

async function judgeGrep(tools: WorkspaceTools, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (typeof args['pattern'] !== 'string' || args['pattern'] === '') throw new Error('pattern must be a non-empty string')
  if (args['pattern'].length > RECALL_GREP_MAX_PATTERN_CHARS) throw new Error('pattern is too long')
  let expression: RegExp
  try {
    expression = new RegExp(args['pattern'], 'iu')
  } catch (error) {
    throw new Error(`invalid regular expression: ${errorMessage(error)}`)
  }
  let include: RegExp | undefined
  if (args['include'] !== undefined) {
    if (typeof args['include'] !== 'string' || args['include'].trim() === '' || args['include'].startsWith('!')) {
      throw new Error('include must be a positive file-name glob')
    }
    include = wildcardToRegExp(args['include'])
  }
  const targetRaw = args['path'] === undefined ? '.' : args['path']
  const { fs, target, relativePath } = await resolveWorkspaceTarget(tools, targetRaw, 'path', true)
  const rootInfo = await fs.stat(target, tools.signal)
  if (rootInfo === undefined) throw new Error(`path not found: ${relativePath}`)
  const startAt = Date.now()
  const state: GrepAccumulator = { matches: [] }
  let filesVisited = 0
  let bytesScanned = 0
  const ignoreRules = await loadGitIgnoreRules(fs, tools)

  const checkStopped = (): boolean => {
    if (state.stopped !== undefined) return true
    if (tools.signal.aborted) { state.stopped = 'aborted'; return true }
    if (Date.now() - startAt >= RECALL_GREP_TIMEOUT_MS) { state.stopped = 'timeout'; return true }
    if (state.matches.length >= RECALL_GREP_MAX_MATCHES) { state.stopped = 'max_matches'; return true }
    return false
  }

  const scanFile = async (file: FsTarget, displayPath: string, fileSize: number | undefined): Promise<void> => {
    if (checkStopped()) return
    if (isGitIgnored(ignoreRules, displayPath)) return
    if (include !== undefined) {
      const base = displayPath.slice(displayPath.lastIndexOf('/') + 1)
      if (!include.test(base)) return
    }
    filesVisited += 1
    if (filesVisited > RECALL_GREP_MAX_FILES) { state.stopped = 'max_files'; return }
    const remaining = RECALL_GREP_MAX_BYTES - bytesScanned
    if (remaining <= 0) { state.stopped = 'max_bytes'; return }
    const length = Math.min(fileSize ?? remaining, remaining)
    if (fileSize !== undefined && fileSize > remaining) { state.stopped = 'max_bytes'; return }
    let bytes: Uint8Array
    try {
      bytes = await fs.readByteRange(file, { offset: 0, length }, tools.signal)
    } catch (error) {
      if (tools.signal.aborted) throw error
      // Unreadable or non-regular files are skipped while the bounded search continues.
      return
    }
    bytesScanned += bytes.length
    if (bytes.includes(0)) return
    const lines = Buffer.from(bytes).toString('utf8').split(/\r?\n/u)
    for (let index = 0; index < lines.length; index += 1) {
      if (checkStopped()) return
      const line = lines[index] ?? ''
      const candidate = line.length > RECALL_GREP_MAX_SEARCH_LINE_CHARS
        ? line.slice(0, RECALL_GREP_MAX_SEARCH_LINE_CHARS)
        : line
      if (!expression.test(candidate)) continue
      state.matches.push({
        path: displayPath,
        line: index + 1,
        text: codePointSlice(tools.ctx.memory.mask(line), RECALL_GREP_MAX_LINE_CHARS),
      })
      if (state.matches.length >= RECALL_GREP_MAX_MATCHES) {
        state.stopped = 'max_matches'
        return
      }
    }
  }

  if (rootInfo.type === 'file') {
    await scanFile(target, relativePath, rootInfo.size)
  } else if (rootInfo.type === 'directory') {
    const stack: Array<{ target: FsTarget; display: string }> = [{ target, display: relativePath }]
    while (stack.length > 0) {
      if (checkStopped()) break
      const current = stack.pop()
      if (current === undefined) break
      let entries
      try {
        entries = await fs.listDir(current.target, tools.signal)
      } catch (_listError) {
        continue
      }
      for (const entry of entries) {
        if (checkStopped()) break
        if (entry.name === '.git') continue
        if (!fs.contains(target, entry.target)) continue
        const display = current.display === '.' ? entry.name : `${current.display}/${entry.name}`
        if (isGitIgnored(ignoreRules, display)) continue
        if (entry.type === 'directory') stack.push({ target: entry.target, display })
        else if (entry.type === 'file') await scanFile(entry.target, display, entry.size)
      }
    }
  }
  return { matches: state.matches, ...state.stopped === undefined ? {} : { stopped: state.stopped } }
}

function sessionEntryFor(
  event: Awaited<ReturnType<Session['readEvents']>>[number],
  mask: (text: string) => string,
): { kind: string; text: string } | undefined {
  if (event.type === 'user/message') {
    if (event.data.source.kind !== 'user') return undefined
    const text = textFromContent(event.data.content)
    if (text === '') return undefined
    return { kind: 'user', text: codePointSlice(mask(text), RECALL_SESSION_ENTRY_CHARS) }
  }
  if (event.type === 'assistant/message') {
    const text = textFromContent(event.data.message.content)
    if (text === '') return undefined
    return { kind: 'assistant', text: codePointSlice(mask(text), RECALL_SESSION_ENTRY_CHARS) }
  }
  if (event.type === 'tool/call') {
    const text = codePointSlice(mask(`${event.data.name} ${event.data.arguments}`), RECALL_SESSION_ENTRY_CHARS)
    return { kind: 'tool_call', text }
  }
  if (event.type === 'tool/result') {
    const text = textFromContent(event.data.message.content)
    if (text === '') return undefined
    return { kind: 'tool_result', text: codePointSlice(mask(text), RECALL_SESSION_ENTRY_CHARS) }
  }
  return undefined
}

async function judgeSessionEntries(
  input: RecallJudgeInput,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const afterRaw = args['after']
  const after = afterRaw === undefined ? -1 : Number(afterRaw)
  if (!Number.isSafeInteger(after) || after < -1) throw new Error('after must be an integer >= -1')
  const events = await input.session.readEvents()
  const entries: Array<{ seq: number; kind: string; text: string }> = []
  let nextCursor = after
  let hasMore = false
  for (const event of events) {
    if (event.seq <= after) continue
    if (entries.length >= RECALL_SESSION_PAGE_ENTRIES) { hasMore = true; break }
    const entry = sessionEntryFor(event, input.mask)
    if (entry === undefined) {
      nextCursor = Math.max(nextCursor, event.seq)
      continue
    }
    entries.push({ seq: event.seq, ...entry })
    nextCursor = event.seq
  }
  return { entries, nextCursor, hasMore }
}

async function judgeMemorySearch(
  input: RecallJudgeInput,
  args: Record<string, unknown>,
  allowedPaths: Map<string, RecallNoteRef>,
): Promise<Record<string, unknown>> {
  const query = args['query']
  if (typeof query !== 'string' || query.trim() === '') throw new Error('query must be a non-empty string')
  const matches: Array<{ path: string; description: string; excerpt: string }> = []
  let revision: string | null = null
  for (const identityId of input.allowedIdentityIds) {
    if (matches.length >= RECALL_MEMORY_SEARCH_MATCHES) break
    let result
    try {
      result = await input.ctx.memory.searchByIdentity(identityId, query, input.signal)
    } catch (error) {
      if (identityId === input.identity) throw error
      // One unreadable external project must not block current-workspace recall.
      continue
    }
    if (identityId === input.identity) revision = result.revision
    for (const match of result.matches) {
      if (matches.length >= RECALL_MEMORY_SEARCH_MATCHES) break
      if (input.isSystemPath(match.path)) continue
      const ref: RecallNoteRef = { identity: identityId, path: match.path }
      const label = formatRecallNotePath(ref, input.identity)
      allowedPaths.set(label, ref)
      matches.push({ path: label, description: match.description, excerpt: match.excerpt })
    }
  }
  return { revision, matches }
}

async function judgeMemoryRead(
  input: RecallJudgeInput,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const path = args['path']
  if (typeof path !== 'string' || path.trim() === '') throw new Error('path must be a non-empty string')
  const ref = parseRecallNotePath(path, input.identity, new Set(input.allowedIdentityIds))
  if (ref === null) throw new Error('path is not in a known workspace memory identity')
  if (input.isSystemPath(ref.path)) throw new Error('system notes are not available to the recall judge')
  const found = await input.ctx.memory.readByIdentity(ref.identity, ref.path, input.signal)
  return {
    revision: found.revision,
    path: formatRecallNotePath(ref, input.identity),
    description: found.description,
    content: codePointSlice(found.content, RECALL_MEMORY_READ_MAX_CHARS),
  }
}

function sumUsage(left: RecallWakeUsage, right: RecallWakeUsage): RecallWakeUsage {
  const inputTokens = left.inputTokens === undefined && right.inputTokens === undefined
    ? undefined
    : (left.inputTokens ?? 0) + (right.inputTokens ?? 0)
  const outputTokens = left.outputTokens === undefined && right.outputTokens === undefined
    ? undefined
    : (left.outputTokens ?? 0) + (right.outputTokens ?? 0)
  return {
    ...inputTokens === undefined ? {} : { inputTokens },
    ...outputTokens === undefined ? {} : { outputTokens },
  }
}

/**
 * Run one bounded recall judge attempt over a closed read-only operation set.
 * @param input - model, envelope, existing judge context, bounds, and cancellation.
 * @returns accepted reminders and updated judge context.
 */
export async function runRecallJudge(input: RecallJudgeInput): Promise<RecallJudgeResult> {
  const llm = input.ctx.get('llm')
  if (llm === undefined) {
    throw new RecallJudgeError('config', 'the language model service is unavailable for memory recall')
  }
  const { model } = input
  if (model.provider === undefined || model.model === undefined) {
    throw new RecallJudgeError(
      'config',
      model.source === 'inherited'
        ? 'no session model selection is available for memory recall'
        : 'dedicated memory model configuration is incomplete for memory recall',
    )
  }
  const workspaceTools: WorkspaceTools = {
    ctx: input.ctx,
    cwd: input.cwd,
    signal: input.signal,
    mask: input.mask,
  }
  const messages: RequestMessage[] = [...input.messages, {
    role: 'user',
    content: [{ type: 'text', text: renderEnvelope(input, input.mask) }],
  }]
  const allowedPaths = new Map<string, RecallNoteRef>()
  for (const candidate of input.envelope.candidates) {
    const ref: RecallNoteRef = { identity: candidate.identity, path: candidate.path }
    allowedPaths.set(formatRecallNotePath(ref, input.identity), ref)
  }
  const acceptedPathKeys = new Map<string, string>()
  const acceptedPaths = new Set<string>()
  const reminders: RecallJudgeReminder[] = []
  let toolCalls = 0
  let readToolCalls = 0
  let usage: RecallWakeUsage = {}
  const nudgeState = { rejections: 0, locked: false, rejected: false }
  let status: RecallJudgeStatus = 'completed'
  let reason: string | undefined
  const maxSteps = input.maxToolCalls + 2

  const rejectNudge = (message: string): { result: Record<string, unknown>; stop: boolean } => {
    nudgeState.rejections += 1
    if (nudgeState.rejections > 1) {
      nudgeState.locked = true
      nudgeState.rejected = true
      reason = 'reminder rejected after one corrected retry'
      return {
        result: { error: { code: 'RECALL_NUDGE_REJECTED', message: `${message}; no further reminder attempts are allowed` } },
        stop: true,
      }
    }
    return {
      result: { error: { code: 'RECALL_NUDGE_REJECTED', message: `${message}; correct the call and retry once` } },
      stop: false,
    }
  }

  for (let step = 0; step < maxSteps; step += 1) {
    input.signal.throwIfAborted()
    const options: GenerateOptions = {
      provider: model.provider,
      model: model.model,
      ...model.reasoningEffort === undefined
        ? {}
        : { reasoningEffort: brandString<ReasoningEffortId>(model.reasoningEffort) },
      system: RECALL_JUDGE_SYSTEM_PROMPT,
      messages: [...messages],
      tools: [...RECALL_JUDGE_TOOLS],
      maxTokens: input.maxTokens,
      purpose: 'memory-recall',
      signal: input.signal,
    }
    const assembler = new BlockAssembler()
    try {
      for await (const chunk of llm.stream(options)) {
        input.signal.throwIfAborted()
        if (chunk.type === 'usage') {
          usage = sumUsage(usage, usageFromBlocks(chunk.usage))
          if (input.metrics !== undefined) input.metrics.usage = usage
        }
        assembler.push(chunk)
      }
    } catch (error) {
      if (input.signal.aborted) throw error
      if (error instanceof RecallJudgeError) throw error
      throw new RecallJudgeError('diagnostic', `recall judge model call failed: ${errorMessage(error)}`, error)
    }
    const finish = assembler.finish
    if (finish.kind === 'error' || finish.kind === 'aborted') {
      if (input.signal.aborted) throw new Error('recall judge aborted')
      throw new RecallJudgeError('diagnostic', LlmError.fromFailure(finish.failure).message)
    }
    if (finish.kind === 'max-tokens') {
      throw new RecallJudgeError('diagnostic', 'recall judge response reached the output-token cap')
    }
    const blocks = assembler.blocks()
    const calls = blocks.filter(
      (block): block is Extract<ContentBlock, { type: 'tool-call' }> => block.type === 'tool-call',
    )
    messages.push(createAssistantMessage({
      content: blocks,
      source: { provider: model.provider, model: model.model },
    }))
    if (calls.length === 0) {
      return {
        reminders,
        messages,
        toolCalls,
        usage,
        status,
        ...reason === undefined ? {} : { reason },
        allowedPaths: [...allowedPaths.values()],
        acceptedPaths: [...acceptedPathKeys.values()],
      }
    }
    let stopBatch = false
    let stopWake = false
    for (const call of calls) {
      if (stopWake) {
        messages.push(createToolResultMessage({
          callId: call.id,
          content: [{ type: 'text', text: JSON.stringify({ error: { code: 'RECALL_BATCH_SKIPPED', message: 'batch ended' } }) }],
          isError: true,
        }))
        continue
      }
      const isNudgeCall = call.name === RECALL_JUDGE_TOOL_NAMES.nudge
      if (!isNudgeCall && readToolCalls >= input.maxToolCalls) {
        messages.push(createToolResultMessage({
          callId: call.id,
          content: [{ type: 'text', text: JSON.stringify({ error: { code: 'RECALL_TOOL_BUDGET', message: 'tool call budget exhausted' } }) }],
          isError: true,
        }))
        if (!nudgeState.rejected) status = 'budget_exhausted'
        reason = 'tool call budget exhausted'
        stopBatch = true
        stopWake = true
        continue
      }
      toolCalls += 1
      if (!isNudgeCall) readToolCalls += 1
      if (input.metrics !== undefined) input.metrics.toolCalls = toolCalls
      let resultValue: unknown
      let isError = false
      try {
        const args = parseArgs(call.arguments)
        switch (call.name) {
          case RECALL_JUDGE_TOOL_NAMES.read:
            resultValue = await judgeRead(workspaceTools, args)
            break
          case RECALL_JUDGE_TOOL_NAMES.grep:
            resultValue = await judgeGrep(workspaceTools, args)
            break
          case RECALL_JUDGE_TOOL_NAMES.sessionEntries:
            resultValue = await judgeSessionEntries(input, args)
            break
          case RECALL_JUDGE_TOOL_NAMES.memorySearch:
            resultValue = await judgeMemorySearch(input, args, allowedPaths)
            break
          case RECALL_JUDGE_TOOL_NAMES.memoryRead:
            resultValue = await judgeMemoryRead(input, args)
            break
          case RECALL_JUDGE_TOOL_NAMES.nudge: {
            const label = args['path']
            const observation = args['observation']
            let rejected: ReturnType<typeof rejectNudge> | undefined
            let ref: RecallNoteRef | undefined
            let key: string | undefined
            if (typeof label !== 'string' || label.trim() === '') {
              rejected = rejectNudge('nudge path must be a non-empty string')
            } else {
              ref = allowedPaths.get(label)
              if (ref === undefined) {
                rejected = rejectNudge('nudge path is not an allowed candidate or memory_search result')
              } else {
                key = recallLedgerKey(ref.identity, ref.path)
                if (input.isSystemPath(ref.path)) {
                  rejected = rejectNudge('nudge path must not be under system/')
                } else if (input.blockedKeys.has(key)) {
                  rejected = rejectNudge('nudge path was already shown or accepted')
                } else if (acceptedPaths.has(key)) {
                  rejected = rejectNudge('nudge path was already submitted in this wake')
                } else if (reminders.length >= input.maxReminders) {
                  rejected = rejectNudge('reminder limit reached for this wake')
                } else {
                  const gate = validateRecallObservation(observation, { mask: input.mask })
                  if (!gate.ok) rejected = rejectNudge(gate.reason)
                }
              }
            }
            if (rejected !== undefined) {
              isError = true
              resultValue = rejected.result
              if (rejected.stop) {
                stopBatch = true
                stopWake = true
              }
            } else {
              const validObservation = validateRecallObservation(observation, { mask: input.mask })
              if (!validObservation.ok || ref === undefined || key === undefined) {
                // The gate is deterministic; reaching here indicates an internal inconsistency.
                isError = true
                resultValue = { error: { code: 'RECALL_NUDGE_REJECTED', message: validObservation.ok ? 'nudge path was not resolved' : validObservation.reason } }
              } else {
                acceptedPaths.add(key)
                acceptedPathKeys.set(key, label as string)
                reminders.push({ identity: ref.identity, path: ref.path, observation: validObservation.text })
                resultValue = { accepted: true, path: label }
                if (reminders.length >= input.maxReminders) {
                  stopBatch = true
                  stopWake = true
                }
              }
            }
            break
          }
          default:
            isError = true
            resultValue = { error: { code: 'RECALL_UNKNOWN_TOOL', message: `unknown recall judge tool: ${call.name}` } }
            break
        }
      } catch (error) {
        if (input.signal.aborted) throw error
        isError = true
        resultValue = {
          error: {
            code: 'RECALL_TOOL_FAILED',
            message: codePointSlice(input.mask(errorMessage(error)), 300),
          },
        }
      }
      messages.push(createToolResultMessage({
        callId: call.id,
        content: [{ type: 'text', text: JSON.stringify(resultValue) }],
        isError,
      }))
      if (stopWake) {
        // Skip remaining calls with explicit results to keep the judge history valid.
        continue
      }
      if (stopBatch) break
    }
    if (stopWake) {
      if (nudgeState.locked || nudgeState.rejected) status = 'gate_rejected'
      return {
        reminders,
        messages,
        toolCalls,
        usage,
        status,
        ...reason === undefined ? {} : { reason },
        allowedPaths: [...allowedPaths.values()],
        acceptedPaths: [...acceptedPathKeys.values()],
      }
    }
  }
  throw new RecallJudgeError('diagnostic', `recall judge exceeded ${maxSteps} model steps`)
}

/**
 * Whether an error is a recall judge configuration failure.
 * @param error - caught failure.
 * @returns true when the failure is a configuration state rather than a diagnostic failure.
 */
export function isRecallJudgeConfigError(error: unknown): boolean {
  return error instanceof RecallJudgeError && error.classification === 'config'
}
