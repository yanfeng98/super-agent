/** Read a phase assessment recorded for review in the current workspace. */
import type { ArtifactReader } from '../assets/game-studio-review/artifact-scan.mjs'

const MAX_ASSESSMENT_BYTES = 24 * 1024
const RESULT = ['pass', 'concern', 'fail', 'not-assessed'] as const
type Result = typeof RESULT[number]

interface Assessment {
  result: Result
  note: string
}

interface PhaseAssessment {
  entries: ReadonlyMap<string, Assessment>
  acceptedRisks?: readonly string[]
  warning?: string
}

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Load a bounded record of quality and director assessments.
 * @param reader - Contained workspace filesystem adapter.
 * @param from - Expected source stage key.
 * @param target - Expected target stage key.
 * @param signal - Cancels the read.
 * @returns Review inputs or a warning when a supplied record could not be assessed.
 */
export async function readPhaseAssessment(
  reader: ArtifactReader, from: string, target: string, signal: AbortSignal,
): Promise<PhaseAssessment> {
  const name = target + '.json'
  const empty = new Map<string, Assessment>()
  try {
    const files = await reader.entries('production/gates')
    signal.throwIfAborted()
    if (!files.some(file => file.name === name && file.type === 'file')) return { entries: empty }
    const text = await reader.text('production/gates/' + name, MAX_ASSESSMENT_BYTES)
    signal.throwIfAborted()
    const document: unknown = JSON.parse(text)
    if (!object(document) || document.version !== 1 || document.from !== from || document.target !== target ||
        !Array.isArray(document.assessments) || document.assessments.length > 64) {
      throw new Error('Expected a version 1 assessment for this transition with up to 64 entries.')
    }
    const entries = new Map<string, Assessment>()
    for (const item of document.assessments) {
      if (!object(item) || typeof item.id !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/u.test(item.id) ||
          entries.has(item.id) || typeof item.note !== 'string' ||
          !/[\p{L}\p{N}]/u.test(item.note) || item.note.length > 600) {
        throw new Error('Expected unique assessment IDs and concrete notes up to 600 characters.')
      }
      const result = RESULT.find(value => value === item.result)
      if (!result) throw new Error('Use pass, concern, fail or not-assessed for each result.')
      entries.set(item.id, { result, note: item.note.trim() })
    }
    const risks = document.acceptedRisks
    if (risks !== undefined && (!Array.isArray(risks) || risks.length > 64 || new Set(risks).size !== risks.length ||
        risks.some(risk => typeof risk !== 'string' || risk.trim() !== risk || !risk || risk.length > 256))) {
      throw new Error('Expected unique accepted-risk IDs or labels.')
    }
    return { entries, ...(risks ? { acceptedRisks: risks } : {}) }
  } catch (error) {
    signal.throwIfAborted()
    const invalid = error instanceof SyntaxError ? 'Invalid JSON.' : 'Check the record format and readability.'
    return { entries: empty, warning: 'Could not assess production/gates/' + name + '. ' + invalid }
  }
}
