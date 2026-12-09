import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { assessBrief, readBriefChecklist } from './brief-check.mjs'
import { measureGameText, traceCanvasText } from './measure-text.mjs'

const assets = new Map([
  ['index.html', 'text/html'], ['game.mjs', 'text/javascript'], ['tuning.mjs', 'text/javascript'],
  ['assets/data/prototype.json', 'application/json'],
])
const allowed = new Set(['Enter', 'KeyP', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'])
const scenes = new Set(['title', 'play', 'pause', 'result'])
const isDirection = key => typeof key === 'string' && key.startsWith('Arrow')
const maxBytes = 256 * 1024

function readInputs(committed, revision = 'HEAD') {
  const root = realpathSync('.')
  if (!committed) return { read(file) {
    const path = join(root, file)
    const info = lstatSync(path)
    assert.ok(realpathSync(path) === path && info.isFile() && info.size <= maxBytes, 'Invalid playtest input ' + file)
    return readFileSync(path)
  } }
  const git = (...args) => execFileSync('git', args, { cwd: root, maxBuffer: maxBytes, stdio: ['ignore', 'pipe', 'pipe'] })
  const commit = git('rev-parse', '--verify', '--end-of-options', revision + '^{commit}').toString().trim()
  const expected = process.env.DSH_SUPERAGENT_CHECK_HEAD
  if (expected !== undefined && revision === 'HEAD') assert.equal(commit, expected, 'HEAD differs from the candidate selected by Superagent')
  const prefix = git('rev-parse', '--show-prefix').toString().trimEnd()
  return { commit, read(file) {
    assert.match(git('ls-tree', commit, '--', file).toString(), /^100(?:644|755) blob /u, 'Invalid committed playtest input ' + file)
    return git('show', commit + ':' + prefix + file)
  } }
}

function readPlan(buffer) {
  const plan = JSON.parse(buffer.toString('utf8'))
  assert.ok(plan?.version === 1 && Number.isSafeInteger(plan.seed) && plan.seed >= 0 && plan.seed <= 0xffffffff
    && Array.isArray(plan.steps) && plan.steps.length > 0 && plan.steps.length <= 24, 'Invalid playtest format')
  let frames = 0
  for (const row of plan.steps) {
    assert.ok(row && (row.key === null || allowed.has(row.key)) && Number.isSafeInteger(row.frames) && row.frames >= 1
      && scenes.has(row.scene) && (row.minScore === undefined || Number.isSafeInteger(row.minScore) && row.minScore >= 0),
    'Invalid playtest step')
    frames += row.frames
  }
  assert.ok(plan.steps.some(row => isDirection(row.key)) && plan.steps.at(-1).scene === 'result' && frames <= 4000,
    'The playtest must exercise movement and reach a result in no more than 4000 simulation frames')
  return plan
}

function builtFiles(folder) {
  const root = realpathSync(folder)
  const types = new Map([['.html', 'text/html'], ['.js', 'text/javascript'], ['.mjs', 'text/javascript'],
    ['.css', 'text/css'], ['.json', 'application/json'], ['.png', 'image/png'], ['.svg', 'image/svg+xml']])
  const files = new Map()
  let size = 0
  function read(directory, prefix) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const name = prefix + entry.name
      const path = join(directory, entry.name)
      if (entry.isDirectory()) read(path, name + '/')
      else {
        const type = types.get(extname(name))
        assert.ok(entry.isFile() && type, 'Unsupported file in the replay build: ' + name)
        size += lstatSync(path).size
        assert.ok(size <= 8 * 1024 * 1024 && files.size < 128, 'Replay build exceeds the static preview budget')
        files.set(name, { type, body: readFileSync(path) })
      }
    }
  }
  read(root, '')
  assert.ok(files.has('index.html'), 'The replay build is missing index.html')
  return files
}

async function withPreview(bodies, run) {
  const server = createServer((request, response) => {
    const file = new URL(request.url, 'http://127.0.0.1').pathname.slice(1) || 'index.html'
    const body = bodies.get(file)
    if (!body) return response.writeHead(file === 'favicon.ico' ? 204 : 404).end()
    response.writeHead(200, { 'Content-Type': body.type, 'Cache-Control': 'no-store' }).end(body.body)
  })
  try {
    await new Promise((done, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', done) })
    return await run('http://127.0.0.1:' + server.address().port)
  } finally {
    server.closeAllConnections()
    await new Promise(done => server.close(done))
  }
}

async function gamePage(browser, origin, query, run, viewport = { width: 960, height: 680 }, manual = true) {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport })
  try {
    await context.addInitScript(traceCanvasText)
    await context.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort())
    const page = await context.newPage()
    page.setDefaultTimeout(6000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    await page.goto(origin + '/?' + query)
    if (manual) await page.waitForFunction(() => typeof window.game?.step === 'function')
    const result = await run(page)
    assert.deepEqual(errors, [], 'Browser reported game errors')
    return result
  } finally {
    await context.close()
  }
}

async function replay(browser, origin, plan, directions, evidence, visual, viewport) {
  return gamePage(browser, origin, 'manual=1&seed=' + plan.seed, async page => {
    const trace = []
    if (visual) visual.push(await measureGameText(page, 'title'))
    for (const [index, row] of plan.steps.entries()) {
      const key = row.key === 'KeyP' ? 'p' : row.key
      const held = isDirection(row.key)
      if (key && (!held || directions)) {
        if (held) await page.keyboard.down(key)
        else await page.keyboard.press(key)
      }
      const state = await page.evaluate(frames => {
        const before = window.game.snapshot()
        window.game.step(frames)
        return { before, after: window.game.snapshot() }
      }, row.frames)
      if (held && directions) await page.keyboard.up(key)
      const { before, after } = state
      const label = 'Playtest step ' + (index + 1)
      assert.equal(after.seed, plan.seed, label + ' changed seed')
      assert.ok([after.x, after.y, after.elapsed, after.score, after.beacon?.x, after.beacon?.y].every(Number.isFinite),
        label + ' contains non-finite state')
      if (directions) {
        assert.equal(after.scene, row.scene, label + ' ended in the wrong scene')
        assert.ok(after.score >= (row.minScore ?? 0), label + ' did not reach the required score')
      }
      if (after.scene === 'pause') assert.deepEqual(after, before, label + ' simulation changed while paused')
      trace.push(after)
    }
    if (visual) visual.push(await measureGameText(page, 'result'))
    if (evidence) await page.screenshot({ path: join(evidence, 'result.png') })
    return trace
  }, viewport)
}

async function figure(browser, origin, evidence, visual) {
  await gamePage(browser, origin, 'manual=1&scene=figures', async page => {
    const sample = await page.locator('#playfield').evaluate(canvas => {
      const drawing = canvas.getContext('2d')
      const rgb = (x, y) => [...drawing.getImageData(x, y, 1, 1).data]
      return { width: canvas.width, height: canvas.height, background: rgb(16, 16), actor: rgb(320, 210), beacon: rgb(490, 210), center: rgb(480, 210) }
    })
    assert.ok(sample.width > 490 && sample.height > 210 && sample.actor[3] && sample.beacon[3], 'Figure scene is blank')
    assert.notDeepEqual(sample.actor, sample.background, 'Figure scene has no visible actor')
    assert.notDeepEqual(sample.beacon, sample.background, 'Figure scene has no visible beacon')
    assert.notDeepEqual(sample.actor, sample.beacon, 'Actor and beacon have the same marker color')
    assert.notDeepEqual(sample.center, sample.beacon, 'Beacon center mark is missing')
    visual.push(await measureGameText(page, 'figures'))
    if (evidence) await page.screenshot({ path: join(evidence, 'figures.png') })
  })
}

try {
  const { values } = parseArgs({ options: { head: { type: 'boolean' }, at: { type: 'string' }, build: { type: 'string' }, reference: { type: 'string' }, release: { type: 'boolean' }, brief: { type: 'boolean' }, playwright: { type: 'string' }, evidence: { type: 'string' } } })
  if (values.at && !values.head) throw new Error('--at requires --head.')
  const input = readInputs(values.head, values.at)
  const plan = readPlan(input.read('playtest.json'))
  const brief = values.brief ? readBriefChecklist(input, values.build ? ['src/main.ts', 'src/simulation.ts', 'index.html'] : undefined) : undefined
  const bodies = values.build ? builtFiles(values.build)
    : new Map([...assets].map(([file, type]) => [file, { type, body: input.read(file) }]))
  const reference = values.reference ? JSON.parse(readFileSync(values.reference, 'utf8')) : undefined
  const evidence = values.evidence ? resolve(values.evidence) : undefined
  if (evidence) mkdirSync(evidence)
  const { chromium } = await import(values.playwright ? pathToFileURL(resolve(values.playwright)).href : 'playwright')
  const browser = await chromium.launch()
  try {
    await withPreview(bodies, async origin => {
      if (values.release) {
        assert.ok(values.build, 'A release smoke requires --build.')
        await gamePage(browser, origin, 'manual=1&tune', async page => {
          await page.waitForFunction(() => /Beacons /u.test(document.querySelector('#status').textContent))
          const before = await page.locator('#status').textContent()
          assert.equal(await page.evaluate(() => typeof window.game), 'undefined', 'Release exposes the replay tool')
          assert.equal(await page.locator('#tune-panel').count(), 0, 'Release exposes the tuning panel')
          await page.keyboard.press('Enter')
          await page.waitForFunction(baseline => document.querySelector('#status').textContent !== baseline, before)
        }, undefined, false)
        console.log('GAME_STUDIO_WEB_RELEASE_OK head=' + (input.commit ?? 'working-tree'))
        return
      }
      const visual = []
      const first = await replay(browser, origin, plan, true, evidence, visual)
      const repeated = await replay(browser, origin, plan, true)
      const idle = await replay(browser, origin, plan, false)
      assert.deepEqual(repeated, first, 'Seeded replay diverged')
      if (reference) {
        assert.equal(reference.seed, plan.seed, 'Approved reference has a different seed')
        assert.ok(isDeepStrictEqual(first, reference.active), 'Active run differs from the approved reference')
        assert.ok(isDeepStrictEqual(idle, reference.passive), 'Passive run differs from the approved reference')
      }
      assert.ok(plan.steps.some((row, index) => isDirection(row.key) &&
        (first[index].x !== idle[index].x || first[index].y !== idle[index].y)), 'The game did not respond to directional input')
      await figure(browser, origin, evidence, visual)
      await replay(browser, origin, plan, true, undefined, visual, { width: 390, height: 844 })
      const checklist = brief && assessBrief(brief, {
        'movement-and-score': first.at(-1).score > idle.at(-1).score,
        'start-and-pause': first.some(row => row.scene === 'play') && first.some(row => row.scene === 'pause'),
        result: first.at(-1).scene === 'result',
        figures: true,
        text: true,
      })
      const summary = { chromium: browser.version(), seed: plan.seed, ...input.commit ? { head: input.commit } : {},
        scene: first.at(-1).scene, score: first.at(-1).score, steps: first.length, textScenes: visual.length,
        ...(checklist ? { brief: checklist.length } : {}), ...(reference ? { reference: 'matched' } : {}) }
      if (evidence) writeFileSync(join(evidence, 'replay.json'), JSON.stringify({ ...summary, active: first, passive: idle, visual, ...(checklist ? { checklist } : {}) }, null, 2) + '\n')
      if (checklist) {
        const unresolved = checklist.filter(row => row.status !== 'pass')
        assert.ok(!unresolved.length, 'Unresolved brief checklist items: ' + unresolved.map(row => row.id + '=' + row.status).join(', '))
      }
      console.log('GAME_STUDIO_WEB_PLAYTEST_OK ' + JSON.stringify(summary))
    })
  } finally {
    await browser.close()
  }
} catch (error) {
  console.error('GAME_STUDIO_WEB_PLAYTEST_FAILED ' + error.message)
  process.exitCode = 1
}
