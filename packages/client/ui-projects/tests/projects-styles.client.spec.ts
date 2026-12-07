/** Projects page layout contracts: the narrow thumbnail grid and reduced motion. */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(fileURLToPath(new URL('../src/client/ProjectsPage.module.css', import.meta.url)), 'utf8')

/**
 * Declarations of one exact selector, keyed by property with whitespace collapsed.
 * @param source - stylesheet text to read.
 * @param selector - one exact selector, including a leading dot for local classes.
 * @returns the rule's declarations, or undefined when the rule is absent.
 */
function declarationsIn(source: string, selector: string): Map<string, string> | undefined {
  const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, ' ')
  for (const [, selectorList = '', body = ''] of withoutComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectorList.split(',').map(value => value.trim()).includes(selector)) continue
    const found = new Map<string, string>()
    for (const part of body.split(';')) {
      const colon = part.indexOf(':')
      if (colon === -1) continue
      found.set(part.slice(0, colon).trim(), part.slice(colon + 1).trim().replace(/\s+/g, ' '))
    }
    return found
  }
  return undefined
}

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

describe('ProjectsPage.module.css', () => {
  it('keeps a card-wide button hit area while clipping the preview to the card', () => {
    expect(declarationsIn(css, '.card')?.get('position')).toBe('relative')
    expect(declarationsIn(css, '.card')?.get('overflow')).toBe('hidden')
    expect(declarationsIn(css, '.cardOpen::after')?.get('inset')).toBe('0')
  })

  it('lays out 16:9 thumbnails that wrap into two columns in a narrow window', () => {
    expect(declarationsIn(css, '.thumbGrid')?.get('grid-template-columns'))
      .toBe('repeat(auto-fill, minmax(min(100%, 200px), 1fr))')
    expect(declarationsIn(css, '.thumbImage')?.get('aspect-ratio')).toBe('16 / 9')
    expect(declarationsIn(css, '.thumbImage')?.get('object-fit')).toBe('cover')
    const narrow = mediaBody('max-width: 767px')
    expect(declarationsIn(narrow, '.thumbGrid')?.get('grid-template-columns'))
      .toBe('repeat(2, minmax(0, 1fr))')
  })

  it('wraps the trigger phrase and the display chain instead of overflowing the card', () => {
    expect(declarationsIn(css, '.showcaseCard')?.get('border-radius')).toBe('var(--dsw-radius-xl)')
    expect(declarationsIn(css, '.triggerPhrase')?.get('overflow-wrap')).toBe('anywhere')
    expect(declarationsIn(css, '.stepText')?.get('white-space')).toBe('pre-wrap')
    expect(declarationsIn(css, '.stepText')?.get('overflow-wrap')).toBe('anywhere')
    expect(declarationsIn(css, '.step')?.get('grid-template-columns')).toBe('16px minmax(0, 1fr)')
  })

  it('drops the hover and fold transitions under the reduced-motion preference', () => {
    const reduced = mediaBody('prefers-reduced-motion: reduce')
    for (const selector of ['.card', '.back', '.sectionToggle', '.thumb']) {
      expect(declarationsIn(reduced, selector)?.get('transition')).toBe('none')
    }
  })
})
