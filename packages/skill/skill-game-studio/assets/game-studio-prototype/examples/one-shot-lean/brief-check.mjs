/** Reconcile the approved one-shot brief with the browser observations. */
import assert from 'node:assert/strict'

const sections = new Map([
  ['features', 'F'], ['mvp', 'F'], ['first minute', 'M'], ['challenge', 'C'],
  ['look and references', 'L'], ['label and art direction', 'L'], ['your systems', 'S'],
])
const outcomes = new Set(['missing', 'broken', 'not_assessed'])
const measured = new Set(['movement-and-score', 'start-and-pause', 'result', 'figures', 'text'])

function checklist(markdown) {
  const items = new Map()
  const counters = new Map()
  let section
  let fence
  const source = markdown.replace(/<!--[\s\S]*?-->/gu, '')
  for (const line of source.split(/\r?\n/u)) {
    const marker = /^ {0,3}(\x60{3,}|~{3,})/u.exec(line)?.[1]
    if (marker) {
      if (!fence) fence = marker
      else if (marker.startsWith(fence)) fence = undefined
      continue
    }
    if (fence) continue
    const heading = /^ {0,3}#{1,6}[ \t]+(.+?)\s*#*\s*$/u.exec(line)?.[1]
    if (heading) {
      section = sections.get(heading.trim().toLowerCase())
      continue
    }
    const text = line.trim().replace(/^(?:[-*+]|\d+[.)])\s+/u, '').trim()
    if (!section || !text || /^\|/u.test(text)) continue
    if (section === 'S' && !/\b(?:in the slice|thin stand-in)\b/iu.test(text)) continue
    const count = (counters.get(section) ?? 0) + 1
    counters.set(section, count)
    items.set(section + count, text)
  }
  assert.ok(items.size && items.size <= 64, 'The brief must contain between 1 and 64 checklist items')
  return items
}

export function readBriefChecklist(input, artSources = ['game.mjs', 'index.html']) {
  const items = checklist(input.read('brief.md').toString('utf8'))
  const plan = JSON.parse(input.read('playtest-brief.json').toString('utf8'))
  assert.ok(plan?.version === 1 && Array.isArray(plan.items) && plan.items.length <= 64, 'Invalid playtest brief evidence')
  const mapped = new Map()
  for (const row of plan.items) {
    assert.ok(row && items.has(row.id) && !mapped.has(row.id) && typeof row.note === 'string' && row.note.trim() &&
      row.note.length <= 512 && (row.check ? measured.has(row.check) && row.status === undefined : outcomes.has(row.status)),
    'Invalid or duplicated brief evidence mapping for ' + JSON.stringify(row?.id))
    mapped.set(row.id, { note: row.note, ...(row.check ? { check: row.check } : { status: row.status }) })
  }
  const absent = [...items.keys()].filter(id => !mapped.has(id))
  assert.deepEqual(absent, [], 'Unlisted brief checklist items: ' + absent.join(', '))
  if (plan.allowEmoji !== true) {
    for (const file of artSources) {
      assert.doesNotMatch(input.read(file).toString('utf8'), /\p{Emoji_Presentation}|\uFE0F/u,
        'Emoji art found in ' + file)
    }
  }
  return [...items].map(([id, text]) => ({ id, text, ...mapped.get(id) }))
}

export function assessBrief(rows, checks) {
  return rows.map(({ id, text, note, status, check }) => ({
    id, text, note, status: status ?? (checks[check] === true ? 'pass' : 'not_assessed'), ...(check ? { check } : {}),
  }))
}
