/**
 * Scene image files: the raster media types the library serves and how a file's type is read.
 *
 * The manifest validator and the read-only image endpoint share one reader, so a preview the
 * load accepts is an image the endpoint can answer with its media type. Only media types a
 * browser renders as an image are recognized; a document or a metric file is not one.
 *
 * @module @deepseek-ai/dsh-skill-threejs/src/scene-images
 */

import { closeSync, openSync, readSync, realpathSync } from 'node:fs'
import { isAbsolute, relative } from 'node:path'

/** Raster image media types the scene library serves. */
export type SceneImageMediaType = 'image/avif' | 'image/gif' | 'image/jpeg' | 'image/png' | 'image/webp'

/**
 * Largest image the endpoint serves in one response.
 *
 * Packaged captures stay far below it; the bound keeps one request from assembling an unbounded
 * body, which is a security invariant rather than a deployment choice.
 */
export const MAX_SCENE_IMAGE_BYTES = 16 * 1024 * 1024

/** Bytes one type test reads: enough for the PNG signature and the ISO base-media brand. */
const HEAD_BYTES = 16

/** One byte sequence a format declares at a fixed offset. */
interface SignaturePart {
  /** Offset from the start of the file. */
  readonly offset: number
  /** Bytes expected at that offset. */
  readonly bytes: readonly number[]
}

/** Signature of each recognized media type. */
const SIGNATURES: readonly {
  readonly mediaType: SceneImageMediaType
  readonly parts: readonly SignaturePart[]
}[] = [
  { mediaType: 'image/png', parts: [{ offset: 0, bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] }] },
  { mediaType: 'image/jpeg', parts: [{ offset: 0, bytes: [0xff, 0xd8, 0xff] }] },
  { mediaType: 'image/gif', parts: [{ offset: 0, bytes: [...Buffer.from('GIF87a', 'latin1')] }] },
  { mediaType: 'image/gif', parts: [{ offset: 0, bytes: [...Buffer.from('GIF89a', 'latin1')] }] },
  {
    mediaType: 'image/webp',
    parts: [
      { offset: 0, bytes: [...Buffer.from('RIFF', 'latin1')] },
      { offset: 8, bytes: [...Buffer.from('WEBP', 'latin1')] },
    ],
  },
  { mediaType: 'image/avif', parts: [{ offset: 4, bytes: [...Buffer.from('ftypavif', 'latin1')] }] },
  { mediaType: 'image/avif', parts: [{ offset: 4, bytes: [...Buffer.from('ftypavis', 'latin1')] }] },
]

/**
 * Read the first bytes of a file.
 * @param path - absolute file path.
 * @returns the bytes present, at most {@link HEAD_BYTES}.
 * @throws When the file cannot be opened or read.
 */
function readHead(path: string): Buffer {
  const handle = openSync(path, 'r')
  try {
    const head = Buffer.alloc(HEAD_BYTES)
    const read = readSync(handle, head, 0, HEAD_BYTES, 0)
    return head.subarray(0, read)
  } finally {
    closeSync(handle)
  }
}

/**
 * Whether a file's leading bytes carry one signature's every part.
 * @param head - the bytes read from the file.
 * @param parts - the signature to match.
 * @returns whether the signature matches.
 */
function matches(head: Buffer, parts: readonly SignaturePart[]): boolean {
  return parts.every(({ offset, bytes }) =>
    head.length >= offset + bytes.length && bytes.every((byte, index) => head[offset + index] === byte))
}

/**
 * Resolve a file's real path and require it to stay inside a directory's real path.
 *
 * A scene-relative path is checked textually when the manifest is read; this check also refuses a
 * symbolic link that leaves the scene directory, so a declared image can never name bytes outside
 * the packaged snapshot.
 * @param directory - absolute directory the file must stay inside.
 * @param path - absolute path to resolve.
 * @returns the resolved path when it stays inside the directory, or `undefined` when it escapes or cannot be resolved.
 */
export function realPathInside(directory: string, path: string): string | undefined {
  let real: string
  try {
    real = realpathSync(path)
    const inside = relative(realpathSync(directory), real)
    return inside === '' || inside.startsWith('..') || isAbsolute(inside) ? undefined : real
  } catch {
    // An unresolvable path names nothing inside the directory; the caller reports the file problem itself.
    return undefined
  }
}

/**
 * Identify a browser-supported image by its leading bytes.
 * @param path - absolute file path.
 * @returns the file's media type, or `undefined` when it is not one of the served image types or cannot be read.
 */
export function imageMediaTypeOf(path: string): SceneImageMediaType | undefined {
  let head: Buffer
  try {
    head = readHead(path)
  } catch {
    // An unreadable or absent file is not an image; the caller reports the file problem itself.
    return undefined
  }
  return SIGNATURES.find(signature => matches(head, signature.parts))?.mediaType
}
