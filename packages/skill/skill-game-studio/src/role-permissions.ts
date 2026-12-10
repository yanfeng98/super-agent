/** Show each Game Studio role's upstream tool grant and the DSH tools it admits. */
import { readFile } from 'node:fs/promises'
import { ToolArgsError } from '@deepseek-ai/dsh-tools'
import { assetUrl } from './asset-root.ts'

/** One role's recorded grant. */
interface RolePermission {
  /** Tool names the upstream agent file grants, as written there. */
  readonly upstream: { readonly tools: readonly string[]; readonly disallowed: readonly string[] }
  /** DSH tools the grant admits. */
  readonly allowed: readonly string[]
  /** DSH tools the grant withholds. */
  readonly denied: readonly string[]
  /** Upstream memory scope, when the agent declares one. */
  readonly memory?: string
}

/** The generated role map. */
interface RoleCatalog {
  /** Directory the agents were read from. */
  readonly source: string
  /** Pinned upstream commit. */
  readonly revision: string
  /** One entry per agent file. */
  readonly roles: Readonly<Record<string, RolePermission>>
}

/**
 * Read the generated role map.
 * @returns The parsed catalog.
 */
async function catalog(): Promise<RoleCatalog> {
  return JSON.parse(await readFile(assetUrl('role-permissions.json'), 'utf8')) as RoleCatalog
}

/**
 * List every role, or one role's grant.
 * @param input - Optional role id.
 * @returns The list or the selected role.
 * @throws When the selected role is not in the map.
 */
export async function rolePermissions(input: { role?: string }): Promise<string> {
  const map = await catalog()
  const ids = Object.keys(map.roles).sort()
  if (input.role === undefined) {
    return [
      `Game Studio roles (${ids.length}) from ${map.source} at ${map.revision.slice(0, 12)}.`,
      'Pass a role id to see the grant it carries. A denied tool is one the upstream agent file did not grant, or explicitly disallowed.',
      ...ids.map((id) => {
        const role = map.roles[id] as RolePermission
        return `- ${id}: allow ${role.allowed.join(', ') || '(none)'}${role.denied.length === 0 ? '' : `; deny ${role.denied.join(', ')}`}`
      }),
    ].join('\n')
  }
  const role = map.roles[input.role]
  if (role === undefined) {
    throw new ToolArgsError([`Unknown Game Studio role ${JSON.stringify(input.role)}. Use the roles view to list ids.`])
  }
  return [
    `Game Studio role ${input.role} (upstream ${map.revision.slice(0, 12)})`,
    `Upstream tools: ${role.upstream.tools.join(', ') || '(none)'}`,
    ...(role.upstream.disallowed.length === 0 ? [] : [`Upstream disallowed: ${role.upstream.disallowed.join(', ')}`]),
    `DSH tools allowed: ${role.allowed.join(', ') || '(none)'}`,
    `DSH tools withheld: ${role.denied.join(', ') || '(none)'}`,
    ...(role.memory === undefined ? [] : [`Upstream memory: ${role.memory}`]),
    'This record is evidence for review. A preset adopts it only when its composition denies the withheld tools.',
  ].join('\n')
}
