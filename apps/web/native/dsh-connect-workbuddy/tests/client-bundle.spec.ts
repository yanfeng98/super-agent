/**
 * The BUILT browser half, as the shell's module loader receives it.
 *
 * `tests/client-runtime-imports.spec.ts` guards the source rules; this file
 * checks the artifact those rules produce. The two are not interchangeable: a
 * source-level rule cannot see the emitted banner, the chosen module id, or
 * the final `require` calls, and a broken client build is invisible at boot —
 * the host serves models while the page silently loses every surface
 * (settings page, credit reading, model label, panel, overlay).
 *
 * The module id also has a second home: `cordis.patch.yml` names the Loader row
 * that mounts this plugin. The client bundle registers itself under that same
 * id, and the shell matches the two to activate the entry. Asserting them as a
 * pair keeps a rename from passing the build while the row stops loading.
 *
 * The bundle is EXECUTED against the installed React 19 line, with a `require`
 * that answers exactly the modules the shell seeds. That is the cheapest
 * honest proof that the CommonJS factory is well-formed and that no fourth
 * module snuck into the load-time graph.
 */
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const bundlePath = join(root, 'lib', 'client.js')
const built = existsSync(bundlePath)

const nodeRequire = createRequire(import.meta.url)

/** The plugin id the Loader row and the client bundle must agree on. */
function patchRowId(): string {
  const patch = readFileSync(join(root, 'cordis.patch.yml'), 'utf8')
  const match = /^\s*- id:\s*(\S+)\s*$/m.exec(patch)
  if (match?.[1] === undefined) throw new Error('cordis.patch.yml declares no row id')
  return match[1]
}

/** Every module specifier the built bundle asks the shell for. */
function requiredModules(source: string): string[] {
  return [...source.matchAll(/\brequire\("([^"]+)"\)/g)]
    .map(match => match[1] as string)
}

/** The module table the browser side actually seeds (react, jsx runtime, react-dom). */
function shellModules(): Record<string, unknown> {
  return {
    'react': nodeRequire('react') as Record<string, unknown>,
    'react/jsx-runtime': nodeRequire('react/jsx-runtime') as Record<string, unknown>,
    'react-dom': nodeRequire('react-dom') as Record<string, unknown>,
  }
}

describe('the built client entry is the module-loader bundle the shell loads', () => {
  it.skipIf(!built)('opens with the module-loader banner under the Loader row id', () => {
    const source = readFileSync(bundlePath, 'utf8')
    expect(source.startsWith('window.__ModuleLoader__.load(')).toBe(true)
    const banner = /window\.__ModuleLoader__\.load\(\{\s*id:\s*"([^"]+)"/.exec(source)
    expect(banner?.[1]).toBe(patchRowId())
    expect(banner?.[1]).toBe('dsh-connect-workbuddy')
    // The loader hands the factory a `require`; a stray ESM export would not be
    // reachable through it.
    expect(/^\s*export\s/m.test(source)).toBe(false)
    expect(source).toMatch(/return module\.exports;\s*\}\s*\}\);\s*$/)
  })

  it.skipIf(!built)('requires only the modules the shell seeds, and keeps them external', () => {
    const source = readFileSync(bundlePath, 'utf8')
    expect([...new Set(requiredModules(source))].sort()).toEqual([
      'react',
      'react-dom',
      'react/jsx-runtime',
    ])
    // An inlined react-dom would carry its development guard into the browser,
    // where `process` does not exist — the whole entry then fails to import.
    expect(source).not.toContain('react-dom.development')
    expect(source).not.toContain('react-dom.production')
  })

  it.skipIf(!built)('runs on the fork\'s React 19 line', () => {
    const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      peerDependencies?: Record<string, string>
      devDependencies?: Record<string, string>
    }
    expect(manifest.peerDependencies?.['react']).toBe('^19.3.1')
    expect(nodeRequire('react/package.json').version as string).toMatch(/^19\./)
    expect(nodeRequire('react-dom/package.json').version as string).toMatch(/^19\./)
  })

  it.skipIf(!built)('evaluates into the plugin entry the shell applies', () => {
    const source = readFileSync(bundlePath, 'utf8')
    const registrations: { id: string, factory: (require: (id: string) => unknown) => Record<string, unknown> }[] = []
    new Function('window', source)({ __ModuleLoader__: { load: (registration: never) => registrations.push(registration) } })
    expect(registrations).toHaveLength(1)
    const registration = registrations[0]!
    const modules = shellModules()
    const exports = registration.factory((id: string) => {
      const found = modules[id]
      if (found === undefined) throw new Error(`client bundle required "${id}", which the shell does not seed`)
      return found
    })
    expect(exports['name']).toBe('dsh-connect-workbuddy-client')
    expect(exports['inject']).toEqual(['slots', 'locale'])
    expect(exports['apply']).toBeTypeOf('function')
  })
})
