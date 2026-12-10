/** Map each pinned upstream agent's tool grant onto the DSH tools it implies. */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const base = new URL('../', import.meta.url)
const archive = fileURLToPath(new URL('upstream/game-studios.tar.gz', base))

/** Upstream Claude tool name → DSH tool names it authorizes. */
const MAP = {
  Read: ['read'],
  Glob: ['glob'],
  Grep: ['grep'],
  Write: ['write'],
  Edit: ['edit'],
  Bash: ['bash'],
  WebSearch: ['web_search'],
  WebFetch: ['web_search'],
  Agent: ['game_studio_delegate'],
  Task: ['game_studio_delegate'],
  // The question UI is not a tool; DSH asks through the Session.
  AskUserQuestion: [],
}

/** DSH tools a role can be denied when upstream did not grant them. */
const DENIABLE = ['read', 'glob', 'grep', 'write', 'edit', 'bash', 'web_search', 'game_studio_delegate']

const listing = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' })
  .split('\n').filter(path => /^\.claude\/agents\/[^/]+\.md$/u.test(path)).sort()

const roles = {}
for (const path of listing) {
  const body = execFileSync('tar', ['-xzOf', archive, path], { encoding: 'utf8' })
  const front = /^---\n([\s\S]*?)\n---/u.exec(body)?.[1] ?? ''
  const field = name => new RegExp(`^${name}:\\s*(.+)$`, 'mu').exec(front)?.[1]?.trim()
  const list = text => (text ?? '').split(',').map(item => item.trim()).filter(Boolean)
  const granted = new Set(list(field('tools')).flatMap(name => MAP[name] ?? []))
  for (const name of list(field('disallowedTools'))) for (const dsh of MAP[name] ?? []) granted.delete(dsh)
  const id = path.split('/').pop().replace(/\.md$/u, '')
  roles[`game-studio-${id}`] = {
    upstream: { tools: list(field('tools')), disallowed: list(field('disallowedTools')) },
    allowed: DENIABLE.filter(name => granted.has(name)),
    denied: DENIABLE.filter(name => !granted.has(name)),
    ...(field('memory') === undefined ? {} : { memory: field('memory') }),
  }
}

const catalog = { source: '.claude/agents', revision: JSON.parse(readFileSync(new URL('upstream/upstream.json', base), 'utf8')).commit, roles }
const target = new URL('assets/role-permissions.json', base)
const body = JSON.stringify(catalog, null, 2) + '\n'
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== body) throw new Error('The generated role permission map is out of date.')
} else {
  writeFileSync(target, body)
}
console.log(`Mapped ${Object.keys(roles).length} upstream agents.`)
