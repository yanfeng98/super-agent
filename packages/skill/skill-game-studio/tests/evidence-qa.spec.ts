/** Verify one evidence pass writes and validates the files the Studio reads. */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { afterEach, expect, it } from 'vitest'
import * as GameStudio from '../src/index.ts'

const pack = fileURLToPath(new URL('../assets/threejs-craft/', import.meta.url))
const director = join(pack, 'skills/threejs-game-director/scripts')
const inspector = join(pack, 'skills/threejs-qa-release/scripts/inspect-threejs-canvas.mjs')
const driver = join(director, 'verify_evidence.py')
const validator = join(director, 'check_evidence.py')
const python = process.platform === 'win32' ? 'python' : 'python3'
const day = '2026-12-13'
const smoke = `production/qa/smoke-${day}-pass-1.md`
const temporary: string[] = []

afterEach(() => {
  for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true })
})

/**
 * A project-local Playwright/PNG stand-in. The inspector resolves its browser
 * dependencies from the game project, so the evidence seam exercises the real
 * inspector, manifest and path handling without requiring a browser download.
 */
const playwrightFixture = `'use strict';\nconst fs = require('node:fs');
const path = require('node:path');
const devices = {
  'iPhone 13': { viewport: { width: 390, height: 664 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: 'fixture' },
};
function createPage() {
  const consoleHandlers = [];
  const pageErrorHandlers = [];
  return {
    on(type, handler) {
      if (type === 'console') consoleHandlers.push(handler);
      if (type === 'pageerror') pageErrorHandlers.push(handler);
    },
    async goto() {
      if (process.env.DSH_FIXTURE_CONSOLE_ERROR === '1') {
        for (const handler of consoleHandlers) handler({ type: () => 'error', text: () => 'fixture console error' });
      }
    },
    async waitForSelector() {},
    async evaluate(fn, arg) {
      const source = String(fn);
      if (source.includes('setPausedForScreenshot')) {
        return { requestedState: arg.state === undefined ? null : arg.state, appliedState: arg.state === undefined ? null : arg.state };
      }
      if (source.includes('WEBGL_debug_renderer_info')) {
        return { renderer: 'Fixture GPU', vendor: 'Fixture', softwareRendered: false };
      }
      return {
        rect: { x: 0, y: 0, width: 640, height: 360 },
        drawingBuffer: { width: 640, height: 360 },
        game: { renderer: { calls: 10, triangles: 1000, geometries: 5, textures: 2 } },
      };
    },
    async screenshot(options) {
      if (options?.path) {
        fs.mkdirSync(path.dirname(options.path), { recursive: true });
        fs.writeFileSync(options.path, Buffer.alloc(2048, 7));
      }
      return Buffer.alloc(2048, 7);
    },
  };
}
module.exports = {
  devices,
  chromium: {
    async launch() {
      return {
        async newContext() {
          return { async newPage() { return createPage(); }, async close() {} };
        },
        async close() {},
      };
    },
  },
};
`

const pngFixture = `'use strict';\nconst WIDTH = 640;
const HEIGHT = 360;
module.exports = {
  PNG: {
    sync: {
      read() {
        const data = Buffer.alloc(WIDTH * HEIGHT * 4);
        const blank = process.env.DSH_FIXTURE_BLANK === '1';
        for (let i = 0; i < WIDTH * HEIGHT; i += 1) {
          const offset = i * 4;
          data[offset] = blank ? 0 : (i * 37) % 256;
          data[offset + 1] = blank ? 0 : (i * 11) % 256;
          data[offset + 2] = blank ? 0 : (i * 7) % 256;
          data[offset + 3] = 255;
        }
        return { width: WIDTH, height: HEIGHT, data };
      },
    },
  },
};
`

/** Write one file below a directory, creating parents. */
function put(root: string, file: string, contents: string): void {
  const target = join(root, file)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, contents)
}

/** Create one temporary game workspace with a declared two-viewport capture set. */
function workspace(): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-game-evidence-'))
  temporary.push(root)
  put(root, 'package.json', '{"name":"evidence fixture","private":true,"type":"module"}\n')
  put(root, 'node_modules/@playwright/test/package.json', '{"name":"@playwright/test","version":"1.0.0","main":"index.cjs"}\n')
  put(root, 'node_modules/@playwright/test/index.cjs', playwrightFixture)
  put(root, 'node_modules/pngjs/package.json', '{"name":"pngjs","version":"7.0.0","main":"index.cjs"}\n')
  put(root, 'node_modules/pngjs/index.cjs', pngFixture)
  put(root, 'production/qa/evidence/evidence.json', JSON.stringify({
    version: 1,
    runId: 'pass-1',
    captures: [
      { mode: 'desktop', state: 'active-play' },
      { mode: 'mobile', state: 'active-play' },
    ],
  }, null, 2) + '\n')
  return root
}

/** Run one Python tool against the workspace and capture its output. */
function python3(root: string, script: string, args: string[], env: NodeJS.ProcessEnv = {}) {
  // The test runner exports NODE_PATH with its own dependency tree; the inspector
  // must resolve the project-local browser stand-ins instead.
  const base = { ...process.env }
  delete base.NODE_PATH
  return spawnSync(python, [script, ...args], {
    cwd: root, encoding: 'utf8', env: { ...base, ...env }, timeout: 30_000,
  })
}

/** Run the packaged inspector through Node against the workspace. */
function node3(root: string, script: string, args: string[]) {
  const base = { ...process.env }
  delete base.NODE_PATH
  return spawnSync(process.execPath, [script, ...args], {
    cwd: root, encoding: 'utf8', env: base, timeout: 30_000,
  })
}

/** Run the verification driver against the workspace. */
function runPass(root: string, env: NodeJS.ProcessEnv = {}, args: string[] = []) {
  return python3(root, driver, ['.', '--url', 'http://127.0.0.1:5188', '--date', day, ...args], env)
}

/** The manifest as the driver rewrote it. */
function manifest(root: string): { captures: { mode: string; state: string | null; report: string }[] } {
  return JSON.parse(readFileSync(join(root, 'production/qa/evidence/evidence.json'), 'utf8')) as {
    captures: { mode: string; state: string | null; report: string }[]
  }
}

it('writes the manifest, run directory, reports, screenshots and dated smoke verdict under production/qa', () => {
  const root = workspace()
  const result = runPass(root)
  expect(result.status, result.stderr).toBe(0)
  const rewritten = manifest(root)
  expect(rewritten.captures.map(capture => capture.report)).toEqual([
    'production/qa/evidence/pass-1/desktop-active-play.json',
    'production/qa/evidence/pass-1/mobile-active-play.json',
  ])
  for (const report of rewritten.captures.map(capture => capture.report)) {
    expect(existsSync(join(root, report)), report).toBe(true)
    expect(existsSync(join(root, report.replace(/\.json$/u, '.png'))), report).toBe(true)
  }
  expect(existsSync(join(root, 'production/qa/evidence/pass-1'))).toBe(true)
  const report = readFileSync(join(root, smoke), 'utf8')
  expect(report).toContain('Run ID: pass-1')
  expect(report).toContain('Scope: full')
  expect(report).toContain('## Verdict: PASS')
  expect(report).not.toMatch(/quick/iu)
  expect(result.stdout).toContain(`Evidence ${smoke}: Verdict: PASS`)

  // The validator defaults to the declared set, and the inspector defaults under the evidence directory.
  const checked = python3(root, validator, ['.'])
  expect(checked.status, checked.stderr).toBe(0)
  expect(checked.stdout).toContain('Evidence check passed: 2 artifact(s) confirmed.')
  const inspected = node3(root, inspector, ['--url', 'http://127.0.0.1:5188'])
  expect(inspected.status, inspected.stderr).toBe(0)
  expect(existsSync(join(root, 'production/qa/evidence/canvas-inspection/desktop.json'))).toBe(true)
  expect(existsSync(join(root, 'production/qa/evidence/canvas-inspection/desktop.png'))).toBe(true)
})

it('records a failed pass for a blank capture and keeps the validator failing it', () => {
  const root = workspace()
  const result = runPass(root, { DSH_FIXTURE_BLANK: '1' })
  expect(result.status).toBe(1)
  expect(readFileSync(join(root, smoke), 'utf8')).toContain('## Verdict: FAIL')
  const checked = python3(root, validator, ['.'])
  expect(checked.status).toBe(1)
  expect(checked.stdout).toContain('does not report a non-blank canvas')
})

it('records a failed pass when a capture records a browser error', () => {
  const root = workspace()
  const result = runPass(root, { DSH_FIXTURE_CONSOLE_ERROR: '1' })
  expect(result.status).toBe(1)
  expect(readFileSync(join(root, smoke), 'utf8')).toContain('consoleErrors')
  const checked = python3(root, validator, ['.'])
  expect(checked.status).toBe(1)
  expect(checked.stdout).toContain('has consoleErrors')
})

it('fails validation for a missing declared capture and a missing screenshot', () => {
  const root = workspace()
  expect(runPass(root).status).toBe(0)
  const reports = manifest(root).captures.map(capture => capture.report)
  rmSync(join(root, reports[0]!), { force: true })
  const missing = python3(root, validator, ['.'])
  expect(missing.status).toBe(1)
  expect(missing.stdout).toContain('cannot read declared capture')
  expect(runPass(root).status).toBe(0)
  rmSync(join(root, reports[0]!.replace(/\.json$/u, '.png')), { force: true })
  const screenshot = python3(root, validator, ['.'])
  expect(screenshot.status).toBe(1)
  expect(screenshot.stdout).toContain('cited path does not exist')
})

it('rejects a declared capture report outside the studio evidence directory', () => {
  const root = workspace()
  expect(runPass(root).status).toBe(0)
  const data = JSON.parse(readFileSync(join(root, 'production/qa/evidence/evidence.json'), 'utf8')) as {
    captures: { report: string }[]
  }
  data.captures[0]!.report = 'artifacts/desktop-active-play.json'
  writeFileSync(join(root, 'production/qa/evidence/evidence.json'), JSON.stringify(data, null, 2) + '\n')
  const checked = python3(root, validator, ['.'])
  expect(checked.status).toBe(1)
  expect(checked.stdout).toContain('must live under production/qa/evidence/')
})

it('refuses a missing toolchain with its install command and records a failed pass', () => {
  const root = workspace()
  const missingNode = runPass(root, {}, ['--node', join(root, 'missing-node')])
  expect(missingNode.status).toBe(1)
  expect(missingNode.stderr).toContain('node is required for the canvas inspector')
  expect(missingNode.stderr).toContain('Install Node.js')
  expect(readFileSync(join(root, smoke), 'utf8')).toContain('Toolchain: node is required')
  expect(readFileSync(join(root, smoke), 'utf8')).toContain('## Verdict: FAIL')

  rmSync(join(root, 'node_modules/@playwright/test'), { recursive: true, force: true })
  const missingInspector = runPass(root)
  expect(missingInspector.status).toBe(1)
  expect(missingInspector.stderr).toContain('canvas inspector toolchain is incomplete')
  expect(missingInspector.stderr).toContain('npx playwright install --no-shell chromium')
})

it('reports the run to the Studio and the stage gate does not grade a quick report as a pass', async () => {
  const root = workspace()
  put(root, 'project.yaml', 'engine:\n  name: Web\nproject:\n  stage: Production\nmodes:\n  workflow: standard\nqa:\n  level: standard\n')
  expect(runPass(root).status).toBe(0)

  const ctx = new Context()
  try {
    await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
    await ctx.plugin(AgentLoop, {})
    const studio = ctx.plugin(GameStudio, {})
    await studio
    const { agent } = await ctx.agents.create({ sessionId: brandString<SessionId>('evidence-game'), meta: { cwd: root } })
    let sequence = 0
    async function gate() {
      const reply = await ctx.tools.execute({
        agent, signal: new AbortController().signal,
        calls: [{
          type: 'tool-call', name: 'game_studio_artifacts', id: brandString<ToolCallId>(`evidence-${++sequence}`),
          arguments: JSON.stringify({ view: 'gate', phase: 'polish' }),
        }],
      })
      return reply.results[0]?.result?.value ?? ''
    }

    const prompt = await ctx.systemPrompt.assemble({ agent, session: agent.session, scope: agent })
    expect(prompt.contexts.find(entry => entry.name === 'game-studio:workspace')?.text)
      .toContain('Playtest evidence files present.')
    expect(await gate()).toContain('[required, present] Latest dated smoke report "smoke-2026-12-13-pass-1.md"')
    expect(await gate()).toContain('Phase evidence for production → polish')

    writeFileSync(join(root, smoke), '**Argument**: quick\n### Verdict: PASS\n')
    const quick = await gate()
    expect(quick).toContain('(quick run)')
    expect(quick).toContain('[required, missing] Latest dated smoke report')
    await studio.dispose()
  } finally {
    await ctx.fiber.dispose()
  }
})
