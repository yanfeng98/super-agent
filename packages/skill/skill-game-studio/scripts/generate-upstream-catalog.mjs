/** Index the extracted pinned Studio tree so a Session can open one upstream file by id. */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const base = new URL('../', import.meta.url)
const tree = fileURLToPath(new URL('assets/upstream-tree/', base))
const pin = JSON.parse(readFileSync(new URL('upstream/upstream.json', base), 'utf8'))
const inventory = JSON.parse(readFileSync(new URL('upstream/inventory.json', base), 'utf8'))
const craft = JSON.parse(readFileSync(new URL('assets/threejs-craft/upstream.json', base), 'utf8'))

/** Areas of the pinned tree, in the order the reference view lists them. */
const AREAS = [
  { kind: 'skill', path: '.claude/skills' },
  { kind: 'role', path: '.claude/agents' },
  { kind: 'hook', path: '.claude/hooks' },
  { kind: 'rule', path: '.claude/rules' },
  { kind: 'genre', path: '.claude/genres' },
  { kind: 'engine', path: 'docs/engine-reference' },
  { kind: 'script', path: '.claude/scripts' },
  { kind: 'engineStart', path: '.claude/engines' },
  { kind: 'doc', path: 'docs' },
  { kind: 'studioTest', path: 'studio-tests' },
  { kind: 'project', path: '' },
]

function walk(dir, prefix = '') {
  const out = []
  for (const entry of readdirSync(new URL(dir, `file://${tree}/`), { withFileTypes: true })) {
    const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`
    if (entry.isDirectory()) out.push(...walk(`${dir}/${entry.name}`, path))
    else out.push(path)
  }
  return out
}

const files = walk('.').sort()
const entries = []
for (const file of files) {
  // The first area whose path prefixes the file wins, so `docs/engine-reference` outranks `docs`.
  const area = AREAS.find(candidate => candidate.path === '' || file.startsWith(`${candidate.path}/`))
  entries.push({ kind: area.kind, path: file })
}

const workflows = inventory.workflows.map(record => ({
  id: record.path.split('/')[2],
  path: record.path,
  dshSkill: record.dshSkill,
  status: record.status,
}))

const catalog = {
  repository: pin.repository,
  revision: pin.commit,
  license: pin.license,
  areas: AREAS.filter(area => area.path !== '').map(area => ({
    kind: area.kind,
    path: area.path,
    count: entries.filter(entry => entry.kind === area.kind).length,
  })).concat([{ kind: 'project', path: '', count: entries.filter(entry => entry.kind === 'project').length }]),
  workflows,
  entries,
  // The craft pack is a second upstream: its entries are vendored, never counted as studio workflow ports.
  vendored: [{
    provider: craft.provider,
    repository: craft.repository,
    revision: craft.commit,
    license: craft.license.spdx,
    skills: craft.skills,
    workflowPorts: craft.workflowPorts,
  }],
}
const target = new URL('assets/upstream-tree.catalog.json', base)
const body = JSON.stringify(catalog, null, 2) + '\n'
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== body) throw new Error('The generated upstream reference catalog is out of date.')
} else {
  writeFileSync(target, body)
}
