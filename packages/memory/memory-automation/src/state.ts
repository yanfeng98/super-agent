/**
 * Fail-closed durable state reading and atomic writing for one workspace
 * identity's automatic memory jobs and notices.
 *
 * @module @deepseek-ai/dsh-memory-automation/state
 */

import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { MemoryJobKind, MemoryJobState, MemoryJobTrigger } from '@deepseek-ai/dsh-memory'
import type { PersistedFactsDelta, PersistedJob, PersistedNotice, PersistedState } from './types.ts'

/** File name holding one identity's automation state. */
export const STATE_FILE = 'automation.json'

const JOB_STATES: ReadonlySet<string> = new Set<MemoryJobState>(['queued', 'running', 'backoff', 'parked', 'completed'])
const JOB_KINDS: ReadonlySet<string> = new Set<MemoryJobKind>(['reflection', 'facts', 'dream'])
const TRIGGERS: ReadonlySet<string> = new Set<MemoryJobTrigger>(['steps', 'compaction', 'manual', 'turns', 'idle', 'close'])
const MAX_JOBS = 500
const MAX_NOTICES_PER_SESSION = 20
const MAX_PENDING_FACTS_PER_SESSION = 4096
/** Maximum persisted job, delta, or notice character length accepted by the durable state reader. */
export const MAX_PERSISTED_TEXT_CHARS = 1_000_000
const MAX_STRING = MAX_PERSISTED_TEXT_CHARS
const JOB_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/u

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stringField(record: Record<string, unknown>, key: string, max = 2_000): string | undefined {
  const value = record[key]
  if (value === undefined) return undefined
  if (typeof value !== 'string' || value.length > max) throw new Error(`automation state field ${key} is invalid`)
  return value
}

function optionalString(record: Record<string, unknown>, key: string, max = 2_000): string | undefined {
  const value = stringField(record, key, max)
  return value === undefined || value === '' ? undefined : value
}

function numberField(record: Record<string, unknown>, key: string, optional: boolean): number | undefined {
  const value = record[key]
  if (value === undefined) {
    if (optional) return undefined
    throw new Error(`automation state field ${key} is required`)
  }
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`automation state field ${key} is invalid`)
  }
  return value
}

function parseJob(raw: unknown): PersistedJob {
  if (!isRecord(raw)) throw new Error('automation job record is not an object')
  const id = optionalString(raw, 'id', 200)
  const state = stringField(raw, 'state')
  const trigger = stringField(raw, 'trigger')
  const kind = stringField(raw, 'kind')
  const modelSource = stringField(raw, 'modelSource')
  if (id === undefined || !JOB_ID_PATTERN.test(id) || kind === undefined || !JOB_KINDS.has(kind)) {
    throw new Error('automation job identity or kind is invalid')
  }
  if (state === undefined || !JOB_STATES.has(state)) throw new Error('automation job state is invalid')
  if (trigger === undefined || !TRIGGERS.has(trigger)) throw new Error('automation job trigger is invalid')
  let validPair: boolean
  if (kind === 'facts') validPair = trigger === 'turns'
  else if (kind === 'dream') validPair = trigger === 'idle' || trigger === 'close' || trigger === 'manual'
  else validPair = trigger === 'steps' || trigger === 'compaction' || trigger === 'manual'
  if (!validPair) throw new Error('automation job kind and trigger disagree')
  if (modelSource !== 'dedicated' && modelSource !== 'inherited') throw new Error('automation job model source is invalid')
  const errorRaw = raw['error']
  let error: PersistedJob['error']
  if (errorRaw !== undefined) {
    if (!isRecord(errorRaw)) throw new Error('automation job error is invalid')
    const code = optionalString(errorRaw, 'code', 200)
    const message = stringField(errorRaw, 'message', 2_000)
    if (code === undefined || message === undefined) throw new Error('automation job error fields are invalid')
    error = { code, message }
  }
  const baseRevision = raw['baseRevision']
  if (baseRevision !== undefined && baseRevision !== null && !validRevision(baseRevision)) {
    throw new Error('automation job base revision is invalid')
  }
  const rawResultRevision = raw['resultRevision']
  if (rawResultRevision !== undefined && !validRevision(rawResultRevision)) {
    throw new Error('automation job result revision is invalid')
  }
  const resultRevision = typeof rawResultRevision === 'string' ? rawResultRevision : undefined
  const requiresPrompt = raw['requiresPrompt']
  if (requiresPrompt !== undefined && requiresPrompt !== true) throw new Error('automation job prompt gate is invalid')
  const job: PersistedJob = {
    id,
    kind: kind as MemoryJobKind,
    state: state as MemoryJobState,
    trigger: trigger as MemoryJobTrigger,
    ...optionalField('sessionId', optionalString(raw, 'sessionId', 200)),
    ...optionalField('turnId', optionalString(raw, 'turnId', 200)),
    createdAt: numberField(raw, 'createdAt', false) as number,
    updatedAt: numberField(raw, 'updatedAt', false) as number,
    attempts: numberField(raw, 'attempts', false) as number,
    maxAttempts: numberField(raw, 'maxAttempts', false) as number,
    ...optionalField('nextAttemptAt', numberField(raw, 'nextAttemptAt', true)),
    ...baseRevision === undefined ? {} : { baseRevision: baseRevision as string | null },
    ...optionalField('resultRevision', resultRevision),
    ...optionalField('changedNotes', numberField(raw, 'changedNotes', true)),
    ...error === undefined ? {} : { error },
    modelSource,
    ...optionalField('provider', optionalString(raw, 'provider', 200)),
    ...optionalField('model', optionalString(raw, 'model', 500)),
    ...optionalField('reasoningEffort', optionalString(raw, 'reasoningEffort', 200)),
    ...requiresPrompt === true ? { requiresPrompt: true } : {},
    ...optionalField('input', optionalString(raw, 'input', MAX_STRING)),
  }
  return job
}

function validRevision(value: unknown): boolean {
  return typeof value === 'string' && /^[0-9a-f]{40}$/u.test(value)
}

function optionalField<K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } {
  return value === undefined ? {} : { [key]: value } as { [P in K]?: V }
}

function parseFactsDelta(raw: unknown): PersistedFactsDelta {
  if (!isRecord(raw)) throw new Error('automation pending facts delta is invalid')
  const turnId = optionalString(raw, 'turnId', 200)
  const text = stringField(raw, 'text', MAX_STRING)
  if (turnId === undefined || text === undefined || text === '') {
    throw new Error('automation pending facts delta fields are invalid')
  }
  return {
    turnId,
    text,
    createdAt: numberField(raw, 'createdAt', false) as number,
  }
}

function parsePendingFacts(raw: unknown): Record<string, PersistedFactsDelta[]> {
  if (raw === undefined) return {}
  if (!isRecord(raw)) throw new Error('automation state pending facts are invalid')
  const pendingFacts: Record<string, PersistedFactsDelta[]> = {}
  for (const [sessionId, value] of Object.entries(raw)) {
    if (!Array.isArray(value) || value.length > MAX_PENDING_FACTS_PER_SESSION) {
      throw new Error('automation pending facts list is invalid')
    }
    const deltas = value.map(parseFactsDelta)
    const turns = new Set<string>()
    for (const delta of deltas) {
      if (turns.has(delta.turnId)) throw new Error('automation pending facts contain duplicate turns')
      turns.add(delta.turnId)
    }
    pendingFacts[sessionId] = deltas
  }
  return pendingFacts
}

function parseNotice(raw: unknown): PersistedNotice {
  if (!isRecord(raw)) throw new Error('automation notice record is invalid')
  const id = optionalString(raw, 'id', 200)
  const kind = stringField(raw, 'kind')
  const text = stringField(raw, 'text', 2_000)
  if (id === undefined || (kind !== 'inherited-cost' && kind !== 'recall-config' && kind !== 'recall-gate')
    || text === undefined) {
    throw new Error('automation notice fields are invalid')
  }
  const acknowledged = raw['acknowledged']
  if (typeof acknowledged !== 'boolean') throw new Error('automation notice acknowledgement is invalid')
  return {
    id,
    kind,
    text,
    createdAt: numberField(raw, 'createdAt', false) as number,
    acknowledged,
  }
}

/**
 * Validate one untrusted durable state document. Any structural violation
 * rejects the whole document so recovery never guesses at partial jobs.
 * @param raw - parsed JSON value.
 * @returns validated state with normalized records.
 */
export function parsePersistedState(raw: unknown): PersistedState {
  if (!isRecord(raw) || raw['version'] !== 1) throw new Error('automation state version is unsupported')
  const rawJobs = raw['jobs']
  if (!Array.isArray(rawJobs) || rawJobs.length > MAX_JOBS) throw new Error('automation state jobs are invalid')
  const jobs = rawJobs.map(parseJob)
  const ids = new Set<string>()
  for (const job of jobs) {
    if (ids.has(job.id)) throw new Error('automation state contains duplicate job identities')
    ids.add(job.id)
  }
  const rawNotices = raw['notices']
  if (!isRecord(rawNotices)) throw new Error('automation state notices are invalid')
  const notices: Record<string, PersistedNotice[]> = {}
  for (const [sessionId, value] of Object.entries(rawNotices)) {
    if (!Array.isArray(value) || value.length > MAX_NOTICES_PER_SESSION) {
      throw new Error('automation state notice list is invalid')
    }
    notices[sessionId] = value.map(parseNotice)
  }
  const rawSteps = raw['sessionSteps']
  if (!isRecord(rawSteps)) throw new Error('automation state session steps are invalid')
  const sessionSteps: Record<string, number> = {}
  for (const [sessionId, value] of Object.entries(rawSteps)) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
      throw new Error('automation state session step count is invalid')
    }
    sessionSteps[sessionId] = value
  }
  const pendingFacts = parsePendingFacts(raw['pendingFacts'])
  const rawLastDreamAt = raw['lastDreamAt']
  let lastDreamAt: number | undefined
  if (rawLastDreamAt !== undefined) {
    if (typeof rawLastDreamAt !== 'number' || !Number.isSafeInteger(rawLastDreamAt) || rawLastDreamAt < 0) {
      throw new Error('automation state dream timestamp is invalid')
    }
    lastDreamAt = rawLastDreamAt
  }
  return {
    version: 1,
    jobs,
    notices,
    sessionSteps,
    pendingFacts,
    ...lastDreamAt === undefined ? {} : { lastDreamAt },
  }
}

/**
 * Create a fresh empty durable state.
 * @returns empty state with no jobs, notices, session step marks, or pending facts.
 */
export function emptyState(): PersistedState {
  return { version: 1, jobs: [], notices: {}, sessionSteps: {}, pendingFacts: {} }
}

/** Result of reading one identity's state file. */
export type StateLoadResult =
  | { readonly kind: 'loaded'; readonly state: PersistedState; readonly recovered: boolean }
  | { readonly kind: 'corrupt'; readonly quarantinedPath: string; readonly reason: string }

/**
 * Read and validate one identity's durable state. A malformed file is moved
 * aside as quarantined evidence and reported so the caller can surface the
 * closed failure instead of loading partial jobs.
 * @param runtimePath - identity runtime directory.
 * @returns loaded state, or the corruption outcome.
 */
export async function loadState(runtimePath: string): Promise<StateLoadResult> {
  const file = join(runtimePath, STATE_FILE)
  let text: string
  try {
    text = await readFile(file, 'utf8')
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error
      ? (error as { code?: unknown }).code
      : undefined
    if (code === 'ENOENT') return { kind: 'loaded', state: emptyState(), recovered: false }
    throw error
  }
  try {
    const parsed: unknown = JSON.parse(text)
    const state = parsePersistedState(parsed)
    const recovered = state.jobs.some(job => job.state === 'running')
    return { kind: 'loaded', state, recovered }
  } catch (error) {
    const quarantinedPath = join(runtimePath, `automation.corrupt-${Date.now()}.json`)
    await rename(file, quarantinedPath).catch((_renameError: unknown) => {
      // The corrupt file remains in place; the runtime already fails closed with empty state.
    })
    return {
      kind: 'corrupt',
      quarantinedPath,
      reason: error instanceof Error ? error.message : String(error),
    }
  }
}

/**
 * Atomically write one identity's durable state.
 * @param runtimePath - identity runtime directory.
 * @param state - validated state to persist.
 */
export async function saveState(runtimePath: string, state: PersistedState): Promise<void> {
  const file = join(runtimePath, STATE_FILE)
  await mkdir(dirname(file), { recursive: true })
  const temp = join(runtimePath, `.automation-${process.pid}-${randomUUID()}.tmp`)
  await writeFile(temp, `${JSON.stringify(state)}\n`, 'utf8')
  await rename(temp, file)
}
