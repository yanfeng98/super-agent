/** ImageLightbox viewport contracts: grouped controls, narrow padding, and reduced motion. */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(fileURLToPath(new URL('../src/client/ImageLightbox.module.css', import.meta.url)), 'utf8')

/**
 * One media block's body.
 * @param query - the media query text.
 * @returns the declarations inside it.
 */
function mediaBody(query: string): string {
  const marker = `@media (${query}) {`
  let body = ''
  let start = css.indexOf(marker)
  while (start !== -1) {
    const end = css.indexOf('\n}', start + marker.length)
    if (end === -1) break
    body += `${css.slice(start + marker.length, end)}\n`
    start = css.indexOf(marker, end)
  }
  return body
}

describe('ImageLightbox.module.css', () => {
  it('disables the entry animation under the reduced-motion preference', () => {
    expect(mediaBody('prefers-reduced-motion: reduce')).toContain('.stage')
    expect(mediaBody('prefers-reduced-motion: reduce')).toContain('animation: none')
  })

  it('keeps the image clear of the side controls in a narrow window', () => {
    const narrow = mediaBody('max-width: 767px')
    expect(narrow).toContain('padding: 56px 56px 64px')
    expect(narrow).toContain('.previous')
    expect(narrow).toContain('.next')
  })
})
