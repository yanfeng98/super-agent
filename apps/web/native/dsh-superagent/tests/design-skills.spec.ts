/** The design session's engineering-skill resolution: shipped text, a shadowing copy, a missing skill and the phase gate. */
import { expect, it } from 'vitest'
import type { SkillDefinition, SkillSummary } from '@deepseek-ai/dsh-skill'
import { DesignSkillError, DESIGN_PHASES, designSkillPhrase, designSkillQuestion, designSkillRecords, designSkillReply,
  loadDesignSkills, requireDesignSkills, shippedDesignSkill, submissionPhases, type DesignSkillCatalog } from '../src/app/design-skills.ts'
import type { DesignSkillLoad, Ticket } from '../src/core/index.ts'

const summary = (name: string, overrides: Partial<SkillSummary> = {}): SkillSummary => ({ name, description: name,
  provider: 'dsh-engineering', source: 'bundled', invocation: { modelInvocable: true, userInvocable: true }, ...overrides })
const definition = (name: string, content = `${name} body`, overrides: Partial<SkillDefinition> = {}): SkillDefinition =>
  ({ ...summary(name), content, ...overrides })
const design: Ticket = { id: 'design-1', title: 'Design', decisionId: '', mandate: { strength: 'explicit', policyVersion: 'v',
  basis: { via: 'design' }, actor: { source: 'local', id: 'operator' }, scope: 'design' }, channels: [], assignments: [], inputs: [],
  undelivered: [], createdAt: 'c', updatedAt: 'c', origin: { triggerId: '', triggerIds: [] }, design: { question: 'design it', at: 'd' } }
const catalog = (skills: SkillSummary[], definitions: Record<string, SkillDefinition | undefined> = {}): DesignSkillCatalog => ({
  list: async () => skills,
  // The winning entry supplies the body's provider, source and path, as the registry's get does.
  get: async (name: string) => definitions[name] ?? (() => {
    const win = skills.find(skill => skill.name === name)
    return win && definition(name, `${name} body`, { provider: win.provider, source: win.source,
      ...win.path === undefined ? {} : { path: win.path }, ...win.upstream === undefined ? {} : { upstream: win.upstream } })
  })(),
})
const options = (skills: SkillSummary[], definitions: Record<string, SkillDefinition | undefined> = {},
  allowedPersonal: () => boolean = () => false) =>
  ({ catalog: catalog(skills, definitions), cwd: '/work', scope: { id: 'worker' } as object, allowedPersonal })

it('loads the skills of each phase from the shipped engineering provider', async () => {
  expect(DESIGN_PHASES).toEqual({ interview: ['eng-grilling', 'eng-domain-modeling'], spec: ['eng-to-spec'], slicing: ['eng-to-tickets'] })
  const all = Object.values(DESIGN_PHASES).flat()
  const loaded = await loadDesignSkills(design, 'interview', options(all.map(name => summary(name))))
  expect(loaded.map(skill => [skill.name, skill.provider, skill.source, skill.content])).toEqual([
    ['eng-grilling', 'dsh-engineering', 'bundled', 'eng-grilling body'],
    ['eng-domain-modeling', 'dsh-engineering', 'bundled', 'eng-domain-modeling body']])
  expect(shippedDesignSkill(summary('eng-grilling'))).toBe(true)
  expect(shippedDesignSkill(summary('eng-grilling', { source: 'project-agents', provider: 'filesystem' }))).toBe(false)
  // The record keeps the catalog origin and the time the host loaded it.
  expect(designSkillRecords(loaded, 'now')).toEqual([
    { phase: 'interview', name: 'eng-grilling', provider: 'dsh-engineering', source: 'bundled', at: 'now' },
    { phase: 'interview', name: 'eng-domain-modeling', provider: 'dsh-engineering', source: 'bundled', at: 'now' }])
})

it('refuses a missing required skill instead of running the phase without it', async () => {
  const failure = await loadDesignSkills(design, 'spec', options([summary('eng-grilling')])).catch((error: unknown) => error)
  expect(failure).toBeInstanceOf(DesignSkillError)
  expect(failure).toMatchObject({ code: 'missing', phase: 'spec', skill: 'eng-to-spec' })
  expect((failure as Error).message).toContain('is not in this Session\'s skill catalog')
  expect((failure as Error).message).toContain('Report blocked with human_action')
})

it('reports a same-name personal copy and loads it only after the host records the requester\'s answer', async () => {
  const copy = summary('eng-to-spec', { source: 'project-agents', provider: 'filesystem', path: '/repo/.agents/skills/eng-to-spec/SKILL.md' })
  const denied = await loadDesignSkills(design, 'spec', options([copy])).catch((error: unknown) => error)
  expect(denied).toMatchObject({ code: 'shadowed', phase: 'spec', skill: 'eng-to-spec' })
  expect((denied as Error).message).toContain('project-agents/filesystem at /repo/.agents/skills/eng-to-spec/SKILL.md')
  // The question names the exact reply the requester must give; the session holds no permission flag.
  expect(denied).toMatchObject({ question: designSkillQuestion('eng-to-spec', copy) })
  expect((denied as Error).message).toContain(designSkillPhrase('eng-to-spec'))
  expect((denied as Error).message).not.toContain('allow_personal_copy')
  const loaded = await loadDesignSkills(design, 'spec', options([copy], {}, () => true))
  expect(loaded).toEqual([{ phase: 'spec', name: 'eng-to-spec', provider: 'filesystem', source: 'project-agents',
    path: '/repo/.agents/skills/eng-to-spec/SKILL.md', personal: true, content: 'eng-to-spec body' }])
  const allowedBy = { source: 'local', id: 'operator' }
  expect(designSkillRecords([{ ...loaded[0]!, allowedBy }], 'now')[0]).toMatchObject({ personal: true, source: 'project-agents',
    provider: 'filesystem', allowedBy })
})

it('accepts only the exact permission reply, never a sentence that contains it', () => {
  const phrase = designSkillPhrase('eng-to-spec')
  expect(designSkillReply(`  ${phrase}  `)).toBe(phrase)
  // Mentions are removed by the Source before the host sees the reply; only whitespace is trimmed here.
  expect(designSkillReply(`@Some Bot ${phrase}`)).not.toBe(phrase)
  expect(designSkillReply(`不允许使用副本：eng-to-spec`)).not.toBe(phrase)
  expect(designSkillReply(`The host asked: reply 「${phrase}」`)).not.toBe(phrase)
  expect(designSkillReply(`允许使用副本：eng-to-spec 吗？`)).not.toBe(phrase)
})

it('reports a body that cannot be read', async () => {
  const failing: DesignSkillCatalog = { list: async () => [summary('eng-to-tickets')],
    get: async () => { throw new Error('provider is gone') } }
  const failure = await loadDesignSkills(design, 'slicing', { catalog: failing, cwd: '/work', scope: { id: 'worker' } as object,
    allowedPersonal: () => false }).catch((error: unknown) => error)
  expect(failure).toMatchObject({ code: 'failed', phase: 'slicing', skill: 'eng-to-tickets' })
  expect((failure as Error).message).toContain('provider is gone')
  expect((failure as Error).message).toContain('Report blocked with human_action')
})

it('gates each phase until its own skills loaded, and every artifact on the interview', async () => {
  expect(submissionPhases('glossary')).toEqual(['interview'])
  expect(submissionPhases('adr')).toEqual(['interview'])
  expect(submissionPhases('spec')).toEqual(['interview', 'spec'])
  expect(submissionPhases('manifest')).toEqual(['interview', 'spec', 'slicing'])
  const unloaded = (() => { try { requireDesignSkills(design, ['interview']) } catch (error) { return error } })()
  expect(unloaded).toMatchObject({ code: 'unloaded', phase: 'interview' })
  expect((unloaded as Error).message).toContain('orchestrator_design_skill with phase="interview"')
  const load = (phase: DesignSkillLoad['phase'], name: string): DesignSkillLoad => ({ phase, name, provider: 'dsh-engineering',
    source: 'bundled', at: 'now' })
  const loaded: Ticket = { ...design, design: { ...design.design!, skillLoads: [load('interview', 'eng-grilling'),
    load('interview', 'eng-domain-modeling'), load('spec', 'eng-to-spec'), load('slicing', 'eng-to-tickets')] } }
  expect(() => requireDesignSkills(loaded, ['interview', 'spec', 'slicing'])).not.toThrow()
  // A phase needs every one of its names, not just one.
  const partial: Ticket = { ...design, design: { ...design.design!, skillLoads: [load('interview', 'eng-grilling')] } }
  expect(() => requireDesignSkills(partial, ['interview'])).toThrow(/eng-domain-modeling/u)
})
