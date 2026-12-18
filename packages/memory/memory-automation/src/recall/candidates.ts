/**
 * Deterministic lexical recall query planning and note candidate ranking.
 * Query text is tokenized into lowercased ASCII words, non-ASCII letter/digit
 * runs, and overlapping CJK bigrams, filtered for stopwords and command
 * names, and capped per slot. Candidate ranking carries the owning memory
 * identity and excludes system, already judged/shown/pending, and
 * transcript-mentioned notes, then scores matches deterministically.
 *
 * @module @deepseek-ai/dsh-memory-automation/recall/candidates
 */

/** One ranked recall note candidate. */
export interface RecallCandidate {
  /** Memory identity that owns the note. */
  readonly identity: string
  readonly path: string
  readonly description: string
  readonly score: number
}

/** One stored note offered to recall candidate ranking. */
export interface RecallNoteInput {
  readonly path: string
  readonly description: string
  readonly body: string
}

/** Planned lowercased query terms for the user and tool slots. */
export interface RecallQueryPlan {
  readonly userTerms: readonly string[]
  readonly toolTerms: readonly string[]
}

/** Per-slot maximum counts of planned query terms. */
export interface RecallQueryLimits {
  readonly maxUserTerms: number
  readonly maxToolTerms: number
}

const STOPWORDS: ReadonlySet<string> = new Set([
  'about', 'after', 'all', 'also', 'and', 'any', 'are', 'because', 'been', 'before', 'being', 'between',
  'but', 'can', 'could', 'did', 'does', 'each', 'for', 'from', 'had', 'has', 'have', 'here', 'how',
  'into', 'its', 'just', 'more', 'most', 'not', 'only', 'other', 'our', 'over', 'should', 'some',
  'such', 'than', 'that', 'the', 'their', 'them', 'then', 'there', 'these', 'they', 'this', 'those',
  'under', 'very', 'was', 'were', 'what', 'when', 'where', 'which', 'while', 'who', 'will', 'with',
  'would', 'you', 'your',
])

const COMMAND_NAMES: ReadonlySet<string> = new Set([
  'git', 'npm', 'pnpm', 'yarn', 'node', 'cd', 'ls', 'cat', 'grep', 'echo', 'sudo', 'curl', 'wget',
  'docker', 'make', 'pwd', 'mv', 'cp', 'rm', 'touch', 'chmod', 'bash', 'sh', 'zsh', 'tsc', 'eslint',
])

const ASCII_WORD_CHAR = /^[a-z0-9_]$/
const CJK_CHAR = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]$/u
const LETTER_OR_DIGIT = /^[\p{L}\p{N}]$/u

type RunKind = 'ascii' | 'cjk' | 'other'

function addUnique(terms: string[], seen: Set<string>, term: string): void {
  if (seen.has(term)) return
  seen.add(term)
  terms.push(term)
}

function tokenize(text: string): string[] {
  const terms: string[] = []
  const seen = new Set<string>()
  let kind: RunKind | null = null
  let run = ''
  const flush = (): void => {
    if (kind === null) return
    if (kind === 'ascii') {
      if (run.length >= 3 && !STOPWORDS.has(run) && !COMMAND_NAMES.has(run)) addUnique(terms, seen, run)
    } else if (kind === 'cjk') {
      let previous: string | undefined
      for (const ch of Array.from(run)) {
        if (previous !== undefined) addUnique(terms, seen, `${previous}${ch}`)
        previous = ch
      }
    } else if (Array.from(run).length >= 2) {
      addUnique(terms, seen, run)
    }
    kind = null
    run = ''
  }
  for (const ch of text.toLowerCase()) {
    let next: RunKind | null = null
    if (ASCII_WORD_CHAR.test(ch)) next = 'ascii'
    else if (CJK_CHAR.test(ch)) next = 'cjk'
    else if (LETTER_OR_DIGIT.test(ch)) next = 'other'
    if (next === null) {
      flush()
      continue
    }
    if (kind !== next) {
      flush()
      kind = next
    }
    run += ch
  }
  flush()
  return terms
}

/**
 * Plan deterministic query terms from user and tool text. Terms keep first
 * appearance order per slot; a tool term survives in the tool slot and is
 * removed from the user slot.
 * @param input - raw user and tool text to tokenize.
 * @param limits - per-slot term caps; negative or fractional values are floored to non-negative integers.
 * @returns the planned user and tool terms.
 */
export function planRecallQuery(
  input: { readonly userText?: string; readonly toolText?: string },
  limits: RecallQueryLimits,
): RecallQueryPlan {
  const maxUserTerms = Math.max(0, Math.floor(limits.maxUserTerms))
  const maxToolTerms = Math.max(0, Math.floor(limits.maxToolTerms))
  const toolTerms = tokenize(input.toolText ?? '').slice(0, maxToolTerms)
  const toolTermSet = new Set(toolTerms)
  const userTerms = tokenize(input.userText ?? '')
    .filter(term => !toolTermSet.has(term))
    .slice(0, maxUserTerms)
  return { userTerms, toolTerms }
}

/**
 * Rank notes whose lowercased path, description, and body contain at least one
 * planned term. System paths, identity-scoped excluded keys, and notes whose
 * exact path string appears in the transcript are excluded. Each matched user
 * term scores 1, each matched tool term scores 2, and each matched term also
 * scores 1 when it appears in the lowercased path or description; candidates
 * sort by score descending then path ascending.
 * @param input - notes, query plan, identity, exclusions, transcript text, and system-path predicate.
 * @returns ranked matching candidates, or an empty array when the plan has no terms.
 */
export function rankRecallCandidates(input: {
  readonly notes: readonly RecallNoteInput[]
  readonly plan: RecallQueryPlan
  readonly identity: string
  readonly excludeKeys: ReadonlySet<string>
  readonly transcriptText: string
  readonly isSystemPath: (path: string) => boolean
}): RecallCandidate[] {
  const { plan } = input
  if (plan.userTerms.length === 0 && plan.toolTerms.length === 0) return []
  const candidates: RecallCandidate[] = []
  for (const note of input.notes) {
    if (input.isSystemPath(note.path)) continue
    if (input.excludeKeys.has(`${input.identity}\0${note.path}`)) continue
    if (input.transcriptText.includes(note.path)) continue
    const lowerPath = note.path.toLowerCase()
    const lowerDescription = note.description.toLowerCase()
    const pathAndDescription = `${lowerPath}\n${lowerDescription}`
    const haystack = `${pathAndDescription}\n${note.body.toLowerCase()}`
    let score = 0
    for (const term of plan.userTerms) {
      if (!haystack.includes(term)) continue
      score += 1
      if (pathAndDescription.includes(term)) score += 1
    }
    for (const term of plan.toolTerms) {
      if (!haystack.includes(term)) continue
      score += 2
      if (pathAndDescription.includes(term)) score += 1
    }
    if (score === 0) continue
    candidates.push({ identity: input.identity, path: note.path, description: note.description, score })
  }
  candidates.sort((left, right) => {
    if (left.score !== right.score) return right.score - left.score
    if (left.path < right.path) return -1
    if (left.path > right.path) return 1
    return 0
  })
  return candidates
}
