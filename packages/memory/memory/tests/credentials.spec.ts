import { describe, expect, it } from 'vitest'
import { credentialCategories, maskCredentials } from '../src/credentials.ts'

const SECRETS: readonly (readonly [string, string])[] = [
  ['private-key', '-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEAtest\n-----END RSA PRIVATE KEY-----'],
  ['bearer', 'Authorization: Bearer abcdef1234567890'],
  ['prefixed-key', 'token sk-live-1234567890abcdef'],
  ['token', 'jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturevalue123'],
  ['key', 'value aB3dEf6hIj9kLm2nOp5qRs8tUv1wXy4z'],
  ['assignment', 'password = hunter22'],
]

describe('credential screening', () => {
  for (const [category, sample] of SECRETS) {
    it(`detects and masks ${category}`, () => {
      expect(credentialCategories(`note text ${sample} tail`)).toContain(category)
      const masked = maskCredentials(`note text ${sample} tail`)
      expect(masked).toContain('***')
      expect(masked).not.toContain(sample)
      expect(masked).toContain('note text ')
      expect(masked).toContain(' tail')
    })
  }

  it('recognizes zero-width and non-breaking obfuscation', () => {
    const zeroWidth = 'sk-live\u200b-1234567890abcdef'
    expect(credentialCategories(`x ${zeroWidth} y`)).toContain('prefixed-key')
    expect(maskCredentials(`x ${zeroWidth} y`)).toBe('x *** y')

    const nbsp = 'Bearer\u00a0abcdef1234567890'
    expect(credentialCategories(`x ${nbsp} y`)).toContain('bearer')
    expect(maskCredentials(`x ${nbsp} y`)).toBe('x *** y')
  })

  it('recognizes whitespace-obfuscated credentials', () => {
    const spaced = 'a p i _ k e y = s e c r e t 1 2 3 4'
    expect(credentialCategories(`x "${spaced}" y`)).toContain('whitespace-obfuscated')
    expect(maskCredentials(`x "${spaced}" y`)).toBe('x "***" y')
  })

  it('leaves ordinary prose, URLs, and commit hashes untouched', () => {
    const prose = 'Use tabs. Commit 0123456789abcdef0123456789abcdef01234567 is ordinary history.'
    expect(credentialCategories(prose)).toEqual([])
    expect(maskCredentials(prose)).toBe(prose)
  })

  it('maps matches after non-BMP characters to the correct original offsets', () => {
    const before = '😀🚀 note: '
    const secret = 'sk-live-1234567890abcdef'
    const after = ' trailing prose'
    expect(maskCredentials(`${before}${secret}${after}`)).toBe(`${before}***${after}`)

    const spaced = 'api_key = abcdef1234'
    expect(maskCredentials(`😀 ${spaced} tail`)).toBe('😀 *** tail')
  })
})
