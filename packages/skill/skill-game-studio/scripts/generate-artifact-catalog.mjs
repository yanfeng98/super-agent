/** Project the pinned Studio's workflow catalog into the DSH artifact scanner. */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'

const base = new URL('../', import.meta.url)
const upstream = '.claude/docs/workflow-catalog.yaml'
const archive = fileURLToPath(new URL('upstream/game-studios.tar.gz', base))
const pin = JSON.parse(readFileSync(new URL('upstream/upstream.json', base), 'utf8'))
const original = parse(execFileSync('tar', ['-xOf', archive, upstream], { encoding: 'utf8' }), { maxAliasCount: 0 })

function routeMap(routes) {
  return Object.fromEntries(Object.entries(routes).map(([id, { label, steps }]) => [id, {
    label,
    steps: steps.map(({ id, name, required, repeatable, artifact }) => ({
      id, name, required: required === true, repeatable: repeatable === true,
      ...(artifact ? { artifact } : {}),
    })),
  }]))
}

const projected = { source: upstream, revision: pin.commit, phases: routeMap(original.phases), paths: routeMap(original.paths) }
const target = new URL('assets/game-studio-review/artifact-catalog.json', base)
const body = JSON.stringify(projected, null, 2) + '\n'
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== body) throw new Error('The generated DSH artifact catalog is out of date.')
} else {
  writeFileSync(target, body)
}
