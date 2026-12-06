/** The scene library Remote and its read-only image endpoint, over a fixture and the packaged library. */

import { createHash } from 'node:crypto'
import { readdir, readFile, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Context, Service } from '@deepseek-ai/cordis'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import * as SkillThreejs from '@deepseek-ai/dsh-skill-threejs'
import { expect, it } from 'vitest'
import { SCENE_IMAGE_ROUTE } from '../src/scene-remote.ts'
import { ALPHA, BETA, relocatedAssets, shipTwoScenes, TINY_PNG } from './scene-fixture.ts'

const assets = fileURLToPath(new URL('../assets/', import.meta.url))
const scenes = join(assets, 'scenes')
const SHIPPED = { id: 'dsh-scene-laas', preview: 'reference/scene1.png' }
const GATE_PHASES = ['phase-0', 'phase-1', 'phase-2', 'phase-3', 'phase-4', 'phase-5', 'phase-6']

/** The `connection` Fetch route registry, recording the routes the threejs provider registers. */
class RecordingConnection extends Service {
  /** The instance the latest fixture mounted. */
  static current: RecordingConnection | undefined
  readonly routes = new Map<string, (request: Request) => Promise<Response>>()
  readonly fetch = {
    register: (route: { path: string; fetch: (request: Request) => Promise<Response> }) => {
      this.routes.set(route.path, route.fetch)
      return () => Promise.resolve(void this.routes.delete(route.path))
    },
  }

  constructor(ctx: Context) {
    super(ctx, 'connection')
    RecordingConnection.current = this
  }
}

/** Compose the threejs provider over one assets root, with a recording Fetch registry. */
async function composition(assetRoot?: string): Promise<{ ctx: Context; connection: RecordingConnection }> {
  const ctx = new Context()
  await ctx.plugin(SkillRegistry)
  await ctx.plugin(RecordingConnection)
  await ctx.plugin(SkillThreejs, assetRoot === undefined ? {} : { assetRoot })
  const connection = RecordingConnection.current as RecordingConnection
  return { ctx, connection }
}

/** Call the image endpoint the provider registered. */
function imageRoute(connection: RecordingConnection): (query: string) => Promise<Response> {
  const route = connection.routes.get(SCENE_IMAGE_ROUTE)
  if (route === undefined) throw new Error('scene library image endpoint is not registered')
  return query => route(new Request(`http://dsh.local${SCENE_IMAGE_ROUTE}?${query}`))
}

/** SHA-256 over every file name and byte in a tree, so a write anywhere changes the digest. */
async function treeDigest(root: string): Promise<string> {
  const hash = createHash('sha256')
  const walk = async (directory: string): Promise<void> => {
    const entries = (await readdir(directory, { withFileTypes: true }))
      .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
    for (const entry of entries) {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) await walk(path)
      else {
        hash.update(entry.name)
        hash.update(await readFile(path))
      }
    }
  }
  await walk(root)
  return hash.digest('hex')
}

it('lists each validated row in manifest order with its preview, frames, gate groups and display steps', async () => {
  const { root, scenes: sceneRoot } = await relocatedAssets('dsh-threejs-listing-')
  await shipTwoScenes(sceneRoot)
  const { ctx } = await composition(root)
  try {
    const listing = ctx.sceneLibrary.list()
    expect(listing.scenes.map(scene => scene.id)).toEqual([ALPHA.id, BETA.id])
    const base = join(sceneRoot, ALPHA.id).split(sep).join('/')
    expect(listing.scenes[0]).toEqual({
      id: ALPHA.id,
      description: ALPHA.description,
      upstream: ALPHA.upstream,
      commit: ALPHA.commit,
      preview: ALPHA.preview,
      referenceFrames: ['reference/frame-01.png', 'reference/frame-02.png'],
      gateShots: {
        'phase-1': ['shots/phase-1/phase-1-gate.png'],
        'phase-2': ['shots/phase-2/phase-2-gate.png'],
      },
      displaySteps: {
        copy: `cp -R "${base}" ./alpha`,
        install: ALPHA.installCommand,
        showcase: ALPHA.showcaseCommand,
        open: ALPHA.showcaseUrl,
      },
    })
    expect(listing.scenes[1]?.referenceFrames).toEqual(['reference/frame-01.png'])
    expect(Object.keys(listing.scenes[1]?.gateShots ?? {})).toEqual(['phase-1', 'phase-2'])
  } finally {
    await ctx.fiber.dispose()
    await rm(root, { recursive: true, force: true })
  }
})

it('serves the same four display steps the scene entry body states', async () => {
  const { root, scenes: sceneRoot } = await relocatedAssets('dsh-threejs-one-render-')
  try {
    await shipTwoScenes(sceneRoot)
    const { ctx } = await composition(root)
    try {
      const scene = ctx.sceneLibrary.list().scenes[0]!
      const body = (await ctx.skills.get(scene.id))?.content ?? ''
      for (const step of Object.values(scene.displaySteps)) {
        expect(body).toContain(step)
      }
      expect(scene.displaySteps.copy).toContain(join(sceneRoot, ALPHA.id).split(sep).join('/'))
    } finally { await ctx.fiber.dispose() }
  } finally { await rm(root, { recursive: true, force: true }) }
})

it('exposes no scene library surface in a composition without the threejs provider', async () => {
  const ctx = new Context()
  try {
    await ctx.plugin(SkillRegistry)
    await ctx.plugin(RecordingConnection)
    expect(ctx.get('sceneLibrary')).toBeUndefined()
    expect(RecordingConnection.current?.routes.size).toBe(0)
  } finally { await ctx.fiber.dispose() }
})

it('serves only declared images with their media type and refuses every other request', async () => {
  const { root, scenes: sceneRoot } = await relocatedAssets('dsh-threejs-images-')
  await shipTwoScenes(sceneRoot)
  const fixture = join(sceneRoot, ALPHA.id)
  const { ctx, connection } = await composition(root)
  try {
    const image = imageRoute(connection)
    expect([...connection.routes.keys()]).toEqual([SCENE_IMAGE_ROUTE])

    const served = await image('scene=dsh-scene-alpha&image=reference%2Fpreview.png')
    expect([served.status, served.headers.get('content-type'), served.headers.get('cache-control'), served.headers.get('x-content-type-options')])
      .toEqual([200, 'image/png', 'no-store', 'nosniff'])
    expect(Buffer.from(await served.arrayBuffer())).toEqual(TINY_PNG)
    expect((await image('scene=dsh-scene-alpha&image=reference%2Fframe-02.png')).status).toBe(200)
    expect((await image('scene=dsh-scene-alpha&image=shots%2Fphase-1%2Fphase-1-gate.png')).status).toBe(200)

    expect((await image('scene=dsh-scene-absent&image=reference%2Fpreview.png')).status).toBe(404)
    expect((await image('scene=dsh-scene-alpha&image=shots%2Fphase-1%2Fphase-1-metrics.json')).status).toBe(404)
    expect((await image('scene=dsh-scene-alpha&image=..%2F..%2Fpackage.json')).status).toBe(400)
    expect((await image('scene=dsh-scene-alpha')).status).toBe(400)

    await writeFile(join(fixture, 'reference', 'frame-01.png'), 'not an image\n')
    expect((await image('scene=dsh-scene-alpha&image=reference%2Fframe-01.png')).status).toBe(415)

    await unlink(join(fixture, 'shots', 'phase-2', 'phase-2-gate.png'))
    expect((await image('scene=dsh-scene-alpha&image=shots%2Fphase-2%2Fphase-2-gate.png')).status).toBe(404)

    expect((await image('scene=dsh-scene-alpha&image=reference%2Fframe-02.png')).status).toBe(200)
  } finally {
    await ctx.fiber.dispose()
    await rm(root, { recursive: true, force: true })
  }
})

it.skipIf(process.platform === 'win32')('refuses a declared image whose symbolic link leaves the scene directory', async () => {
  const { root, scenes: sceneRoot } = await relocatedAssets('dsh-threejs-symlink-')
  await shipTwoScenes(sceneRoot)
  const outside = join(root, 'outside.png')
  await writeFile(outside, TINY_PNG)
  const { ctx, connection } = await composition(root)
  try {
    const image = imageRoute(connection)
    const linked = join(sceneRoot, ALPHA.id, 'reference', 'frame-02.png')
    await unlink(linked)
    await symlink(outside, linked)
    expect((await image('scene=dsh-scene-alpha&image=reference%2Fframe-02.png')).status).toBe(400)
    expect((await image('scene=dsh-scene-alpha&image=reference%2Fpreview.png')).status).toBe(200)
  } finally {
    await ctx.fiber.dispose()
    await rm(root, { recursive: true, force: true })
  }
})

it('lists the packaged library in manifest order with its reference frames and phase groups', async () => {
  const { ctx } = await composition()
  try {
    // The composition mounts no Agent or Session service: the listing answers from packaged assets alone.
    const listing = ctx.sceneLibrary.list()
    expect(listing.scenes.map(scene => scene.id)).toEqual(['dsh-scene-laas'])
    const scene = listing.scenes[0]!
    const base = join(scenes, SHIPPED.id).split(sep).join('/')
    expect(scene).toMatchObject({
      id: SHIPPED.id,
      preview: SHIPPED.preview,
      upstream: 'Braffolk/fable5-world-demo',
      commit: 'fd75fdb718996908aad3d22b59dfa297dc94298d',
    })
    expect(scene.referenceFrames).toEqual(['reference/scene1.png', 'reference/scene2.png', 'reference/scene3.png'])
    expect(Object.keys(scene.gateShots)).toEqual(GATE_PHASES)
    for (const images of Object.values(scene.gateShots)) {
      expect(images.length).toBeGreaterThan(0)
      for (const image of images) {
        expect(image.startsWith('shots/')).toBe(true)
        expect(image.endsWith('.png')).toBe(true)
      }
    }
    expect(scene.displaySteps).toEqual({
      copy: `cp -R "${base}" ./laas`,
      install: 'npm install',
      showcase: 'npm run dev',
      open: 'http://localhost:5173/',
    })
    expect(ctx.sceneLibrary.list()).toEqual(listing)
  } finally { await ctx.fiber.dispose() }
})

it('serves packaged images without changing one byte of the packaged tree', async () => {
  const tree = join(scenes, SHIPPED.id)
  const before = await treeDigest(tree)
  const { ctx, connection } = await composition()
  try {
    const image = imageRoute(connection)
    const served = await image(`scene=${SHIPPED.id}&image=${encodeURIComponent(SHIPPED.preview)}`)
    expect([served.status, served.headers.get('content-type')]).toEqual([200, 'image/png'])
    expect((await served.arrayBuffer()).byteLength).toBeGreaterThan(0)
    const phase = ctx.sceneLibrary.list().scenes[0]!.gateShots
    const gate = Object.values(phase)[0]![0]!
    expect((await image(`scene=${SHIPPED.id}&image=${encodeURIComponent(gate)}`)).status).toBe(200)
  } finally { await ctx.fiber.dispose() }
  expect(await treeDigest(tree)).toBe(before)
})
