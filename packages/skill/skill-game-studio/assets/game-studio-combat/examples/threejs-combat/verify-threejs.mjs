/** Run the Studio Three.js combat smoke in the current project without a pre-existing server. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { access, lstat, readFile, realpath, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const flags = parseArgs({ options: {
  'playwright-module': { type: 'string' },
  'evidence-dir': { type: 'string' },
  'export-glb': { type: 'string' },
  'export-step-glb': { type: 'string' },
  url: { type: 'string' },
  head: { type: 'boolean' },
  asset: { type: 'string' },
  contract: { type: 'string' },
  serve: { type: 'boolean' },
  port: { type: 'string' },
} }).values
const workspace = await realpath(process.cwd())
const port = flags.port === undefined ? 8765 : Number(flags.port)
assert(flags.port === undefined || flags.serve && /^\d{1,5}$/u.test(flags.port) && port <= 65535, '--port requires --serve and a valid port.')
assert.equal(Boolean(flags.asset), Boolean(flags.contract), 'Provide --asset and --contract together.')
assert(!flags.asset || !flags.url, 'Imported GLB previews use the local server.')
const glbInputs = new Map()
for (const [route, file, type, maxBytes] of [
  ['/scene/character.glb', flags.asset, 'model/gltf-binary', 32 * 1024 * 1024],
  ['/scene/rig.json', flags.contract, 'application/json', 32 * 1024],
]) {
  if (!file) continue
  assert(!isAbsolute(file) && file.split('/').every(part => part && part !== '.' && part !== '..' && !part.includes('\\')),
    'Use a regular workspace-relative ' + type + ' path.')
  const path = resolve(workspace, file)
  const metadata = await lstat(path)
  assert(metadata.isFile() && await realpath(path) === path && metadata.size <= maxBytes, 'Invalid preview input ' + file)
  glbInputs.set(route, { file, type, path })
}
const workspaceRequire = createRequire(join(workspace, 'package.json'))
const lockName = await access(join(workspace, 'npm-shrinkwrap.json')).then(
  () => 'npm-shrinkwrap.json', () => 'package-lock.json')
const git = (...args) => execFileSync('git', args, { cwd: workspace, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

function reviewedHead() {
  const paths = ['index.html', 'game.mjs', 'package.json', lockName, ...[...glbInputs.values()].map(item => item.file)]
  const script = relative(workspace, fileURLToPath(import.meta.url))
  if (script && script !== '..' && !script.startsWith('..' + sep)) paths.push(script)
  try {
    const object = git('rev-parse', '--verify', 'HEAD').trim()
    const selected = process.env.DSH_SUPERAGENT_CHECK_HEAD
    if (selected !== undefined && selected !== object) throw new Error('The candidate revision changed.')
    for (const path of paths) git('cat-file', '-e', `HEAD:./${path.split(sep).join('/')}`)
    git('diff', '--no-ext-diff', '--quiet', 'HEAD', '--', ...paths)
    return object
  } catch {
    throw new Error('Commit the Three.js smoke inputs and keep their worktree copies clean before checking HEAD.')
  }
}
const exportFile = flags['export-glb'] ?? flags['export-step-glb']
assert(!flags['export-glb'] || !flags['export-step-glb'], 'Choose a single GLB export mode.')
assert(!exportFile || !flags.head && !flags.url && !flags.asset, 'Export uses the locally built fixture and a fresh output file.')
const head = flags.head ? reviewedHead() : undefined
assert(!head || !flags.url && !flags['playwright-module'], 'A HEAD check must launch the workspace fixture with its locked dependencies.')
if (head) {
  const lock = JSON.parse(await readFile(join(workspace, lockName), 'utf8'))
  const three = join(dirname(workspaceRequire.resolve('three')), '..', 'package.json')
  const installed = { three, playwright: workspaceRequire.resolve('playwright/package.json') }
  for (const [name, file] of Object.entries(installed)) {
    const expected = lock.packages?.[`node_modules/${name}`]?.version
    const actual = JSON.parse(await readFile(file, 'utf8')).version
    assert(expected && actual === expected, `Install the reviewed locked version of ${name} before running the browser check.`)
  }
}

async function serveFixture(port = 0) {
  const mounted = new Map(await Promise.all([...glbInputs].map(async ([route, input]) => [route, {
    type: input.type,
    bytes: head ? execFileSync('git', ['show', head + ':./' + input.file], {
      cwd: workspace, maxBuffer: 32 * 1024 * 1024 + 1024, stdio: ['ignore', 'pipe', 'pipe'],
    }) : await readFile(input.path),
  }])))
  const three = await realpath(join(dirname(workspaceRequire.resolve('three')), '..'))
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)
      const preview = mounted.get(pathname)
      if (preview && request.method === 'GET') {
        response.writeHead(200, { 'Content-Type': preview.type })
        response.end(preview.bytes)
        return
      }
      const dependency = pathname.startsWith('/node_modules/three/')
      const filename = dependency ? pathname.slice('/node_modules/three/'.length) : pathname === '/' ? 'index.html' : pathname.slice(1)
      const allowed = dependency ? /^(?:build|examples\/jsm)\/[\w./-]+\.js$/u.test(filename)
        : filename === 'index.html' || filename === 'game.mjs'
      if (request.method !== 'GET' || !allowed) {
        response.writeHead(404).end()
        return
      }
      const root = dependency ? three : workspace
      const file = await realpath(join(root, filename))
      const local = relative(root, file)
      if (local !== filename.split('/').join(sep)) {
        response.writeHead(404).end()
        return
      }
      const bytes = await readFile(file)
      response.writeHead(200, { 'Content-Type': filename.endsWith('.html') ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8',
        "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' blob:",
      })
      response.end(bytes)
    } catch {
      response.writeHead(404).end()
    }
  })
  const url = await new Promise((onReady, onFailure) => {
    server.once('error', onFailure)
    server.listen(port, '127.0.0.1', () => onReady(`http://127.0.0.1:${server.address().port}/`))
  })
  return { server, url }
}

async function runSmoke() {
  const playwrightModule = flags['playwright-module'] ? resolve(flags['playwright-module']) : workspaceRequire.resolve('playwright')
  const driver = await import(pathToFileURL(playwrightModule).href)
  const chromium = driver.chromium ?? driver.default?.chromium
  assert(chromium, 'The installed Playwright package does not expose Chromium.')
  const hosted = flags.url ? undefined : await serveFixture()
  let browser
  try {
    browser = await chromium.launch({ args: ['--enable-webgl', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
    const page = await browser.newPage({ viewport: { width: 960, height: 640 } })
    const errors = []
    const startupFailure = new Promise((_resolve, reject) => {
      page.on('pageerror', error => {
        errors.push(error.message)
        reject(error)
      })
    })
    if (flags.asset) page.on('console', message => {
      if (message.type() === 'error' && message.text().includes('THREE.GLTFLoader')) errors.push(message.text())
    })
    const url = new URL(flags.url ?? hosted.url)
    url.searchParams.set('manual', '')
    if (flags.asset) url.searchParams.set('asset', '')
    if (flags['export-step-glb']) url.searchParams.set('step-export', '')
    await Promise.race([
      page.goto(url.href).then(() =>
        page.waitForFunction(() => typeof window.fixtureState === 'function', undefined, { timeout: 15_000 })),
      startupFailure,
    ])
    const state = () => page.evaluate(() => window.fixtureState())
    const step = delta => page.evaluate(delta => window.advanceFixture(delta), delta)

    const initial = await state()
    async function saveGlb() {
      const bytes = Buffer.from(await page.evaluate(() => window.fixtureGlb()), 'base64')
      assert.equal(bytes.length, initial.bytes, 'The exported fixture size changed during the smoke test')
      await writeFile(exportFile, bytes, { flag: 'wx' })
    }
    if (flags['export-step-glb']) {
      assert.equal(initial.clip, 'step-attack', 'Expected the authored stepping attack')
      assert(initial.joints === 10 && initial.tracks === 10 && initial.normalizedWeights, 'Invalid stepping attack preview')
      assert.deepEqual(errors, [])
      await saveGlb()
      console.log('GAME_STUDIO_STEP_GLB_OK ' + JSON.stringify({ clip: initial.clip, tracks: initial.tracks, bytes: initial.bytes }))
      return
    }
    if (flags.asset) {
      assert(initial.imported && initial.bytes > 1000 && initial.normalizedWeights, 'The imported GLB did not expose a valid skinned preview')
      const windup = initial.contact / 2
      const footRoles = Object.keys(initial.maxFootDrift)
      const observedFootDrift = Object.fromEntries(footRoles.map(role => [role, 0]))
      function verifySupport(positions) {
        for (const role of footRoles) {
          const point = positions?.[role]
          assert(Array.isArray(point) && point.length === 3 && point.every(Number.isFinite), 'Missing planted foot pose ' + role)
          const drift = Math.hypot(...point.map((axis, lane) => axis - initial.supportPositions[role][lane]))
          observedFootDrift[role] = Math.max(observedFootDrift[role], drift)
          assert(drift <= initial.maxFootDrift[role], 'The imported ' + role + ' slid before contact')
        }
      }
      async function playAnticipation(duration) {
        if (!footRoles.length) return step(duration)
        for (let sample = 0; sample < 4; sample++) {
          await step(duration / 4)
          verifySupport((await state()).supportPositions)
        }
      }
      await page.keyboard.press('Space')
      await playAnticipation(windup)
      const waiting = await state()
      assert.deepEqual([waiting.phase, waiting.hits], ['anticipation', 0])
      assert(waiting.shoulderMotion > 0.03, 'The mapped striking shoulder did not animate')
      if (initial.sleeve) {
        assert(Math.hypot(...waiting.sleeve.map((axis, index) => axis - initial.sleeve[index])) > 0.002,
          'The imported blended sleeve did not deform')
      }
      await page.keyboard.press('Space')
      const finalAnticipation = footRoles.length ? initial.contact * 0.49 : 0
      if (finalAnticipation) await playAnticipation(finalAnticipation)
      await step(initial.contact - windup - finalAnticipation + 0.001)
      const contact = await state()
      verifySupport(contact.contactSupport)
      assert.deepEqual([contact.phase, contact.hits], ['recovery', 1], 'The imported palm did not reach the configured target on contact')
      const hit = contact.events.find(event => event.type === 'hit')
      assert.equal(hit?.time, initial.contact, 'The contact time did not match the reviewed contract')
      for (const [role, expected] of Object.entries(initial.reviewedDisplacements)) {
        const actual = contact.contactDisplacements?.[role]
        assert(Array.isArray(actual) && actual.every(Number.isFinite) &&
          Math.hypot(...actual.map((value, lane) => value - expected[lane])) <= initial.displacementTolerance,
        'The imported ' + role + ' displacement did not match the reviewed contact pose')
      }
      if (flags['evidence-dir']) {
        await page.screenshot({ path: join(flags['evidence-dir'], 'contact.png') })
        await page.keyboard.press('KeyV')
        await page.screenshot({ path: join(flags['evidence-dir'], 'contact-side.png') })
      }
      await step(initial.duration - initial.contact - 0.001 + initial.recoveryBlend * 0.10)
      const earlyRecovery = await state()
      await step(initial.recoveryBlend * 0.4)
      const midRecovery = await state()
      const blended = earlyRecovery.shoulderMotion > 0.015
      if (blended) {
        assert(midRecovery.shoulderMotion > 0.001 && midRecovery.shoulderMotion < earlyRecovery.shoulderMotion,
          'The imported arm snaps or stalls while blending out')
      }
      const blendedDisplacements = []
      for (const [role, position] of Object.entries(earlyRecovery.displacement)) {
        const initialDistance = Math.hypot(...position)
        if (initialDistance <= 0.005) continue
        const remaining = Math.hypot(...midRecovery.displacement[role])
        assert(remaining > 0.001 && remaining < initialDistance,
          'The imported ' + role + ' displacement snaps or stalls while blending out')
        blendedDisplacements.push(role)
      }
      await step(initial.recoveryBlend * 0.51)
      const rest = await state()
      assert.equal(rest.phase, 'idle')
      assert(rest.shoulderMotion < 0.001 && Math.hypot(...rest.palm.map((axis, index) => axis - initial.palm[index])) < 0.001,
        'The imported arm did not blend back to its resting pose')
      for (const [role, vector] of Object.entries(rest.displacement)) {
        assert(Math.hypot(...vector) < 0.001, 'The imported ' + role + ' did not return to its resting position')
      }
      await page.evaluate(() => window.moveFixtureTarget(100, 100))
      await page.keyboard.press('Space')
      await step(initial.duration + initial.recoveryBlend + 0.02)
      const miss = await state()
      assert.equal(miss.hits, 1)
      assert.deepEqual(miss.events.map(event => event.type), ['start', 'hit', 'complete', 'start', 'miss', 'complete'])
      assert.deepEqual(errors, [])
      if (head) assert.equal(reviewedHead(), head, 'The reviewed commit changed during the playtest.')
      console.log('GAME_STUDIO_IMPORTED_COMBAT_OK ' + JSON.stringify({
        clip: initial.clip, joints: initial.joints, contact: initial.contact, hits: miss.hits, misses: 1, blended, ...head ? { head } : {},
        ...(contact.contactDisplacements ? { contactDisplacements: contact.contactDisplacements, blendedDisplacements } : {}),
        ...(footRoles.length ? { maxObservedFootDrift: observedFootDrift } : {}),
      }))
      return
    }
    assert.deepEqual([initial.phase, initial.joints, initial.clip], ['idle', 8, 'attack'])
    assert(initial.bytes > 1000, 'Expected an exported GLB with actual geometry')
    assert(initial.normalizedWeights && initial.mixedVertices >= 12 && initial.sleeve?.every(Number.isFinite),
      'Expected normalized blend weights across the elbow sleeve')
    assert(initial.feet.every(foot => Math.abs(foot[1] + 0.01) < 0.001), 'The stance does not sit on the platform')
    assert(initial.tracks >= 5, 'Expected torso, head, striking arm and counterbalance tracks')
    await page.keyboard.press('Space')
    await step(0.01)
    assert(Math.abs((await state()).angle - initial.angle) < 0.01, 'Attack anticipation snaps instead of easing in')
    await step(0.19)
    const anticipation = await state()
    assert.deepEqual([anticipation.phase, anticipation.hits], ['anticipation', 0])
    assert(Math.abs(anticipation.angle - initial.angle) > 0.2, 'Anticipation did not change the shoulder pose')
    assert(Math.hypot(...anticipation.sleeve.map((axis, i) => axis - initial.sleeve[i])) > 0.04,
      'The blended sleeve vertex did not follow the arm deformation')

    await page.keyboard.press('Space')
    await step(0.25)
    const contact = await state()
    assert.deepEqual([contact.phase, contact.hits], ['recovery', 1], 'Expected one hit when crossing the 0.44s contact frame')
    assert(Math.abs(contact.angle - anticipation.angle) > 0.5, 'Contact did not change the pose')
    assert.deepEqual(contact.feet, initial.feet, 'Attack contact moved the planted feet')
    if (flags['evidence-dir']) await page.screenshot({ path: join(flags['evidence-dir'], 'contact.png') })
    await page.keyboard.press('KeyV')
    if (flags['evidence-dir']) await page.screenshot({ path: join(flags['evidence-dir'], 'contact-side.png') })

    await step(0.56)
    assert.equal((await state()).phase, 'idle')
    await page.keyboard.press('Space')
    await step(1.01)
    const final = await state()
    assert.deepEqual(final.events.map(event => event.type), ['start', 'hit', 'complete', 'start', 'hit', 'complete'])
    const hits = final.events.filter(event => event.type === 'hit')
    assert.deepEqual(hits.map(event => event.time), [0.44, 0.44])
    assert(Math.abs(final.angle - initial.angle) < 0.0001, 'The final pose did not return to idle')
    assert(Math.hypot(...final.sleeve.map((axis, i) => axis - initial.sleeve[i])) < 0.0001,
      'The sleeve did not return to its initial skinned pose')
    await page.evaluate(() => window.moveFixtureTarget(3, 0))
    await page.keyboard.press('Space')
    await step(1.01)
    const outOfRange = await state()
    assert.equal(outOfRange.hits, 2, 'An out-of-range strike must miss')
    assert.deepEqual(outOfRange.events.slice(-3).map(event => event.type), ['start', 'miss', 'complete'],
      'An out-of-range strike must report a miss before completing')
    assert.deepEqual(errors, [])
    if (exportFile) await saveGlb()
    if (head) assert.equal(reviewedHead(), head, 'The reviewed commit changed during the smoke test.')
    console.log(`GAME_STUDIO_THREEJS_OK chromium=${browser.version()} joints=${initial.joints} attacks=2 hits=${hits.length} contact=${hits[0].time} mixed_vertices=${initial.mixedVertices} whiffs=1${head ? ` head=${head}` : ''}`)
  } catch (error) {
    console.error(`Three.js combat smoke failed: ${error.stack ?? error}`)
    process.exitCode = 1
  } finally {
    try {
      await browser?.close()
    } finally {
      if (hosted) await new Promise(onClosed => {
        hosted.server.close(onClosed)
        hosted.server.closeAllConnections()
      })
    }
  }
}

if (flags.serve) {
  assert(!flags.head && !flags.url && !flags['playwright-module'] && !flags['evidence-dir'] && !exportFile, 'Use --serve by itself for interactive play.')
  const { url } = await serveFixture(port)
  console.log('Game Studio combat preview at ' + url + (flags.asset ? '?asset' : ''))
} else {
  await runSmoke()
}
