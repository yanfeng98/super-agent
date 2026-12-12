/** Report how far each DSH workflow section reflects the pinned upstream phases. */
import { readFile } from 'node:fs/promises'
import { assetUrl } from './asset-root.ts'

/** One workflow's comparison with its upstream instruction. */
interface ParityRow {
  /** Upstream command name. */
  readonly id: string
  /** DSH skill that carries it. */
  readonly dshSkill: string
  /** Procedure headings the upstream instruction states. */
  readonly phases: number
  /** Headings reflected in the DSH section. */
  readonly covered: number
  /** Report-section headings counted separately. */
  readonly reportSections: number
}

/** The generated parity record. */
interface ParityCatalog {
  /** How a heading counts as covered. */
  readonly method: string
  /** Aggregate counts. */
  readonly totals: { readonly workflows: number; readonly phases: number; readonly covered: number }
  /** One row per workflow. */
  readonly workflows: readonly ParityRow[]
  /** The vendored craft family, which is not a port of any of these workflows. */
  readonly vendored: {
    /** Provider that ships the craft skills. */
    readonly provider: string
    /** Upstream repository the craft snapshot was taken from. */
    readonly repository: string
    /** Pinned upstream commit of the craft snapshot. */
    readonly commit: string
    /** Craft skill names, in catalog order. */
    readonly skills: readonly string[]
    /** Whether any craft skill is counted as an upstream workflow port. */
    readonly workflowPorts: boolean
  }
}

/**
 * Render the parity report.
 * @returns Aggregate coverage, the vendored craft family and the weakest workflows, with the method stated.
 */
export async function workflowParity(): Promise<string> {
  const catalog = JSON.parse(await readFile(assetUrl('workflow-parity.json'), 'utf8')) as ParityCatalog
  const ratio = (row: ParityRow): number => (row.phases === 0 ? 1 : row.covered / row.phases)
  const weakest = [...catalog.workflows].sort((a, b) => ratio(a) - ratio(b)).slice(0, 10)
  const bySkill = new Map<string, { phases: number; covered: number }>()
  for (const row of catalog.workflows) {
    const bucket = bySkill.get(row.dshSkill) ?? { phases: 0, covered: 0 }
    bucket.phases += row.phases
    bucket.covered += row.covered
    bySkill.set(row.dshSkill, bucket)
  }
  return [
    `Workflow parity: ${catalog.totals.covered}/${catalog.totals.phases} substantive upstream phases reflected across ${catalog.totals.workflows} workflows.`,
    `Vendored craft family: ${catalog.vendored.skills.length} skills under ${catalog.vendored.provider} from ${catalog.vendored.repository} at ${catalog.vendored.commit}; not workflow ports, so excluded from these totals.`,
    catalog.method,
    'By skill:',
    ...[...bySkill].sort(([a], [b]) => a.localeCompare(b))
      .map(([skill, row]) => `- ${skill}: ${row.covered}/${row.phases}`),
    'Weakest workflows:',
    ...weakest.map(row => `- ${row.id} (${row.dshSkill}): ${row.covered}/${row.phases}`),
    'A missing phase is not a missing capability: the reference view carries the upstream text, and a row with no counterpart is named here rather than asserted complete.',
  ].join('\n')
}
