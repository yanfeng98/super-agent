/**
 * Browser address of a scene library image.
 *
 * The Host serves one read-only endpoint for the images the library listing declares. That
 * route key is absolute on the server; browser references stay document-relative, so the
 * leading slash is stripped here at the boundary and the address resolves against the served
 * document. Callers pass only paths the listing declared, which are scene-relative.
 *
 * @module @deepseek-ai/dsh-client-ui-projects/src/client/scene-images
 */

/** Document-relative form of the Host's scene library image route. */
export const SCENE_IMAGE_ROUTE = 'api/scene-library/image'

/**
 * Address one declared scene image through the library endpoint.
 * @param sceneId - scene the listing declares the image for.
 * @param image - scene-relative image path exactly as the listing states it.
 * @returns the absolute browser URL of the image.
 */
export function sceneImageUrl(sceneId: string, image: string): string {
  const url = new URL(SCENE_IMAGE_ROUTE, document.baseURI)
  url.searchParams.set('scene', sceneId)
  url.searchParams.set('image', image)
  return url.href
}
