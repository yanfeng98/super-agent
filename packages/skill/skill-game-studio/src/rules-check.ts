/** Evaluate the mechanically checkable Studio rules against one game workspace. */
import type { ArtifactReader } from '../assets/game-studio-review/artifact-scan.mjs'

/** Directories that never carry game source a rule applies to. */
const SKIPPED = new Set(['.git', 'node_modules', 'lib', 'dist', 'build', '.turbo', '.cache'])

/** Source extensions whose text a rule may read. */
const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx|cs|gd|py|rs|c|cc|cpp|h|hpp|lua)$/u

/** Test-file shapes across the supported engines and languages. */
const TEST_FILE = /(?:^|\/)(?:tests?|__tests__)\//u

/** Data assets a naming rule governs. */
const DATA_ASSET = /^(?:assets|Assets|Content)\/.*\/[Dd]ata\/.*\.json$/u

/** Files a single run may read, so one workspace cannot stall the check. */
const MAX_FILES = 5000
/** Largest file one rule reads. */
const MAX_BYTES = 256 * 1024
/** Findings printed per rule before the rest are summarised. */
const MAX_FINDINGS = 20

/** One rule violation. */
export interface RuleFinding {
  /** Rule the finding belongs to. */
  readonly rule: 'data-files' | 'test-standards' | 'ai-code'
  /** Game-relative path of the file. */
  readonly path: string
  /** One-based line, when the rule is line-scoped. */
  readonly line?: number
  /** What to change. */
  readonly detail: string
}

/**
 * List the files one rules run reads.
 * @param tree - Reader for the game workspace or a committed snapshot.
 * @returns Game-relative source and data paths, sorted, capped at {@link MAX_FILES}.
 */
export async function ruleSources(tree: ArtifactReader): Promise<string[]> {
  const found: string[] = []
  const walk = async (path: string): Promise<void> => {
    if (found.length >= MAX_FILES) return
    for (const entry of await tree.entries(path)) {
      if (found.length >= MAX_FILES) return
      const child = path === '' ? entry.name : `${path}/${entry.name}`
      if (entry.type === 'directory') {
        if (!SKIPPED.has(entry.name)) await walk(child)
        continue
      }
      if (entry.type === 'file' && (SOURCE.test(child) || DATA_ASSET.test(child))) found.push(child)
    }
  }
  await walk('')
  return found.sort()
}

/**
 * Evaluate the rules whose verdict is decidable from the files alone.
 * @param tree - Reader for the game workspace or a committed snapshot.
 * @returns Findings grouped by rule.
 */
export async function inspectGameRules(tree: ArtifactReader): Promise<RuleFinding[]> {
  const findings: RuleFinding[] = []
  for (const path of await ruleSources(tree)) {
    let body: string
    try {
      body = await tree.text(path, MAX_BYTES)
    } catch {
      continue
    }
    if (DATA_ASSET.test(path)) {
      const name = path.slice(path.lastIndexOf('/') + 1)
      if (!/^[a-z0-9_]+\.json$/u.test(name)) {
        findings.push({ rule: 'data-files', path, detail: `name ${name} — use lowercase words separated by underscores` })
      }
    }
    if (TEST_FILE.test(path) && SOURCE.test(path)) {
      const framework = /\b(?:vitest|jest|mocha|@jest\/globals|unittest|pytest)\b/u.test(body)
      const bare = /(?:^|[^.\w])assert\s*\(/u.exec(body)
      if (bare !== null && !framework) {
        // The match includes one leading character; the line is where `assert` itself starts.
        const start = bare.index + bare[0].lastIndexOf('assert')
        findings.push({
          rule: 'test-standards', path, line: body.slice(0, start).split('\n').length,
          detail: 'bare assert() — use the project test framework assertions',
        })
      }
    }
    if (SOURCE.test(path)) {
      for (const [index, line] of body.split('\n').entries()) {
        if (/(?:\/\/|#)\s*(?:TODO|FIXME)\b(?!\s*\()/u.test(line)) {
          findings.push({ rule: 'ai-code', path, line: index + 1, detail: 'unowned TODO — name the owner as TODO(owner)' })
        }
      }
    }
  }
  return findings
}

/**
 * Render the rules report a Session reads.
 * @param tree - Reader for the game workspace or a committed snapshot.
 * @returns The report, naming each rule's findings and the ones withheld.
 */
export async function formatGameRules(tree: ArtifactReader): Promise<string> {
  const findings = await inspectGameRules(tree)
  const rules = ['data-files', 'test-standards', 'ai-code'] as const
  const lines = [`Game Studio rule checks: ${findings.length} finding(s).`]
  for (const rule of rules) {
    const scoped = findings.filter(finding => finding.rule === rule)
    lines.push(`- ${rule}: ${scoped.length === 0 ? 'PASS' : `${scoped.length} finding(s)`}`)
    for (const finding of scoped.slice(0, MAX_FINDINGS)) {
      lines.push(`  ${finding.path}${finding.line === undefined ? '' : `:${finding.line}`} — ${finding.detail}`)
    }
    if (scoped.length > MAX_FINDINGS) lines.push(`  … ${scoped.length - MAX_FINDINGS} more`)
  }
  return lines.join('\n')
}
