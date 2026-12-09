/** Read bounded activity receipts written in the selected game workspace. */
import type { ArtifactReader } from '../assets/game-studio-review/artifact-scan.mjs'

const LOG_DIRECTORY = 'production/session-logs'
const RECORD_LIMIT = 256
const OUTCOMES = new Set(['started', 'completed', 'aborted', 'refusal', 'error', 'max-tokens'])

/** One validated activity receipt from a worktree log file. */
interface ActivityRecord {
  /** `git` for a repository snapshot, `delegate` for a Game Studio role run. */
  kind: string
  session: string
  run: string
  role: string
  outcome: string
}

/**
 * Validate one parsed receipt and keep only the fields the summary reads.
 * @param parsed - Parsed JSON value from a log file.
 * @param file - Log file name, whose prefix has to agree with the receipt kind.
 * @returns The validated receipt.
 * @throws When the value is not a complete receipt of the declared kind.
 */
function activityRecord(parsed: unknown, file: string): ActivityRecord {
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('Invalid record.')
  const record = parsed as Record<string, unknown>
  const session = record.session
  if (record.version !== 1 || typeof session !== 'string' || session.length > 160) throw new Error('Invalid record.')
  const kind = record.kind
  if (kind === 'git' && file.startsWith('git-')) return { kind, session, run: '', role: '', outcome: '' }
  if (kind === 'delegate' && file.startsWith('delegate-')) {
    const run = record.run
    const role = record.role
    const outcome = record.outcome
    if (typeof run !== 'string' || run.length > 160 || typeof outcome !== 'string' || !OUTCOMES.has(outcome)
      || typeof role !== 'string' || !/^game-studio-[a-z0-9-]{1,80}$/u.test(role)) throw new Error('Invalid record.')
    return { kind, session, run, role, outcome }
  }
  throw new Error('Invalid record.')
}

/**
 * Summarize saved Git and delegate observations in the chosen Ticket worktree.
 * @param reader - Contained workspace adapter.
 * @param signal - Cancels bounded record reads.
 * @returns Text summary that reports omissions.
 */
export async function inspectSessionActivity(reader: ArtifactReader, signal: AbortSignal): Promise<string> {
  const files = (await reader.entries(LOG_DIRECTORY)).filter(file => file.type === 'file' &&
    /^(?:git-[a-f0-9]{64}|delegate-[a-f0-9]{64}-[a-z-]+)\.json$/u.test(file.name))
  const runs = new Map<string, { role: string; outcomes: Set<string> }>()
  const sessions = new Set<string>()
  let gitSnapshots = 0
  let skipped = 0

  for (const file of files.slice(0, RECORD_LIMIT)) {
    signal.throwIfAborted()
    try {
      const record = activityRecord(JSON.parse(await reader.text(`${LOG_DIRECTORY}/${file.name}`, 64 * 1024)), file.name)
      if (record.kind === 'git') ++gitSnapshots
      else {
        const key = JSON.stringify([record.session, record.run])
        const run = runs.get(key) ?? { role: record.role, outcomes: new Set<string>() }
        if (run.role !== record.role) throw new Error('Role changed within a run.')
        if (record.outcome !== 'started') run.outcomes.add(record.outcome)
        runs.set(key, run)
      }
      sessions.add(record.session)
    } catch {
      signal.throwIfAborted()
      ++skipped
    }
  }

  const roles = new Map<string, { runs: number; completed: number; other: number; pending: number }>()
  for (const run of runs.values()) {
    const row = roles.get(run.role) ?? { runs: 0, completed: 0, other: 0, pending: 0 }
    ++row.runs
    if (run.outcomes.size === 1 && run.outcomes.has('completed')) ++row.completed
    else if (run.outcomes.size) ++row.other
    else ++row.pending
    roles.set(run.role, row)
  }
  const lines = [
    'Game Studio activity in this worktree',
    `Git activity snapshots: ${gitSnapshots}`,
    `DSH Sessions with records: ${sessions.size}`,
    `Game Studio delegate runs: ${runs.size}`,
    ...[...roles].sort(([left], [right]) => left.localeCompare(right)).map(([role, row]) =>
      `${role} — runs ${row.runs}, completed ${row.completed}, other terminal outcomes ${row.other}, `
      + `without terminal record ${row.pending}`),
  ]
  if (skipped || files.length > RECORD_LIMIT) lines.push(`Unreadable or excess records: ${skipped + Math.max(0, files.length - RECORD_LIMIT)}`)
  return lines.join('\n')
}
