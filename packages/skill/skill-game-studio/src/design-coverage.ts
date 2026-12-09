/** Tier-aware structure review for game-system design documents. */
import type { ProjectSettings } from './project-settings.ts'

const standard = ['overview', 'detailed rules', 'edge cases', 'dependencies', 'acceptance criteria']
const full = ['overview', 'player fantasy', 'detailed rules', 'formulas', 'edge cases', 'dependencies', 'tuning knobs',
  'acceptance criteria']
const housekeeping = new RegExp('^(?:game-concept|systems-index|game-pillars|gameplay-tags|fixture-swap-ledger|'
  + 'entity-registry|sound-bible)$|^gdd-cross-review-', 'iu')
const SYSTEM_LIMIT = 32
const DESIGN_BYTES = 512 * 1024

function headingsOf(text: string): Set<string> {
  const headings = new Set<string>()
  let fence: string | undefined
  for (const line of text.split(/\r?\n/u)) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line)
    if (marker?.[1]) {
      if (!fence) fence = marker[1]
      else if (marker[1].startsWith(fence) && !marker[2]?.trim()) fence = undefined
      continue
    }
    if (fence) continue
    const match = /^ {0,3}#{1,6}[ \t]+(.+?)\s*#*\s*$/u.exec(line)?.[1]?.toLowerCase()
    if (match) headings.add(match === 'detailed design' ? 'detailed rules' : match)
  }
  return headings
}

/**
 * Resolve a design's required headings under the current tier and additive overrides.
 * @param settings - Effective project settings.
 * @param stem - System design filename stem.
 * @returns Required section headings for that system.
 */
export function requiredDesignSections(settings: ProjectSettings, stem: string): ReadonlySet<string> {
  const tier = settings.overrides.get(stem) ?? settings.workflow.value
  const required = new Set(tier === 'full' ? full : tier === 'standard' ? standard : [])
  if (settings.edgeCases) required.add('edge cases')
  if (settings.tuningKnobs) required.add('tuning knobs')
  return required
}

/**
 * Find which required headings are absent from the design.
 * @param text - Markdown body.
 * @param required - Required section headings for the effective tier.
 * @returns Absent headings in checklist order.
 */
export function missingDesignSections(text: string, required: ReadonlySet<string>): readonly string[] {
  const found = headingsOf(text)
  return [...required].filter(section => !found.has(section))
}

/**
 * Check existing design documents against effective per-system tiers.
 * @param options - Workspace adapters, resolved project settings and optional system filter.
 * @returns A bounded report of section observations and manual checks.
 */
export async function inspectDesignCoverage(options: {
  settings: ProjectSettings
  names: readonly string[]
  text: (name: string, maxBytes: number) => Promise<string>
  signal: AbortSignal
  system?: string
}): Promise<string> {
  const { settings, names, text, signal, system } = options
  const stems = [...new Set(names.flatMap((name) => {
    const stem = /^([\w-]{1,80})\.md$/u.exec(name)?.[1]
    return stem && !housekeeping.test(stem) ? [stem] : []
  }))].sort()
  const present = new Set(stems)
  const candidates = system ? stems.filter(stem => stem === system) : stems
  const lines = [`System design sections for workflow ${settings.workflow.value} (${settings.workflow.source})`]
  if (candidates.length === 0) lines.push(system ? `No design file found for ${system}.` : 'No system design documents found under design/gdd/.')
  for (const stem of candidates.slice(0, SYSTEM_LIMIT)) {
    signal.throwIfAborted()
    const override = settings.overrides.get(stem)
    const tier = override ?? settings.workflow.value
    const source = override ? 'system override' : 'project tier'
    const required = requiredDesignSections(settings, stem)
    if (!required.size) {
      lines.push(`${stem}: ${tier} (${source}); no sections required.`)
      continue
    }
    try {
      const found = headingsOf(await text(`${stem}.md`, DESIGN_BYTES))
      const missing = [...required].filter(section => !found.has(section))
      const title = `${stem}: ${tier} (${source})`
      lines.push(missing.length ? `${title}; missing ${missing.join(', ')}.` : `${title}; required headings present.`)
      if (tier === 'standard' && !found.has('formulas')) lines.push(`${stem}: check manually whether numeric rules require a Formulas section.`)
    } catch {
      signal.throwIfAborted()
      lines.push(`${stem}: section coverage unverified; the design could not be read within budget.`)
    }
  }
  if (candidates.length > SYSTEM_LIMIT) lines.push(`${candidates.length - SYSTEM_LIMIT} design documents outside the report limit. Select a system to inspect it.`)
  const orphans = [...settings.overrides.keys()].filter(stem => !present.has(stem))
  if (orphans.length) lines.push(`Overrides with no matching design file: ${orphans.slice(0, SYSTEM_LIMIT).join(', ')}${orphans.length > SYSTEM_LIMIT ? ' and more' : ''}.`)
  return lines.join('\n')
}
