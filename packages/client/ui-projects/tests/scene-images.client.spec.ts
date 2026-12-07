// @vitest-environment jsdom
/** The document-relative address of a declared scene image. */

import { afterEach, describe, expect, it } from 'vitest'
import { SCENE_IMAGE_ROUTE, sceneImageUrl } from '../src/client/scene-images.ts'

let base: HTMLBaseElement | undefined
afterEach(() => {
  base?.remove()
  base = undefined
})

describe('scene image address', () => {
  it('stays document-relative so the page works behind a mount prefix', () => {
    expect(SCENE_IMAGE_ROUTE.startsWith('/')).toBe(false)
  })

  it('resolves against the served document with the scene and its declared path', () => {
    base = document.createElement('base')
    base.href = '/tools/dsh/'
    document.head.append(base)
    const url = new URL(sceneImageUrl('dsh-scene-laas', 'reference/scene1.png'))
    expect(url.pathname).toBe('/tools/dsh/api/scene-library/image')
    expect(url.searchParams.get('scene')).toBe('dsh-scene-laas')
    expect(url.searchParams.get('image')).toBe('reference/scene1.png')
  })
})
