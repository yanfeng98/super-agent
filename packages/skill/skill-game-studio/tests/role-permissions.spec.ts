import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { ToolArgsError } from '@deepseek-ai/dsh-tools'
import { rolePermissions } from '../src/role-permissions.ts'

const map = new URL('../assets/role-permissions.json', import.meta.url)

it('maps every upstream agent and keeps the generated map in sync', async () => {
  execFileSync(process.execPath,
    [fileURLToPath(new URL('../scripts/generate-role-permissions.mjs', import.meta.url)), '--check'])
  const catalog = JSON.parse(await readFile(map, 'utf8')) as { roles: Record<string, unknown> }
  expect(Object.keys(catalog.roles)).toHaveLength(49)
})

it('lists the roles and shows one role grant with the tools it withholds', async () => {
  const listing = await rolePermissions({})
  expect(listing).toContain('Game Studio roles (49)')
  expect(listing).toContain('- game-studio-art-director: allow read, glob, grep, write, edit, web_search; deny bash, game_studio_delegate')

  const role = await rolePermissions({ role: 'game-studio-art-director' })
  expect(role).toContain('Upstream tools: Read, Glob, Grep, Write, Edit, WebSearch')
  expect(role).toContain('Upstream disallowed: Bash')
  expect(role).toContain('DSH tools withheld: bash, game_studio_delegate')
  expect(role).toContain('Upstream memory: project')
})

it('refuses an unknown role id', async () => {
  await expect(rolePermissions({ role: 'game-studio-nope' })).rejects.toThrow(ToolArgsError)
})

it('matches every preset policy to the recorded grant', async () => {
  const catalog = JSON.parse(await readFile(map, 'utf8')) as {
    roles: Record<string, { denied: string[] }>
  }
  const patch = await readFile(new URL('../roles.patch.yml', import.meta.url), 'utf8')
  const entries = patch.split('    - id: game-studio-role-').slice(1)
  expect(entries).toHaveLength(49)
  for (const entry of entries) {
    const role = /^([a-z0-9-]+)/u.exec(entry)?.[1] ?? ''
    const preset = `game-studio-${role}`
    const deny = /deny: \[([^\]]*)\]/u.exec(entry)?.[1]?.split(', ').filter(Boolean) ?? []
    const recorded = catalog.roles[preset]
    if (recorded === undefined) throw new Error(`No recorded grant for ${preset}`)
    expect(deny.sort(), preset).toEqual([...recorded.denied].sort())
  }
})
