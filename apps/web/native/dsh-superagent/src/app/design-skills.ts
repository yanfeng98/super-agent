/**
 * The engineering workflow skills a design session loads by phase: the shipped `eng-grilling`, `eng-domain-modeling`,
 * `eng-to-spec` and `eng-to-tickets` texts, resolved through the Session's own skill registry so a personal copy that
 * shadows a shipped skill is visible. The host records what loaded, gates each phase's submissions on it, and refuses to
 * continue when a skill is missing or cannot be read.
 *
 * The shipped `eng-to-spec` and `eng-to-tickets` are user-only (`disable-model-invocation`) in the general catalog. This
 * host tool is not a model-invocation bypass: it is registered only on a design Session, only for the four phase names,
 * and it records every load. The design flow needs those texts as the authority for its spec and slicing phases.
 */
import type { SkillDefinition, SkillSummary } from '@deepseek-ai/dsh-skill'
import type { ActorRef, DesignSkillAnswerVia, DesignSkillLoad, DesignSkillPhase, Ticket } from '../core/index.ts'

/** The skill names each design phase loads, in load order. */
export const DESIGN_PHASES: Record<DesignSkillPhase, readonly string[]> = {
  interview: ['eng-grilling', 'eng-domain-modeling'],
  spec: ['eng-to-spec'],
  slicing: ['eng-to-tickets'],
}

/** The provider that ships the engineering workflow skills; any other winner of a required name is a shadowing copy. */
export const DESIGN_SKILL_PROVIDER = 'dsh-engineering'
/** The discovery source of the shipped engineering skills. */
export const DESIGN_SKILL_SOURCE = 'bundled'

/** Why a design skill could not be used. */
export type DesignSkillFailure = 'missing' | 'shadowed' | 'failed' | 'unloaded'

/** The catalog origin of a shadowing copy, as a failure, record and question name it. */
export interface DesignSkillOrigin {
  name: string
  provider: string
  source: string
  path?: string
}

/** A required design skill is missing, shadowed by a copy, unreadable, or has not been loaded for its phase. */
export class DesignSkillError extends Error {
  constructor(readonly code: DesignSkillFailure, message: string, readonly phase: DesignSkillPhase, readonly skill?: string,
    readonly origin?: DesignSkillOrigin, readonly question?: string) {
    super(message)
    this.name = 'DesignSkillError'
  }
}

/** The skill registry view a design Session reads: the catalog summaries and a named body, scoped to the Session. */
export interface DesignSkillCatalog {
  list(options: { cwd?: string; signal?: AbortSignal; scope?: object }): Promise<readonly SkillSummary[]>
  get(name: string, options: { cwd?: string; signal?: AbortSignal; scope?: object }): Promise<SkillDefinition | undefined>
}

/** One loaded skill, with the body the Session reads and the catalog facts the host records. */
export interface LoadedDesignSkill {
  phase: DesignSkillPhase
  name: string
  provider: string
  source: string
  upstream?: string
  path?: string
  personal?: true
  allowedBy?: ActorRef
  allowedVia?: DesignSkillAnswerVia
  content: string
}

/** Whether a catalog entry is the shipped engineering skill rather than a nearer copy that won the name. */
export function shippedDesignSkill(skill: Pick<SkillSummary, 'source' | 'provider'>): boolean {
  return skill.source === DESIGN_SKILL_SOURCE && skill.provider === DESIGN_SKILL_PROVIDER
}

/** The exact reply the requester gives to allow one shadowing copy. */
export function designSkillPhrase(name: string): string {
  return `允许使用副本：${name}`
}

/**
 * The reply text the host compares with {@link designSkillPhrase}: leading Feishu mentions and surrounding whitespace are
 * removed, and nothing else is. A sentence that merely contains the phrase, such as a refusal or a quoted question, is
 * not the exact reply.
 * @param text - The human message as its Source delivered it.
 * @returns The trimmed reply with any leading mentions removed.
 */
export function designSkillReply(text: string): string {
  return text.replace(/^(?:\s*@\S+)+\s*/u, '').trim()
}

/**
 * The host's question for a requester whose shipped skill is shadowed by a copy. The design session reports it as its
 * `human_action` unchanged; only the requester's exact reply allows the copy.
 * @param name - The skill name whose shipped text is shadowed.
 * @param skill - The winning catalog entry.
 * @returns One question under the 1,000-character question limit.
 */
export function designSkillQuestion(name: string, skill: Pick<SkillSummary, 'source' | 'provider' | 'path'>): string {
  return `The shipped design skill "${name}" is shadowed by a copy from ${originOf(skill)}. To use that copy for this `
    + 'design, reply with exactly this line and nothing else:\n'
    + `${designSkillPhrase(name)}\n`
    + 'To keep the shipped skill, replace or remove the copy and load it again. The design session cannot decide this for you.'
}

/** The catalog origin of a winning entry, for a failure a person reads. */
function originOf(skill: Pick<SkillSummary, 'source' | 'provider' | 'path'>): string {
  return `${skill.source}/${skill.provider}${skill.path ? ` at ${skill.path}` : ''}`
}

/** The failure message for a required skill the catalog does not contain. */
function missingMessage(phase: DesignSkillPhase, name: string): string {
  return `The required design skill "${name}" is not in this Session's skill catalog. Report blocked with human_action and `
    + `ask the person to make the shipped engineering skills available; do not run the ${phase} phase without it.`
}

/** The failure message for a required skill a personal or other copy won. */
function shadowedMessage(phase: DesignSkillPhase, name: string, skill: Pick<SkillSummary, 'source' | 'provider' | 'path'>,
  question: string): string {
  return `The required design skill "${name}" resolves to ${originOf(skill)}, not the shipped engineering skill. Report `
    + `blocked with human_action exactly: ${question} Do not run the ${phase} phase until the requester answers.`
}

/** The failure message for a required skill whose body could not be read. */
function failedMessage(phase: DesignSkillPhase, name: string, detail: string): string {
  return `The required design skill "${name}" could not be loaded: ${detail}. Report blocked with human_action and ask the `
    + `person how to supply it; do not run the ${phase} phase without it.`
}

/** The failure message for a phase the Session has not loaded yet. */
function unloadedMessage(phase: DesignSkillPhase, names: readonly string[]): string {
  return `Load the ${phase} skill${names.length === 1 ? '' : 's'} first: call orchestrator_design_skill with phase="${phase}" `
    + `and read ${names.map(name => `"${name}"`).join(', ')} before this step.`
}

/**
 * Loads every skill of one design phase from the Session's catalog.
 * @param ticket - The design Ticket, whose Session view selects the catalog layers.
 * @param phase - The phase whose skills to load.
 * @param options - The catalog, the Session's directory and viewing scope, and whether the requester already allowed a
 *   shadowing copy. The callback cannot grant the permission itself; it only reports a host-recorded answer.
 * @returns The loaded skills, in phase order, with the bodies the Session reads.
 * @throws DesignSkillError when a required skill is missing, shadowed by a copy the requester has not allowed, or unreadable.
 */
export async function loadDesignSkills(ticket: Ticket, phase: DesignSkillPhase,
  options: { catalog: DesignSkillCatalog; cwd: string; scope: object; allowedPersonal: (skill: DesignSkillOrigin) => boolean;
    signal?: AbortSignal }): Promise<LoadedDesignSkill[]> {
  if (!ticket.design) throw new DesignSkillError('unloaded', 'Design skills belong to a design Ticket', phase)
  const names = DESIGN_PHASES[phase]
  let summaries: readonly SkillSummary[]
  try {
    summaries = await options.catalog.list({ cwd: options.cwd, scope: options.scope, signal: options.signal })
  } catch (error) {
    throw new DesignSkillError('failed', failedMessage(phase, names.join(', '), errorText(error)), phase)
  }
  const wins = new Map(summaries.map(skill => [skill.name, skill]))
  const loaded: LoadedDesignSkill[] = []
  let blocked: DesignSkillError | undefined
  for (const name of names) {
    const summary = wins.get(name)
    if (!summary) { blocked ??= new DesignSkillError('missing', missingMessage(phase, name), phase, name); continue }
    const personal = !shippedDesignSkill(summary)
    const origin: DesignSkillOrigin = { name, provider: summary.provider, source: summary.source,
      ...summary.path === undefined ? {} : { path: summary.path } }
    const question = personal ? designSkillQuestion(name, summary) : ''
    if (personal && !options.allowedPersonal(origin)) {
      blocked ??= new DesignSkillError('shadowed', shadowedMessage(phase, name, summary, question), phase, name, origin, question)
      continue
    }
    let definition: SkillDefinition | undefined
    try {
      definition = await options.catalog.get(name, { cwd: options.cwd, scope: options.scope, signal: options.signal })
    } catch (error) {
      blocked ??= new DesignSkillError('failed', failedMessage(phase, name, errorText(error)), phase, name)
      continue
    }
    if (!definition) { blocked ??= new DesignSkillError('missing', missingMessage(phase, name), phase, name); continue }
    loaded.push({ phase, name, provider: definition.provider, source: definition.source,
      ...definition.upstream === undefined ? {} : { upstream: definition.upstream }, ...summary.path === undefined ? {} : { path: summary.path },
      ...personal ? { personal: true as const } : {}, content: definition.content })
  }
  if (blocked) throw blocked
  return loaded
}

/** What a phase's recorded loads carry into the Ticket, in the order loaded. */
export function designSkillRecords(loaded: readonly LoadedDesignSkill[], at: string): DesignSkillLoad[] {
  return loaded.map(skill => ({ phase: skill.phase, name: skill.name, provider: skill.provider, source: skill.source,
    ...skill.upstream === undefined ? {} : { upstream: skill.upstream }, ...skill.path === undefined ? {} : { path: skill.path },
    ...skill.personal ? { personal: true as const } : {}, ...skill.allowedBy === undefined ? {} : { allowedBy: skill.allowedBy },
    ...skill.allowedVia === undefined ? {} : { allowedVia: skill.allowedVia }, at }))
}

/**
 * Refuses a step whose phase has not loaded its required skills, so a design session cannot submit or ask its way past a
 * skill that never loaded. A blocked or failed report stays possible without this gate, so the session can report the
 * problem instead of silently continuing.
 * @param ticket - The design Ticket.
 * @param phases - The phases the step depends on.
 * @throws DesignSkillError naming the phase and the skills to load.
 */
export function requireDesignSkills(ticket: Pick<Ticket, 'design'>, phases: readonly DesignSkillPhase[]): void {
  for (const phase of phases) {
    const loaded = new Set((ticket.design?.skillLoads ?? []).filter(load => load.phase === phase).map(load => load.name))
    const missing = DESIGN_PHASES[phase].filter(name => !loaded.has(name))
    if (missing.length) throw new DesignSkillError('unloaded', unloadedMessage(phase, missing), phase, missing[0])
  }
}

/** The phases a design submission needs before the host writes it. */
export function submissionPhases(kind: 'spec' | 'glossary' | 'adr' | 'manifest'): DesignSkillPhase[] {
  if (kind === 'manifest') return ['interview', 'spec', 'slicing']
  if (kind === 'spec') return ['interview', 'spec']
  return ['interview']
}

/** A short error detail without a stack or a duplicated class name. */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
