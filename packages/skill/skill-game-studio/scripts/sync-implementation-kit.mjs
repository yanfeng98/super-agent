#!/usr/bin/env node
/**
 * Rebuild `assets/implementation-kit/` from a checkout of the pinned upstream.
 *
 * The kit publishes one skill entry and keeps the upstream guides, references, scripts and assets as
 * read-only recipes. This script converts each upstream `SKILL.md` into `guide.md`, rewrites the names
 * the kit does not ship, regenerates the catalog and records, and preserves the hand-maintained
 * `KNOWN-ISSUES.md` and `SKILL.md`. Run it from the package directory; it never runs in CI.
 *
 * Usage: node scripts/sync-implementation-kit.mjs --source <upstream-checkout> [--check]
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cp, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse as parseYaml } from 'yaml'

const COMMIT = '38c4a0267b7fc7e454a53186992ba30d209f04ac'
const CHECKED_AT = '2026-12-13'
const PACKAGE = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const KIT = join(PACKAGE, 'assets', 'implementation-kit')
const SKILL_NAME = 'game-studio-implementation'
const ENGINES = ['godot', 'unity', 'unreal', 'ebitengine', 'bevy', 'defold', 'love2d', 'pygame', 'roblox', 'phaser', 'pixijs']
const ENGINE_LABEL = {
  godot: 'Godot', unity: 'Unity', unreal: 'Unreal Engine', ebitengine: 'Ebitengine', bevy: 'Bevy',
  defold: 'Defold', love2d: 'LOVE', pygame: 'pygame', roblox: 'Roblox', phaser: 'Phaser', pixijs: 'PixiJS',
}
const REWRITES = {
  $router: '$game-studio',
  'threejs-scene-setup': 'threejs-game-director',
  'threejs-gltf-loading': 'threejs-game-director',
  'threejs-materials-lighting': 'threejs-game-director',
}

/** Read one `--name value` option. */
function option(name) {
  const index = process.argv.indexOf(`--${name}`)
  return index === -1 ? undefined : process.argv[index + 1]
}

const source = option('source')
if (!source) {
  console.error('Pass the upstream checkout: --source <directory>')
  process.exit(2)
}
const check = process.argv.includes('--check')

/** Hash one file. */
const hash = async path => createHash('sha256').update(await readFile(path)).digest('hex')

/** Split the frontmatter from a skill body. */
function frontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/u.exec(text)
  if (!match) throw new Error('missing frontmatter')
  return { meta: parseYaml(match[1]), body: text.slice(match[0].length) }
}

/** Map an upstream skill directory to its kit family, engine and path. */
function locate(directory) {
  const parts = relative(join(source, 'skills'), directory).split(sep)
  const top = parts[0]
  const name = parts.at(-1)
  if (top === 'godot') return ['engine', 'godot', `engines/godot/${name}`]
  if (top === 'unity') return ['engine', 'unity', `engines/unity/${name}`]
  if (top === 'unreal') return ['engine', 'unreal', `engines/unreal/${name}`]
  if (top === 'ebitengine') return ['engine', 'ebitengine', `engines/ebitengine/${name}`]
  if (top === 'web-engines') {
    return name.startsWith('phaser') ? ['engine', 'phaser', `engines/phaser/${name}`] : ['engine', 'pixijs', `engines/pixijs/${name}`]
  }
  if (top === 'other-engines') {
    const engine = { 'bevy-ecs': 'bevy', 'defold-core': 'defold', 'love2d-core': 'love2d', 'pygame-core': 'pygame' }[name]
      ?? (name.startsWith('roblox') ? 'roblox' : undefined)
    if (!engine) throw new Error(`unknown engine ${name}`)
    return ['engine', engine, `engines/${engine}/${name}`]
  }
  if (top === 'disciplines') return ['discipline', undefined, `disciplines/${name}`]
  if (top === 'genres') return ['genre', undefined, `genres/${name}`]
  if (top === 'workflows') return ['workflow', undefined, `workflows/${name}`]
  throw new Error(`unknown family ${top}`)
}

/** Copy one topic tree without the parts the kit excludes. */
async function copyTopic(from, to) {
  for (const entry of await readdir(from, { withFileTypes: true })) {
    if (entry.name === 'SKILL.md' || entry.name.startsWith('README') || entry.name === 'agents') continue
    const fromPath = join(from, entry.name)
    const toPath = join(to, entry.name)
    if (entry.isDirectory()) {
      await cp(fromPath, toPath, { recursive: true })
    } else {
      await cp(fromPath, toPath)
    }
  }
}

async function walk(directory, out = []) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) await walk(path, out)
    else out.push(path)
  }
  return out
}

async function build(target) {
  const skills = join(target, 'skills', SKILL_NAME)
  const refs = join(skills, 'references')
  const upstream = join(target, 'upstream')
  await mkdir(refs, { recursive: true })
  await mkdir(upstream, { recursive: true })
  // Hand-maintained corrections travel with the kit; copy them before regenerating the topics.
  try {
    await cp(join(KIT, 'upstream', 'overrides'), join(upstream, 'overrides'), { recursive: true })
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }

  const topics = []
  const files = []
  const overrideRecords = []
  for (const family of await readdir(join(source, 'skills'), { withFileTypes: true })) {
    if (!family.isDirectory()) continue
    for (const entry of await readdir(join(source, 'skills', family.name), { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('threejs-')) continue
      const directory = join(source, 'skills', family.name, entry.name)
      const [kind, engine, rel] = locate(directory)
      const { meta, body: raw } = frontmatter(await readFile(join(directory, 'SKILL.md'), 'utf8'))
      let body = raw
      let modified = false
      for (const [from, to] of Object.entries(REWRITES)) {
        if (body.includes(from)) {
          body = body.split(from).join(to)
          modified = true
        }
      }
      // The Godot guides call the sibling topic's checker. Make that path resolve from the guide's
      // own folder instead of repeating the upstream skill-root assumption.
      if (rel.startsWith('engines/godot/') && !rel.endsWith('godot-nodes-scenes')) {
        const rewritten = body.replace(/the `godot-nodes-scenes` skill's\s+`scripts\/check_godot_project\.py[^`]*`/gu,
          '`../godot-nodes-scenes/scripts/check_godot_project.py`')
        if (rewritten !== body) {
          body = rewritten
          modified = true
        }
      }
      await mkdir(join(refs, rel), { recursive: true })
      const guide = join(refs, rel, 'guide.md')
      const header = `<!-- Vendored from gamedev-skills/awesome-gamedev-agent-skills @ ${COMMIT.slice(0, 7)}. `
        + 'Apache-2.0; frontmatter removed and cross-references rewritten. See upstream/MODIFICATIONS.md. -->\n\n'
      await writeFile(guide, header + body.replace(/^\n+/u, '').replace(/\n*$/u, '\n'))
      await copyTopic(directory, join(refs, rel))
      const overridden = new Set()
      const overrideDir = join(upstream, 'overrides', entry.name)
      try {
        for (const file of await walk(overrideDir)) {
          const relInTopic = relative(overrideDir, file)
          const relText = relInTopic.split(sep).join('/')
          await cp(file, join(refs, rel, relInTopic))
          overridden.add(relText)
          overrideRecords.push({
            path: `references/${rel}/${relText}`,
            upstreamPath: relative(source, join(directory, relInTopic)).split(sep).join('/'),
            sha256: await hash(join(refs, rel, relInTopic)),
            reason: 'reviewed correction; see upstream/KNOWN-ISSUES.md',
          })
        }
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error
      }
      const changed = modified || overridden.has('guide.md')
      const topic = {
        id: entry.name,
        family: kind,
        ...(engine === undefined ? {} : { engine }),
        path: `references/${rel}/guide.md`,
        upstreamPath: relative(source, join(directory, 'SKILL.md')).split(sep).join('/'),
        sha256: await hash(guide),
        summary: String(meta.description ?? '').replace(/\s+/gu, ' ').trim(),
        ...(changed ? { modified: true } : {}),
      }
      topics.push(topic)
      files.push({ path: topic.path, upstreamPath: topic.upstreamPath, sha256: topic.sha256, ...(changed ? { modified: true } : {}) })
      for (const path of await walk(join(refs, rel))) {
        if (path === guide) continue
        const relInTopic = relative(join(refs, rel), path)
        const relPath = `references/${rel}/${relInTopic.split(sep).join('/')}`
        files.push({
          path: relPath,
          upstreamPath: relative(source, join(directory, relInTopic)).split(sep).join('/'),
          sha256: await hash(path),
          ...(overridden.has(relInTopic.split(sep).join('/')) ? { modified: true } : {}),
        })
      }
    }
  }
  topics.sort((left, right) => ENGINES.indexOf(left.engine) - ENGINES.indexOf(right.engine))
  topics.sort((left, right) => {
    const rank = ['engine', 'discipline', 'genre', 'workflow']
    return rank.indexOf(left.family) - rank.indexOf(right.family)
  })

  await writeFile(join(upstream, 'catalog.json'), JSON.stringify({
    upstream: {
      repository: 'https://github.com/gamedev-skills/awesome-gamedev-agent-skills',
      commit: COMMIT,
      checkedAt: CHECKED_AT,
      license: 'Apache-2.0',
    },
    topics,
  }, null, 2) + '\n')
  files.sort((left, right) => left.path.localeCompare(right.path))
  await writeFile(join(upstream, 'upstream.json'), JSON.stringify({
    provider: 'dsh-game-studio-implementation',
    classification: 'vendored',
    workflowPorts: false,
    repository: 'https://github.com/gamedev-skills/awesome-gamedev-agent-skills',
    commit: COMMIT,
    lastRelease: 'v2.0.0',
    lastReleaseCommit: '2ee85183666929223cc8b1bdb53da5e7d3fb4804',
    checkedAt: CHECKED_AT,
    license: {
      spdx: 'Apache-2.0',
      licenseFile: 'upstream/LICENSE',
      noticeFile: 'upstream/NOTICE',
      copyright: 'Copyright 2026 Abhishek Barali and the awesome-gamedev-agent-skills contributors',
    },
    skillRoot: 'skills',
    excluded: {
      paths: ['router/', 'skills/web-engines/threejs-scene-setup/', 'skills/web-engines/threejs-gltf-loading/',
        'skills/web-engines/threejs-materials-lighting/', 'docs/', 'evals/', 'scripts/', 'tests/', '.github/', '.claude-plugin/'],
      files: ['README*', 'CHANGELOG.md', 'CONTRIBUTING.md', 'skills/*/agents/openai.yaml'],
    },
    overrides: overrideRecords.sort((left, right) => left.path.localeCompare(right.path)),
    files,
    resync: [
      'shallow clone the pinned commit and verify it',
      'run scripts/validate-skills.py and scripts/run-trigger-evals.py --check when Python is available',
      'copy the allowlisted topic files, convert SKILL.md to guide.md and strip frontmatter',
      'rewrite $router and the excluded threejs-* names',
      'regenerate catalog.json, upstream.json and MODIFICATIONS.md',
      'run the package tests and print the diff against the previous catalog',
    ],
  }, null, 2) + '\n')

  const modifications = ['# Modifications to the vendored upstream', '',
    `Source: gamedev-skills/awesome-gamedev-agent-skills @ \`${COMMIT}\` (Apache-2.0).`, '',
    'Every `guide.md` is the upstream `SKILL.md` with the YAML frontmatter removed, a source comment',
    'prepended, and `$router` / the three excluded `threejs-*` skill names rewritten. Reference, script and',
    'asset files are copied unchanged unless the table marks a reviewed correction. The table lists every file.', '',
    '| File | Upstream path | sha256 | Change |', '|---|---|---|---|']
  for (const file of [...files].sort((left, right) => left.path.localeCompare(right.path))) {
    const change = file.path.endsWith('guide.md')
      ? 'guide: frontmatter removed, source header added'
      : file.modified === true
        ? 'vendored with a kit correction (see KNOWN-ISSUES.md)'
        : 'copied unchanged'
    modifications.push(`| \`${file.path}\` | \`${file.upstreamPath}\` | \`${file.sha256}\` | ${change}${file.modified ? '; cross-references rewritten' : ''} |`)
  }
  await writeFile(join(upstream, 'MODIFICATIONS.md'), modifications.join('\n') + '\n')

  for (const name of ['LICENSE', 'NOTICE']) {
    await cp(join(source, name), join(upstream, name))
  }

  // The entry body and the reviewed findings are hand-maintained; keep the committed copies.
  if (!check) {
    await cp(join(KIT, 'skills', SKILL_NAME, 'SKILL.md'), join(skills, 'SKILL.md'))
    await cp(join(KIT, 'upstream', 'KNOWN-ISSUES.md'), join(upstream, 'KNOWN-ISSUES.md'))
  }

  const short = summary => {
    const first = summary.split(/(?<=[.!?])\s/u)[0]
    return first.length <= 170 ? first : first.slice(0, 167) + '...'
  }
  for (const engine of ENGINES) {
    const rows = topics.filter(topic => topic.engine === engine)
    if (!rows.length) continue
    const tier = ['godot', 'unity', 'unreal', 'phaser', 'pixijs'].includes(engine) ? 'A' : 'B'
    const lines = [`# ${ENGINE_LABEL[engine]} topics`, '', `Tier ${tier}. Read only the guide section the task names; the topic directory also holds the upstream`,
      '`references/`, `scripts/` and `assets/` files.', '', '| Topic | Guide | Summary |', '|---|---|---|']
    for (const topic of rows) lines.push(`| \`${topic.id}\` | [\`guide.md\`](./${topic.id}/guide.md) | ${short(topic.summary)} |`)
    await writeFile(join(refs, 'engines', engine, 'README.md'), lines.join('\n') + '\n')
  }
  for (const [family, folder, title, intro] of [
    ['discipline', 'disciplines', 'Cross-engine disciplines', 'Engine-neutral craft rules. Read the guide section the stage needs; the studio skill that owns the step is named in the implementation skill.'],
    ['genre', 'genres', 'Genre build recipes', 'Build recipes for the genre. Read the matching design chipset first with `game_studio_artifacts`, `view: reference`, `reference: genre:<slug>`, then the guide section.'],
    ['workflow', 'workflows', 'Production and shipping workflows', 'Steps and checklists for documentation, jams, prototypes and store releases; the workflow skill that owns the stage keeps the approval.'],
  ]) {
    const rows = topics.filter(topic => topic.family === family)
    const lines = [`# ${title}`, '', intro, '', '| Topic | Guide | Summary |', '|---|---|---|']
    for (const topic of rows) lines.push(`| \`${topic.id}\` | [\`guide.md\`](./${topic.id}/guide.md) | ${short(topic.summary)} |`)
    await writeFile(join(refs, folder, 'README.md'), lines.join('\n') + '\n')
  }
  return { topics: topics.length, files: files.length }
}

const head = execFileSync('git', ['-C', source, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
if (head !== COMMIT) {
  console.error(`The checkout is at ${head}; expected ${COMMIT}.`)
  process.exit(2)
}
if (check) {
  const target = await mkdtemp(join(tmpdir(), 'dsh-kit-check-'))
  await build(target)
  const differing = []
  for (const path of await walk(target)) {
    const relPath = relative(target, path)
    const committed = join(KIT, relPath)
    try {
      await stat(committed)
    } catch {
      differing.push(`missing: ${relPath}`)
      continue
    }
    if (await hash(path) !== await hash(committed)) differing.push(`differs: ${relPath}`)
  }
  // A committed file that the rebuild no longer produces is a stale override or topic.
  for (const base of [join('skills', SKILL_NAME, 'references'), join('upstream', 'overrides')]) {
    for (const path of await walk(join(KIT, base))) {
      const relPath = relative(KIT, path)
      try {
        await stat(join(target, relPath))
      } catch {
        differing.push(`stale: ${relPath}`)
      }
    }
  }
  if (differing.length) {
    console.error(differing.join('\n'))
    for (const line of differing) {
      const relPath = line.replace(/^(?:missing|differs): /u, '')
      let diff = ''
      try {
        diff = spawnSync('diff', ['-u', join(KIT, relPath), join(target, relPath)], { encoding: 'utf8' }).stdout ?? ''
      } catch (_diffUnavailable) {
        // The missing file has no diff.
      }
      console.error(diff)
    }
    process.exit(1)
  }
  await rm(target, { recursive: true, force: true })
  console.log('implementation kit matches the pinned checkout')
} else {
  const staging = join(PACKAGE, 'assets', '.implementation-kit.next')
  await rm(staging, { recursive: true, force: true })
  const result = await build(staging)
  await rm(KIT, { recursive: true, force: true })
  await cp(staging, KIT, { recursive: true })
  await rm(staging, { recursive: true, force: true })
  console.log(`rebuilt ${result.topics} topics from ${result.files} files`)
}
