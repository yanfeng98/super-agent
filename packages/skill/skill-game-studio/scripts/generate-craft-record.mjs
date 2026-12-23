/** Record the pinned three.js game skills pack as a vendored skill family. */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const base = new URL('../', import.meta.url)
const root = fileURLToPath(new URL('assets/threejs-craft/', base))

/** The pinned upstream, the ten skill directories it publishes, and the record of what ships. */
const RECORD = {
  provider: 'dsh-game-studio-craft',
  classification: 'vendored',
  workflowPorts: false,
  repository: 'https://github.com/majidmanzarpour/threejs-game-skills',
  commit: 'def2d5b2525bde4cfc1a4f4be33049f7a09c60c9',
  license: { spdx: 'MIT', file: 'LICENSE', copyright: 'Copyright (c) 2026 Majid Manzarpour' },
  skillRoot: 'skills',
  skills: [
    'threejs-game-director',
    'threejs-gameplay-systems',
    'threejs-aaa-graphics-builder',
    'threejs-aaa-vfx-builder',
    'threejs-game-ui-designer',
    'threejs-debug-profiler',
    'threejs-qa-release',
    'threejs-3d-generator',
    'threejs-image-generator',
    'threejs-audio-generator',
  ],
  excluded: {
    rule: 'Ship LICENSE and the ten skill directories only; drop each skill\'s agents/ tree, the pack\'s root files (installer, manifests, lock, README, AGENTS, .gitignore, CI and release metadata) and its scripts/ tree.',
    paths: [
      'install.sh',
      'scripts/',
      'package.json',
      'package-lock.json',
      'README.md',
      'AGENTS.md',
      '.gitignore',
      'skills/*/agents/openai.yaml',
    ],
  },
  adapted: [
    'Addressing: every entry states the catalog-reported base directory for a loaded skill and the containing directory for a body read as a file reference, uses <base> for its own packaged paths, and reads a sibling body at <base>/../<published-name>/SKILL.md instead of loading a sibling skill or reaching a runner install root or a sibling skill-directory placeholder.',
    'Reference resolution: a studio or craft skill named in a body is a packaged SKILL.md file read with its named heading; the body never instructs the model to load a hidden skill, and an unresolved reference is reported as a missing reference.',
    'Director route: threejs-game-director is Game Studio\'s Web craft route, maps its craft phases onto game-studio workflows, and leaves project scope, stage, QA verdict and release ownership to Game Studio.',
    'Three.js baseline: the scaffold pins `three` 0.186.1 and `@types/three` 0.186.0 exactly with its committed package-lock.json, and the packaged references state that baseline instead of an older range.',
    'Starter contract: the scaffold\'s package.json declares a `smoke` script that runs its Playwright canvas check, so create-web-starter satisfies the studio\'s run/build/test/smoke command contract.',
    'Evidence locations: the canvas inspector defaults under production/qa/evidence/, the verification run writes its manifest, one run directory, reports and screenshots there and a dated production/qa/smoke-<date>-<runId>.md verdict, and check_evidence.py requires declared capture reports under production/qa/evidence/.',
    'Reference matching: characters and complex props use a user-approved multi-view turnaround reference set (front/profile/rear plus head/hand details); generated views are inferred with confidence, each branch is compared against its matching approved view at the same view/camera/pose/scale with one unexposed-angle render, and single-view or incomplete sets are plausibility checks only, never measurement evidence.',
    'Source records: every 3D generator download writes a source/license record sidecar (meshSource, generativeAssist, role, method, provider/model, task id, license); a generated mesh is a measurement reference by default (handed to dsh-img2threejs probe and carried as a generativeAssist spec/factory marker) and only a delivered-asset when explicitly requested; generated or imported assets never present as procedural, and QA/review verify source and license records.',
    'Named control fitting: character proportions use named controls with physical units, bounds, defaults and locks (dsh-img2threejs named_controls.py); character_control_fit.py fits unlocked controls with bounded +/- probes against landmark reprojection and front/side silhouette gaps, protects neighboring body regions and records before/after values; locked controls remain fixed and single-view fits remain plausibility checks.',
    'Part revision review: 3D part verdicts use REWORK (visible difference), UNVERIFIED (missing view, screenshot or independent review) and PASS (no visible difference on the current revision) bound to the current render/model hash via dsh-img2threejs part_revision_review.py; PASS needs maker, an independent critic who reads the original target before maker notes, and lead in order; changed hashes invalidate earlier verdicts, and only a user can accept an unfinished draft as a carried exception that never becomes a quality PASS.',
  ],
  resync: [
    'Clone https://github.com/majidmanzarpour/threejs-game-skills and check out the commit recorded here.',
    'Replace skills/ with the upstream skills/ directory, then delete every agents/ directory inside it.',
    'Copy the upstream LICENSE over the packaged LICENSE.',
    'Reapply the recorded adaptations to the addressing paragraphs, the packaged paths, the evidence locations, the source-record rules, the director body and the scaffold scripts.',
    'Pin the scaffold\'s three and @types/three to the recorded baseline and refresh its package-lock.json, then run this generator to rewrite the shipped file list and run the package tests.',
  ],
}

function walk(directory, prefix = '') {
  const files = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`
    if (entry.isDirectory()) files.push(...walk(join(directory, entry.name), path))
    else if (path !== 'upstream.json') files.push(path)
  }
  return files
}

const skills = readdirSync(join(root, 'skills'), { withFileTypes: true })
  .filter(entry => entry.isDirectory())
  .map(entry => entry.name)
  .sort()
if (skills.join() !== [...RECORD.skills].sort().join()) {
  throw new Error(`The shipped skill directories ${skills.join(', ')} disagree with the recorded ten.`)
}

const record = {
  ...RECORD,
  files: walk(root).sort(),
}
const target = new URL('assets/threejs-craft/upstream.json', base)
const body = JSON.stringify(record, null, 2) + '\n'
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== body) throw new Error('The vendored craft record is out of date.')
} else {
  writeFileSync(target, body)
}
console.log(`${record.skills.length} vendored skills, ${record.files.length} shipped files.`)
