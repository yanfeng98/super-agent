import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context, Service } from '@deepseek-ai/cordis'
import TeamService from '../src/index.ts'
import type { TeamConfigDefinition, TeamDefinitionRoots } from '../src/types.ts'
import {
  definitionRoots,
  listNamedTeamDefinitions,
  loadNamedTeamDefinition,
  parseConfigTeamDefinitions,
  parseNamedTeamDefinition,
  validateDefinitionName,
} from '../src/definitions.ts'

const temporary: string[] = []

function root(): string {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-team-def-'))
  temporary.push(directory)
  return directory
}

/** Write a JSONC definition file and return its absolute path. */
function writeDefinition(scopeRoot: string, name: string, text: string): string {
  const directory = join(scopeRoot, name)
  mkdirSync(directory, { recursive: true })
  const path = join(directory, 'config.json')
  writeFileSync(path, text)
  return path
}

/** Assert a typed definition failure whose message names an offending key. */
async function expectInvalid(promise: Promise<unknown>, key: string): Promise<void> {
  try {
    await promise
    expect.unreachable('expected an invalid definition failure')
  } catch (error) {
    expect(error).toMatchObject({ code: 'TEAM_INVALID_DEFINITION' })
    expect(error instanceof Error ? error.message : String(error)).toContain(key)
  }
}

afterEach(() => {
  vi.unstubAllEnvs()
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true })
})

describe('Named team definition loading', () => {
  it('loads a user-scoped definition with resolved member specs and boundaries through the Team service', async () => {
    const home = root()
    vi.stubEnv('DSH_HOME', home)
    const cwd = root()
    writeDefinition(join(home, 'teams'), 'alpha', JSON.stringify({
      members: [
        { category: 'quick-task', provider: 'mock', model: 'gpt-5', prompt: 'Review the diff.' },
        { category: 'deep-analysis', prompt: 'Trace the failure.' },
      ],
      boundaries: { maxMembers: 8, maxParallel: 4, maxMessageBytes: 32_768 },
    }))

    const definition = await new TeamService(new Context()).getDefinition('alpha', cwd)

    expect(definition).toMatchObject({
      name: 'alpha',
      scope: 'user',
      members: [
        { category: 'quick-task', provider: 'mock', model: 'gpt-5', prompt: 'Review the diff.' },
        { category: 'deep-analysis', prompt: 'Trace the failure.' },
      ],
      boundaries: { maxMembers: 8, maxParallel: 4, maxMessageBytes: 32_768 },
    })
    expect(definition?.sourcePath).toBe(join(home, 'teams', 'alpha', 'config.json'))
  })

  it('lets a project-scoped definition override the user-scoped one of the same name', async () => {
    const home = root()
    vi.stubEnv('DSH_HOME', home)
    const cwd = root()
    writeDefinition(join(home, 'teams'), 'shared', JSON.stringify({
      members: [{ category: 'user-only', prompt: 'from user' }],
      boundaries: { maxMembers: 1 },
    }))
    writeDefinition(join(cwd, '.dsh', 'teams'), 'shared', JSON.stringify({
      members: [{ category: 'project-only', prompt: 'from project' }],
      boundaries: { maxParallel: 2 },
    }))

    const definition = await new TeamService(new Context()).getDefinition('shared', cwd)

    expect(definition?.scope).toBe('project')
    expect(definition?.members).toEqual([{ category: 'project-only', prompt: 'from project' }])
    expect(definition?.boundaries).toEqual({ maxParallel: 2 })
    expect(definition?.sourcePath).toBe(join(cwd, '.dsh', 'teams', 'shared', 'config.json'))
  })

  it('names the offending boundary key when a definition is invalid at load', async () => {
    const roots: TeamDefinitionRoots = { user: join(root(), 'teams'), project: join(root(), '.dsh', 'teams') }
    writeDefinition(roots.user, 'broken', JSON.stringify({ boundaries: { maxParallel: 0 } }))

    await expectInvalid(loadNamedTeamDefinition('broken', roots), 'boundaries.maxParallel')
  })

  it('names the offending member key when a member spec is invalid', async () => {
    await expectInvalid(
      Promise.resolve().then(() => parseNamedTeamDefinition(
        'broken',
        JSON.stringify({ members: [{ category: 'quick-task' }] }),
        '/definitions/broken/config.json',
        'user',
      )),
      'members[0].prompt',
    )
  })

  it('requires provider and model to be declared together', () => {
    const path = '/definitions/broken/config.json'
    expect(() => parseNamedTeamDefinition(
      'broken',
      JSON.stringify({ members: [{ category: 'c', model: 'm', prompt: 'p' }] }),
      path,
      'user',
    )).toThrow('members[0].model requires provider')
    expect(() => parseNamedTeamDefinition(
      'broken',
      JSON.stringify({ members: [{ category: 'c', provider: 'p', prompt: 'p' }] }),
      path,
      'user',
    )).toThrow('members[0].provider requires model')
    expect(parseNamedTeamDefinition(
      'paired',
      JSON.stringify({ members: [{ category: 'c', provider: 'p', model: 'm', prompt: 'p' }] }),
      path,
      'user',
    ).members).toEqual([{ category: 'c', provider: 'p', model: 'm', prompt: 'p' }])
  })

  it('rejects unrecognized definition, member and boundary keys with the key named', async () => {
    const path = '/definitions/broken/config.json'
    await expectInvalid(
      Promise.resolve().then(() => parseNamedTeamDefinition('broken', '{"surprise": 1}', path, 'user')),
      'surprise',
    )
    await expectInvalid(
      Promise.resolve().then(() => parseNamedTeamDefinition(
        'broken',
        '{"members": [{"category": "c", "prompt": "p", "extra": 1}]}',
        path,
        'user',
      )),
      'members[0].extra',
    )
    await expectInvalid(
      Promise.resolve().then(() => parseNamedTeamDefinition(
        'broken',
        '{"boundaries": {"baseDir": "tmp"}}',
        path,
        'user',
      )),
      'boundaries.baseDir',
    )
  })

  it('accepts JSONC comments and trailing commas without losing string contents', () => {
    const text = `{
      // a leading line comment
      "members": [
        { "category": "quick-task", /* inline */ "prompt": "keep , } in text", },
      ],
      "boundaries": { "maxMembers": 2, },
    }`

    const definition = parseNamedTeamDefinition('jsonc', text, '/definitions/jsonc/config.json', 'project')

    expect(definition.members).toEqual([{ category: 'quick-task', prompt: 'keep , } in text' }])
    expect(definition.boundaries).toEqual({ maxMembers: 2 })
  })

  it('returns undefined when neither scope has the definition', async () => {
    const roots: TeamDefinitionRoots = { user: join(root(), 'teams'), project: join(root(), '.dsh', 'teams') }
    expect(await loadNamedTeamDefinition('absent', roots)).toBeUndefined()
  })

  it('lists definitions from both scopes with the project definition winning', async () => {
    const home = root()
    vi.stubEnv('DSH_HOME', home)
    const cwd = root()
    writeDefinition(join(home, 'teams'), 'only-user', JSON.stringify({ members: [] }))
    writeDefinition(join(home, 'teams'), 'both', JSON.stringify({ members: [{ category: 'user', prompt: 'u' }] }))
    writeDefinition(join(cwd, '.dsh', 'teams'), 'both', JSON.stringify({ members: [{ category: 'project', prompt: 'p' }] }))
    writeDefinition(join(cwd, '.dsh', 'teams'), 'only-project', JSON.stringify({ boundaries: { maxParallel: 3 } }))

    const definitions = await new TeamService(new Context()).listDefinitions(cwd)

    expect(definitions.map(definition => definition.name)).toEqual(['both', 'only-project', 'only-user'])
    expect(definitions[0]?.members).toEqual([{ category: 'project', prompt: 'p' }])
    expect(definitions[1]?.boundaries).toEqual({ maxParallel: 3 })
  })

  it('fails loud on malformed JSONC instead of silently skipping it', async () => {
    const roots: TeamDefinitionRoots = { user: join(root(), 'teams'), project: join(root(), '.dsh', 'teams') }
    writeDefinition(roots.project, 'broken', '{ "members": [ ]')

    await expectInvalid(listNamedTeamDefinitions(roots), 'invalid JSONC')
    await expectInvalid(loadNamedTeamDefinition('broken', roots), 'invalid JSONC')
  })

  it('rejects a definition name that could escape a scope root', () => {
    expect(() => validateDefinitionName('ok-name.1')).not.toThrow()
    for (const name of ['../escape', 'a/b', '..']) {
      try {
        validateDefinitionName(name)
        expect.unreachable('expected an invalid name failure')
      } catch (error) {
        expect(error).toMatchObject({ code: 'TEAM_INVALID_DEFINITION' })
      }
    }
  })

  it('resolves user and project roots from DSH_HOME and the given cwd', () => {
    const home = root()
    vi.stubEnv('DSH_HOME', home)
    const cwd = root()
    expect(definitionRoots(cwd)).toEqual({
      user: join(home, 'teams'),
      project: join(cwd, '.dsh', 'teams'),
    })
  })

  it('accepts all six boundaries at load and validates each value', async () => {
    const boundaries = {
      maxMembers: 8,
      maxParallel: 4,
      wallClockMs: 7_200_000,
      maxTurnsPerMember: 500,
      maxMessageBytes: 32_768,
      maxUnreadBytes: 262_144,
    }
    const path = '/definitions/all-boundaries/config.json'
    expect(parseNamedTeamDefinition('all-boundaries', JSON.stringify({ boundaries }), path, 'project').boundaries)
      .toEqual(boundaries)

    for (const key of Object.keys(boundaries) as (keyof typeof boundaries)[]) {
      for (const value of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, '4', null, true]) {
        await expectInvalid(
          Promise.resolve().then(() => parseNamedTeamDefinition(
            'invalid',
            JSON.stringify({ boundaries: { [key]: value } }),
            path,
            'user',
          )),
          `boundaries.${key}`,
        )
      }
    }
  })

  it('rejects baseDir and pollInterval as boundary keys', async () => {
    const path = '/definitions/rejected/config.json'
    for (const key of ['baseDir', 'pollInterval']) {
      const value = key === 'baseDir' ? 'tmp' : 1000
      await expectInvalid(
        Promise.resolve().then(() => parseNamedTeamDefinition(
          'rejected',
          JSON.stringify({ boundaries: { [key]: value } }),
          path,
          'user',
        )),
        `boundaries.${key}`,
      )
    }
  })

  it('fails startup when a visible named definition is invalid', async () => {
    const home = root()
    vi.stubEnv('DSH_HOME', home)
    writeDefinition(join(home, 'teams'), 'broken', JSON.stringify({ boundaries: { maxParallel: 0 } }))

    class DirectTeamService extends TeamService {
      initialize(): Promise<void> { return this[Service.init]() }
    }

    try {
      await new DirectTeamService(new Context()).initialize()
      expect.unreachable('expected startup to fail')
    } catch (error) {
      expect(error).toMatchObject({ code: 'TEAM_INVALID_DEFINITION' })
      expect(error instanceof Error ? error.message : String(error)).toContain('boundaries.maxParallel')
    }
  })

  it('ranks settings definitions above user files and below project files', async () => {
    const home = root()
    vi.stubEnv('DSH_HOME', home)
    const cwd = root()
    writeDefinition(join(home, 'teams'), 'both', JSON.stringify({ members: [{ category: 'user', prompt: 'u' }] }))
    writeDefinition(join(cwd, '.dsh', 'teams'), 'project-only', JSON.stringify({ boundaries: { maxParallel: 2 } }))
    const configured = parseConfigTeamDefinitions([
      { name: 'both', members: [{ category: 'settings', prompt: 's' }] },
      { name: 'settings-only', boundaries: { maxMembers: 3 } },
    ], 'settings:agent-team/definitions')

    const definitions = await listNamedTeamDefinitions(definitionRoots(cwd), configured)

    expect(definitions.map(definition => definition.name)).toEqual(['both', 'project-only', 'settings-only'])
    expect(definitions[0]?.members).toEqual([{ category: 'settings', prompt: 's' }])
    expect(definitions[0]?.scope).toBe('user')
    expect(definitions[2]?.boundaries).toEqual({ maxMembers: 3 })
  })

  it('rejects malformed settings definitions with the same strict keys as JSONC files', async () => {
    await expectInvalid(
      Promise.resolve().then(() => parseConfigTeamDefinitions([
        JSON.parse('{"name":"bad","members":[{"category":"quick-task","prompt":"p","surprise":1}]}') as TeamConfigDefinition,
      ], 'settings:agent-team/definitions')),
      'members[0].surprise',
    )
  })

  it('exposes settings definitions through the Team service and fails loud on invalid JSON', async () => {
    const home = root()
    vi.stubEnv('DSH_HOME', home)
    const cwd = root()
    const text = JSON.stringify([{ name: 'from-web', members: [{ category: 'quick-task', prompt: 'Review' }] }])
    const service = new TeamService(new Context(), TeamService.Config({ definitions: text }))
    expect((await service.listDefinitions(cwd)).map(definition => definition.name)).toEqual(['from-web'])
    expect(await service.getDefinition('from-web', cwd)).toMatchObject({
      name: 'from-web',
      scope: 'user',
      members: [{ category: 'quick-task', prompt: 'Review' }],
    })
    expect(() => new TeamService(new Context(), TeamService.Config({ definitions: '{' })))
      .toThrow('invalid JSON')
  })
})
