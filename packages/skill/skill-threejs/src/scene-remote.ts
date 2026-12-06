/**
 * Scene library Remote and its read-only image endpoint.
 *
 * The threejs provider mounts this service beside the scene catalog entries, so the packaged
 * library has exactly one read-only presentation surface: a listing of the validated manifest
 * rows and a Fetch route that serves only the images that listing declares. The service answers
 * without an active Session and never varies by workspace, because it describes packaged assets
 * only. Nothing it does writes, installs, or mutates a snapshot.
 *
 * @module @deepseek-ai/dsh-skill-threejs/src/scene-remote
 */

import { readFileSync, statSync, type Stats } from 'node:fs'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type {} from '@deepseek-ai/dsh-client-connection'
import { imageMediaTypeOf, MAX_SCENE_IMAGE_BYTES, realPathInside } from './scene-images.ts'
import type { SceneRow } from './scene-manifest.ts'
import { presentSceneLibrary, sceneImagePaths } from './scene-surface.ts'
import type { SceneLibraryListing, SceneProject } from './types.ts'

/** Path of the read-only image endpoint the scene library serves. */
export const SCENE_IMAGE_ROUTE = '/api/scene-library/image'

/** What one served scene exposes: its absolute directory and the image paths the listing declares. */
interface ServedScene {
  readonly directory: string
  readonly images: ReadonlySet<string>
}

/** Mount arguments: the validated manifest rows and the absolute scene library directory. */
export interface SceneLibraryConfig {
  /** Validated manifest rows, in manifest order. */
  readonly scenes: readonly SceneRow[]
  /** Absolute scene library directory holding one directory per scene. */
  readonly root: string
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Read-only scene library listing and image endpoint owner. */
    sceneLibrary: SceneLibrary
  }
}

/**
 * Answer a refused image request without writing anything.
 * @param status - HTTP status of the refusal.
 * @param reason - stable reason token stated in the body.
 * @returns the refusal response.
 */
function refusal(status: number, reason: string): Response {
  return new Response(`${reason}\n`, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  })
}

/**
 * Whether a requested image path could leave its scene directory.
 * @param path - the requested scene-relative path.
 * @returns whether the path is absolute or holds a `..` segment.
 */
function escapesScene(path: string): boolean {
  return path.length === 0
    || path.includes('\0')
    || path.startsWith('/')
    || path.split(/[\\/]/u).some(segment => segment === '..')
}

/**
 * List the packaged scenes and serve the images that listing declares.
 *
 * The listing is built once while the plugin applies, from the same render that produces each
 * scene entry's body: the four display steps a record carries are the steps its entry states.
 */
export class SceneLibrary extends TypertRemoteService {
  private readonly listing: SceneLibraryListing
  private readonly served: ReadonlyMap<string, ServedScene>

  /**
   * @param ctx - owning Cordis Context.
   * @param config - validated manifest rows and the absolute scene library directory.
   */
  constructor(ctx: Context, config: SceneLibraryConfig) {
    super(ctx, 'sceneLibrary')
    this.listing = presentSceneLibrary(config.scenes, config.root)
    this.served = new Map(this.listing.scenes.map((scene: SceneProject) => [
      scene.id,
      { directory: join(config.root, scene.id), images: new Set(sceneImagePaths(scene)) },
    ]))
    ctx.inject(['connection'], (scope) => {
      scope.effect(() => scope.connection.fetch.register({
        path: SCENE_IMAGE_ROUTE,
        methods: ['GET'],
        requestBody: 'buffered',
        fetch: request => Promise.resolve(this.serveImage(request)),
      }), `scene-library: ${SCENE_IMAGE_ROUTE}`)
    })
  }

  /**
   * List the packaged scene library in manifest order.
   * @returns the presentation records, without image bytes and without paths outside each scene directory.
   */
  @Remote
  list(): SceneLibraryListing {
    return this.listing
  }

  /**
   * Answer `GET ${SCENE_IMAGE_ROUTE}?scene=<id>&image=<scene-relative path>` with one declared image.
   *
   * Only a path the listing declares is served, with the media type its bytes carry. An unknown
   * scene, an undeclared or traversing path, a non-image file, and a missing file are refused
   * without writing anything.
   * @param request - the endpoint request.
   * @returns the image response, or a refusal naming its reason.
   */
  private serveImage(request: Request): Response {
    const params = new URL(request.url).searchParams
    const sceneId = params.get('scene')
    const image = params.get('image')
    if (sceneId === null || image === null) return refusal(400, 'missing-parameter')
    const scene = this.served.get(sceneId)
    if (scene === undefined) return refusal(404, 'unknown-scene')
    if (escapesScene(image)) return refusal(400, 'invalid-path')
    if (!scene.images.has(image)) return refusal(404, 'undeclared-image')
    const path = join(scene.directory, ...image.split('/'))
    let stats: Stats | undefined
    try {
      stats = statSync(path, { throwIfNoEntry: false })
    } catch {
      // A path this process cannot even resolve is not a declared image file.
      return refusal(404, 'missing-image')
    }
    if (stats === undefined || !stats.isFile()) return refusal(404, 'missing-image')
    const real = realPathInside(scene.directory, path)
    if (real === undefined) return refusal(400, 'invalid-path')
    if (stats.size > MAX_SCENE_IMAGE_BYTES) return refusal(413, 'too-large')
    const mediaType = imageMediaTypeOf(real)
    if (mediaType === undefined) return refusal(415, 'not-an-image')
    let bytes: Buffer
    try {
      bytes = readFileSync(real)
    } catch {
      // The file disappeared between the size check and the read; the request is refused, nothing is written.
      return refusal(404, 'missing-image')
    }
    if (bytes.byteLength > MAX_SCENE_IMAGE_BYTES) return refusal(413, 'too-large')
    const body = Uint8Array.from(bytes)
    return new Response(body, {
      headers: {
        'content-type': mediaType,
        'content-length': String(body.byteLength),
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
    })
  }
}
