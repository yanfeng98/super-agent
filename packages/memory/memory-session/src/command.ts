/**
 * Human-facing `/memory` command: inspect the current workspace memory
 * repository, view model and job status, trigger reflection, and retry parked
 * jobs without a model round trip.
 *
 * @module @deepseek-ai/dsh-memory-session/command
 */

import type { Context } from '@deepseek-ai/cordis'
import type { CommandInvocation, CommandResult } from '@deepseek-ai/dsh-commands'
import { MemoryError } from '@deepseek-ai/dsh-memory'
import type { MemoryJobView, MemoryModelStatus } from '@deepseek-ai/dsh-memory'
import type {} from '@deepseek-ai/dsh-working-directory'
import { isTopLevelMemorySession } from './eligibility.ts'

const USAGE = 'Usage: /memory [status|list|search <query>|open|reflect [sessionId]|dream|retry [jobId]|jobs]'

type MemoryCommand =
  | { readonly kind: 'status' }
  | { readonly kind: 'list' }
  | { readonly kind: 'search'; readonly query: string }
  | { readonly kind: 'open' }
  | { readonly kind: 'reflect'; readonly sessionId?: string }
  | { readonly kind: 'dream' }
  | { readonly kind: 'retry'; readonly jobId?: string }
  | { readonly kind: 'jobs' }
  | { readonly kind: 'invalid'; readonly text: string }

function invalid(text: string): MemoryCommand {
  return { kind: 'invalid', text }
}

function parseMemoryCommand(rawInput: string): MemoryCommand {
  const input = rawInput.trim()
  if (input === '') return { kind: 'status' }
  const match = /^(\S+)(?:\s+([\s\S]*))?$/u.exec(input)
  /* v8 ignore next 2 -- the non-empty trimmed input always matches the first group */
  if (match === null) return { kind: 'status' }
  const name = (match[1] ?? '').toLowerCase()
  const rest = (match[2] ?? '').trim()
  switch (name) {
    case 'status':
      return rest === '' ? { kind: 'status' } : invalid(`/memory status takes no arguments.\n${USAGE}`)
    case 'list':
      return rest === '' ? { kind: 'list' } : invalid(`/memory list takes no arguments.\n${USAGE}`)
    case 'open':
      return rest === '' ? { kind: 'open' } : invalid(`/memory open takes no arguments.\n${USAGE}`)
    case 'jobs':
      return rest === '' ? { kind: 'jobs' } : invalid(`/memory jobs takes no arguments.\n${USAGE}`)
    case 'search':
      return rest === '' ? invalid(`/memory search requires a non-empty query.\n${USAGE}`) : { kind: 'search', query: rest }
    case 'reflect': {
      if (rest === '') return { kind: 'reflect' }
      return /^\S+$/u.test(rest)
        ? { kind: 'reflect', sessionId: rest }
        : invalid(`/memory reflect accepts at most one session id.\n${USAGE}`)
    }
    case 'dream':
      return rest === '' ? { kind: 'dream' } : invalid(`/memory dream takes no arguments.\n${USAGE}`)
    case 'retry': {
      if (rest === '') return { kind: 'retry' }
      return /^\S+$/u.test(rest)
        ? { kind: 'retry', jobId: rest }
        : invalid(`/memory retry accepts at most one job id.\n${USAGE}`)
    }
    default:
      return invalid(`Unknown /memory subcommand "${name}".\n${USAGE}`)
  }
}

function memoryFailure(ctx: Context, error: MemoryError): CommandResult {
  let hint: string
  switch (error.code) {
    case 'MEMORY_IDENTITY_UNAVAILABLE':
      hint = 'Check that the session working directory exists and is readable, then retry.'
      break
    case 'MEMORY_CREDENTIAL_REJECTED':
      hint = `Remove the recognized credential pattern (${(error.categories ?? []).join(', ') || 'credential'}) and retry.`
      break
    case 'MEMORY_INVALID_PATH':
      hint = 'Use a repository-relative .md path without traversal, reserved segments, or absolute paths.'
      break
    case 'MEMORY_INVALID_NOTE':
      hint = 'Include YAML frontmatter with a non-empty description and valid note text.'
      break
    case 'MEMORY_NOTE_TOO_LARGE':
      hint = 'Shorten the note below the configured byte limit, then retry.'
      break
    case 'MEMORY_LOCK_TIMEOUT':
      hint = 'Another memory write is in progress. Wait for it to finish and retry.'
      break
    case 'MEMORY_GIT_FAILED':
      hint = 'Check that git is available and the memory repository is readable, then retry.'
      break
    case 'MEMORY_NOTE_NOT_FOUND':
      hint = 'Check the committed note path with /memory list, then retry.'
      break
    case 'MEMORY_CONFLICT':
      hint = 'The memory repository changed. Reload the notes and retry.'
      break
    case 'MEMORY_AUTOMATION_UNAVAILABLE':
      hint = 'Mount @deepseek-ai/dsh-memory-automation in this profile to run reflection or retry jobs.'
      break
    case 'MEMORY_SESSION_UNAVAILABLE':
      hint = 'Use a top-level session of this workspace that is still available; missing, stored-unavailable, or subagent sessions cannot be reflected.'
      break
    case 'MEMORY_JOB_NOT_FOUND':
      hint = 'Check /memory jobs for the parked job id and retry.'
      break
    case 'MEMORY_JOB_NOT_RETRYABLE':
      hint = 'Only parked or backed-off jobs can be retried; check /memory jobs for its state.'
      break
    case 'MEMORY_QUEUE_FULL':
      hint = 'Wait for queued or running memory jobs to finish, then retry.'
      break
    case 'MEMORY_MODEL_UNAVAILABLE':
      hint = 'Configure the memory model or provider and retry the job.'
      break
    case 'MEMORY_INVALID_REQUEST':
    case 'MEMORY_INVALID_WRITER':
    case 'MEMORY_INVALID_CONFIG':
    case 'MEMORY_WORKER_FAILED':
      hint = 'Check the command arguments, memory configuration, and memory repository, then retry.'
      break
    /* v8 ignore next 2 -- MemoryErrorCode is closed and every member is handled above */
    default:
      hint = 'Check the memory repository and retry.'
  }
  return {
    kind: 'error',
    text: `${ctx.memory.mask(error.message)}\n${hint}`,
  }
}

function modelLine(model: MemoryModelStatus): string {
  let selection = 'unresolved'
  if (model.provider !== undefined && model.model !== undefined) {
    const effort = model.reasoningEffort === undefined ? '' : ` (${model.reasoningEffort})`
    selection = `${model.provider}/${model.model}${effort}`
  }
  const source = model.source === 'dedicated' ? 'dedicated' : 'inherited'
  const availability = model.available ? 'available' : `degraded: ${model.degradation ?? 'unavailable'}`
  return `Model: ${selection} (${source}) — ${availability}`
}

function jobLine(job: MemoryJobView): string {
  const parts = [
    `${job.id.slice(0, 8)} ${job.kind} ${job.state}`,
    `trigger=${job.trigger}`,
    `attempts=${job.attempts}/${job.maxAttempts}`,
    `model=${job.modelSource}${job.provider === undefined || job.model === undefined ? '' : ` ${job.provider}/${job.model}`}`,
  ]
  if (job.sessionId !== undefined) parts.push(`session=${job.sessionId}`)
  if (job.resultRevision !== undefined) parts.push(`revision=${job.resultRevision}`)
  if (job.error !== undefined) parts.push(`error=${job.error.code}: ${job.error.message}`)
  return `- ${parts.join(' ')}`
}

async function executeMemoryCommand(ctx: Context, invocation: CommandInvocation): Promise<CommandResult> {
  if (!isTopLevelMemorySession(invocation.agent.session)) {
    return { kind: 'error', text: 'The /memory command is available only in top-level sessions.' }
  }
  const command = parseMemoryCommand(invocation.rawInput)
  if (command.kind === 'invalid') return { kind: 'error', text: command.text }
  let cwd: string
  try {
    cwd = ctx.workingDirectory.get(invocation.agent.session)
  } catch (error) {
    const fallback = invocation.agent.session.header.cwd
    if (fallback === undefined) {
      return {
        kind: 'error',
        text: ctx.memory.mask(
          `Memory workspace directory is unavailable: ${error instanceof Error ? error.message : String(error)}\n`
          + 'Check that the session working directory exists and is readable, then retry.',
        ),
      }
    }
    cwd = fallback
  }
  const sessionId = String(invocation.agent.session.id)
  try {
    switch (command.kind) {
      case 'status': {
        const snapshot = await ctx.memory.snapshot(cwd, invocation.signal)
        const automation = await ctx.memory.automationStatus(cwd, sessionId, invocation.signal)
        const system = snapshot.notes.filter(note => note.path.startsWith('system/')).length
        const external = snapshot.notes.length - system
        const lines = [
          'Workspace memory',
          `Identity: ${snapshot.identity.id}`,
          `Repository: ${snapshot.identity.repositoryPath}`,
          `Revision: ${snapshot.revision ?? 'none'}`,
          `Notes: ${snapshot.notes.length} (${system} system, ${external} external)`,
          modelLine(automation.model),
        ]
        if (automation.model.source === 'inherited') {
          lines.push('Cost notice: background memory work inherits this session model and may add model usage.')
        }
        if (automation.degraded !== undefined) lines.push(`Degraded: ${automation.degraded}`)
        if (automation.notice !== undefined) lines.push(`Notice: ${automation.notice.text}`)
        if (automation.jobs.length === 0) {
          lines.push('Jobs: none')
        } else {
          lines.push(`Jobs: ${automation.jobs.length}`)
          lines.push(...automation.jobs.slice(0, 10).map(jobLine))
        }
        if (snapshot.revision === null) {
          lines.push('No committed memory yet; the repository is created on the first memory write.')
        }
        lines.push('', `Commands: ${USAGE}`)
        return { kind: 'success', text: lines.join('\n') }
      }
      case 'list': {
        const result = await ctx.memory.list(cwd, invocation.signal)
        if (result.notes.length === 0) {
          return { kind: 'success', text: 'No committed memory notes.' }
        }
        return {
          kind: 'success',
          text: [
            `Workspace memory notes (revision ${result.revision ?? 'none'}):`,
            ...result.notes.map(note => `${note.path} — ${note.description}`),
          ].join('\n'),
        }
      }
      case 'search': {
        const result = await ctx.memory.search(cwd, command.query, invocation.signal)
        const query = ctx.memory.mask(command.query)
        if (result.matches.length === 0) {
          return { kind: 'success', text: `No memory notes match "${query}".` }
        }
        return {
          kind: 'success',
          text: [
            `Workspace memory search for "${query}" (revision ${result.revision ?? 'none'}):`,
            ...result.matches.flatMap(match => [
              `${match.path} — ${match.description}`,
              `  ${match.excerpt.replace(/\s+/gu, ' ').trim()}`,
            ]),
          ].join('\n'),
        }
      }
      case 'open': {
        const identity = await ctx.memory.resolveIdentity(cwd, invocation.signal)
        return {
          kind: 'success',
          text: [
            `Memory repository: ${identity.repositoryPath}`,
            `Runtime state: ${identity.runtimePath}`,
            'Only committed HEAD is authoritative; inspect or edit the repository with git or a file browser.',
          ].join('\n'),
        }
      }
      case 'reflect': {
        const targetSession = command.sessionId ?? sessionId
        const job = await ctx.memory.requestReflection(cwd, targetSession)
        return {
          kind: 'success',
          text: `Reflection ${job.id} is ${job.state} for session ${targetSession} (${job.trigger}). Check /memory jobs for status and failures.`,
        }
      }
      case 'dream': {
        const job = await ctx.memory.requestDream(cwd, sessionId)
        return {
          kind: 'success',
          text: `Dream consolidation ${job.id} is ${job.state} (${job.trigger}). Check /memory jobs for status and failures.`,
        }
      }
      case 'retry': {
        const job = await ctx.memory.retryMemoryJob(cwd, command.jobId)
        return {
          kind: 'success',
          text: `Retried memory job ${job.id}: now ${job.state} (attempts ${job.attempts}/${job.maxAttempts}). Check /memory jobs for status.`,
        }
      }
      case 'jobs': {
        const automation = await ctx.memory.automationStatus(cwd, sessionId, invocation.signal)
        if (automation.jobs.length === 0) return { kind: 'success', text: 'No memory jobs.' }
        return {
          kind: 'success',
          text: [
            `Memory jobs (${automation.jobs.length}):`,
            ...automation.jobs.map(jobLine),
          ].join('\n'),
        }
      }
      /* v8 ignore next 2 -- MemoryCommand is closed and invalid is handled above */
      default:
        return { kind: 'error', text: USAGE }
    }
  } catch (error) {
    if (invocation.signal.aborted) return { kind: 'error', text: 'Memory command cancelled.' }
    if (error instanceof MemoryError) return memoryFailure(ctx, error)
    throw error
  }
}

/**
 * Register `/memory` when the composition provides the commands registry.
 * @param ctx - plugin context carrying memory, working directory, and commands services.
 */
export function registerMemoryCommand(ctx: Context): void {
  ctx.inject(['commands'], (scope) => {
    scope.commands.register({
      name: 'memory',
      description: 'Inspect and control the current workspace memory repository',
      input: { hint: '[status|list|search <query>|open|reflect [sessionId]|dream|retry [jobId]|jobs]' },
      handler: invocation => executeMemoryCommand(ctx, invocation),
    })
  })
}
