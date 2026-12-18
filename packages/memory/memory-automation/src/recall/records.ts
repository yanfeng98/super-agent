/**
 * Bounded, redacted local wake records for the read-only recall sidecar.
 *
 * @module @deepseek-ai/dsh-memory-automation/recall/records
 */

import { randomUUID } from 'node:crypto'
import { appendFile, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/** Relative path of the wake record stream under an identity runtime directory. */
export const RECALL_WAKE_RECORDS_PATH = join('recall', 'wakes.ndjson')
/** Maximum characters in one serialized wake record line. */
export const MAX_WAKE_RECORD_CHARS = 2_000
/** Maximum bytes retained in the wake record stream before old records are dropped. */
export const MAX_WAKE_LOG_BYTES = 256 * 1024
/** Maximum records retained when the wake log is trimmed. */
export const MAX_WAKE_RECORDS = 200

/** Outcome status recorded for one recall wake. */
export type RecallWakeStatus =
  | 'delivered'
  | 'silent'
  | 'gate_rejected'
  | 'slot_busy'
  | 'timeout'
  | 'model_unavailable'
  | 'error'
  | 'cancelled'
  | 'closed'
  | 'budget_exhausted'

/** Usage totals reported by one wake's model calls. */
export interface RecallWakeUsage {
  /** Input tokens reported by the adapter. */
  readonly inputTokens?: number
  /** Output tokens reported by the adapter. */
  readonly outputTokens?: number
}

/** Fields of one wake record before redaction and bounding. */
export interface RecallWakeRecordInput {
  /** Outcome status of the wake. */
  readonly status: RecallWakeStatus
  /** Bounded diagnostic reason; credentials and workspace paths are redacted. */
  readonly reason?: string
  /** Model provider route used for the judge. */
  readonly provider?: string
  /** Model id used for the judge. */
  readonly model?: string
  /** First session event cursor reflected by the wake. */
  readonly cursorFrom: number
  /** Last session event cursor reflected by the wake. */
  readonly cursorTo: number
  /** Read-only judge tool calls executed in this wake. */
  readonly toolCalls: number
  /** Elapsed milliseconds from admission to finish. */
  readonly elapsedMs: number
  /** Milliseconds spent waiting for a machine-wide wake lease. */
  readonly waitMs: number
  /** Token usage totals reported by model calls. */
  readonly usage?: RecallWakeUsage
  /** Repository-relative source paths accepted or considered in the wake. */
  readonly paths?: readonly string[]
  /** Number of lexical candidates offered before judgement. */
  readonly candidateCount?: number
}

function codePointSlice(text: string, max: number): string {
  const points = Array.from(text)
  return points.length <= max ? text : points.slice(0, max).join('')
}

function boundedNumber(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value) || value < 0) return undefined
  return Math.round(value)
}

/**
 * Build one bounded, credential- and workspace-redacted wake record object.
 * @param record - raw wake fields.
 * @param mask - credential-masking callback.
 * @param workspacePaths - workspace, identity, memory, and runtime paths replaced by a placeholder.
 * @returns the bounded record ready for JSON serialization.
 */
export function boundRecallWakeRecord(
  record: RecallWakeRecordInput,
  mask: (text: string) => string,
  workspacePaths?: string | readonly string[],
): Record<string, unknown> {
  const paths = (typeof workspacePaths === 'string' ? [workspacePaths] : workspacePaths ?? [])
    .filter(path => path !== '')
    .sort((left, right) => right.length - left.length)
  const sanitize = (text: string, max: number): string => {
    let redacted = mask(text)
    for (const path of paths) {
      redacted = redacted.split(path).join('<workspace>')
    }
    return codePointSlice(redacted, max)
  }
  const entry: Record<string, unknown> = {
    status: record.status,
    cursorFrom: Number.isSafeInteger(record.cursorFrom) ? record.cursorFrom : -1,
    cursorTo: Number.isSafeInteger(record.cursorTo) ? record.cursorTo : -1,
    toolCalls: boundedNumber(record.toolCalls) ?? 0,
    elapsedMs: boundedNumber(record.elapsedMs) ?? 0,
    waitMs: boundedNumber(record.waitMs) ?? 0,
  }
  if (record.reason !== undefined && record.reason.trim() !== '') {
    entry['reason'] = sanitize(record.reason.trim(), 300)
  }
  if (record.provider !== undefined && record.provider.trim() !== '') {
    entry['provider'] = sanitize(record.provider.trim(), 120)
  }
  if (record.model !== undefined && record.model.trim() !== '') {
    entry['model'] = sanitize(record.model.trim(), 160)
  }
  if (record.usage !== undefined) {
    const inputTokens = boundedNumber(record.usage.inputTokens)
    const outputTokens = boundedNumber(record.usage.outputTokens)
    if (inputTokens !== undefined || outputTokens !== undefined) {
      entry['usage'] = {
        ...inputTokens === undefined ? {} : { inputTokens },
        ...outputTokens === undefined ? {} : { outputTokens },
      }
    }
  }
  if (record.candidateCount !== undefined) {
    entry['candidateCount'] = boundedNumber(record.candidateCount) ?? 0
  }
  if (record.paths !== undefined && record.paths.length > 0) {
    const seen = new Set<string>()
    const paths: string[] = []
    for (const path of record.paths) {
      if (seen.has(path)) continue
      seen.add(path)
      paths.push(sanitize(path, 200))
      if (paths.length >= 20) break
    }
    if (paths.length > 0) entry['paths'] = paths
  }
  return entry
}

function serializeRecord(entry: Record<string, unknown>): string {
  let line = JSON.stringify(entry)
  if (line.length <= MAX_WAKE_RECORD_CHARS) return line
  const trimmed: Record<string, unknown> = { ...entry }
  delete trimmed['paths']
  delete trimmed['reason']
  line = JSON.stringify(trimmed)
  if (line.length <= MAX_WAKE_RECORD_CHARS) return line
  return JSON.stringify({ status: trimmed['status'], truncated: true })
}

async function trimWakeLog(file: string): Promise<void> {
  const info = await stat(file)
  if (info.size <= MAX_WAKE_LOG_BYTES) return
  const text = await readFile(file, 'utf8')
  const lines = text.split('\n').filter(line => line.trim() !== '')
  const kept = lines.slice(-MAX_WAKE_RECORDS)
  const temporary = `${file}.${process.pid}-${randomUUID()}.tmp`
  await writeFile(temporary, `${kept.join('\n')}\n`, 'utf8')
  await rename(temporary, file)
}

/**
 * Append one bounded, redacted wake record under an identity runtime directory.
 * @param runtimePath - workspace identity runtime directory.
 * @param record - raw wake fields.
 * @param mask - credential-masking callback.
 * @param workspacePaths - workspace, identity, memory, and runtime paths replaced by a placeholder.
 */
export async function appendRecallWakeRecord(
  runtimePath: string,
  record: RecallWakeRecordInput,
  mask: (text: string) => string,
  workspacePaths?: string | readonly string[],
): Promise<void> {
  const file = join(runtimePath, RECALL_WAKE_RECORDS_PATH)
  await mkdir(dirname(file), { recursive: true })
  const line = serializeRecord(boundRecallWakeRecord(record, mask, workspacePaths))
  await appendFile(file, `${line}\n`, 'utf8')
  await trimWakeLog(file)
}
