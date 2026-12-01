import { describe, expect, it } from 'vitest'

import { satisfiesVersion } from './semver-range.mjs'

describe('satisfiesVersion', () => {
  it.each([
    ['24.22.3', '^24.22.3 || >=26.13.1', true],
    ['26.13.1', '^24.22.3 || >=26.13.1', true],
    ['25.0.0', '^24.22.3 || >=26.13.1', false],
    ['26.13.0', '^24.22.3 || >=26.13.1', false],
    ['24.22.2', '^24.22.3 || >=26.13.1', false],
    ['1.2.3', '^1.2.3', true],
    ['2.0.0', '^1.2.3', false],
    ['0.2.9', '^0.2.3', true],
    ['0.3.0', '^0.2.3', false],
    ['0.0.3', '^0.0.3', true],
    ['0.0.4', '^0.0.3', false],
    ['0.9.9', '^0', true],
    ['1.0.0', '^0', false],
    ['1.2.9', '~1.2.3', true],
    ['1.3.0', '~1.2.3', false],
    ['1.9.9', '~1', true],
    ['2.0.0', '~1', false],
    ['1.9.9', '>=1.0.0 <2.0.0', true],
    ['2.0.0', '>=1.0.0 <2.0.0', false],
    ['24.22.3', '=24.22.3', true],
    ['24.22.3', '>24.22.3', false],
    ['24.22.3', '<=24.22.3', true],
    ['24.22.3', '>=99.0.0', false],
    ['26.13.1-rc.1', '>=26.13.1', false],
    ['26.13.1-rc.1', '>=26.13.1-rc.1', true],
    ['v24.22.3', '^24.22.3', true],
    ['24.22', '>=24.22.0', true],
    ['24.22.3', '1.0.0 || ^24.22.3', true],
    ['24.22.3', 'nonsense', undefined],
    ['not-a-version', '>=1.0.0', undefined],
    ['24.22.3', '', undefined],
  ])('evaluates %s against %s as %s', (version, range, expected) => {
    expect(satisfiesVersion(version, range)).toBe(expected)
  })
})
