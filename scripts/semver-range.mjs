/**
 * Minimal semver range evaluation for the pre-push hook, which must run before workspace
 * dependencies exist and therefore cannot import the `semver` package.
 *
 * Supports the operators this repository uses in `engines`: `^`, `~`, `>=`, `>`, `<=`, `<`, `=`,
 * bare versions, whitespace-separated comparator sets, and `||` alternatives. A prerelease version
 * satisfies a set only when one of its comparators names a prerelease.
 */

/**
 * Parse a version with one to three numeric components and an optional prerelease.
 * @param {string} text - Version text such as `24.22.3` or `v26.13.1-rc.1`.
 * @returns {{ major: number, minor: number, patch: number, minorSpecified: boolean, patchSpecified: boolean, prerelease: string | undefined } | undefined}
 *   Parsed version, or undefined when the text is not a version.
 */
function parseVersion(text) {
  const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?$/.exec(text.trim())
  if (match === null) return undefined
  return {
    major: Number(match[1]),
    minor: Number(match[2] ?? 0),
    patch: Number(match[3] ?? 0),
    minorSpecified: match[2] !== undefined,
    patchSpecified: match[3] !== undefined,
    prerelease: match[4],
  }
}

/**
 * Compare the numeric core of two versions.
 * @param {{ major: number, minor: number, patch: number }} left - Left version.
 * @param {{ major: number, minor: number, patch: number }} right - Right version.
 * @returns {number} Negative, zero, or positive as `left` sorts before, equal to, or after `right`.
 */
function compareVersions(left, right) {
  for (const key of ['major', 'minor', 'patch']) {
    if (left[key] !== right[key]) return left[key] < right[key] ? -1 : 1
  }
  return 0
}

/**
 * Compute the exclusive upper bound of a caret or tilde range.
 * @param {{ major: number, minor: number, patch: number, minorSpecified: boolean, patchSpecified: boolean }} version - Range base version.
 * @param {'caret' | 'tilde'} kind - Range operator.
 * @returns {{ major: number, minor: number, patch: number }} Exclusive upper bound.
 */
function upperBound(version, kind) {
  if (kind === 'tilde') {
    return version.minorSpecified
      ? { major: version.major, minor: version.minor + 1, patch: 0 }
      : { major: version.major + 1, minor: 0, patch: 0 }
  }
  if (version.major > 0) return { major: version.major + 1, minor: 0, patch: 0 }
  if (version.minorSpecified) {
    if (version.minor > 0) return { major: 0, minor: version.minor + 1, patch: 0 }
    if (version.patchSpecified) return { major: 0, minor: 0, patch: version.patch + 1 }
    return { major: 0, minor: 1, patch: 0 }
  }
  return { major: 1, minor: 0, patch: 0 }
}

/**
 * Test one parsed comparator against a version.
 * @param {{ major: number, minor: number, patch: number }} actual - Version to test.
 * @param {{ operator: string, version: { major: number, minor: number, patch: number } }} comparator - Parsed comparator.
 * @returns {boolean} Whether the version satisfies the comparator.
 */
function matchesComparator(actual, comparator) {
  const expected = comparator.version
  const comparison = compareVersions(actual, expected)
  switch (comparator.operator) {
    case '>=': return comparison >= 0
    case '>': return comparison > 0
    case '<=': return comparison <= 0
    case '<': return comparison < 0
    case '=': return comparison === 0
    case '^': return comparison >= 0 && compareVersions(actual, upperBound(expected, 'caret')) < 0
    case '~': return comparison >= 0 && compareVersions(actual, upperBound(expected, 'tilde')) < 0
    default: return false
  }
}

/**
 * Evaluate a semver range of `||`-separated comparator sets against a version.
 * @param {string} version - Version to test, such as the running Node.js version.
 * @param {string} range - Semver range, such as `^24.22.3 || >=26.13.1`.
 * @returns {boolean | undefined} Whether the version satisfies the range, or undefined when the
 *   range cannot be evaluated.
 */
export function satisfiesVersion(version, range) {
  const actual = parseVersion(version)
  if (actual === undefined) return undefined
  let evaluated = false
  for (const alternative of range.split('||')) {
    const comparators = alternative.trim().split(/\s+/).filter(Boolean)
    if (comparators.length === 0) continue
    let matches = true
    let setNamesPrerelease = false
    for (const text of comparators) {
      const operator = /^(>=|<=|>|<|=|\^|~)?\s*(.+)$/.exec(text)
      const expected = operator === null ? undefined : parseVersion(operator[2])
      if (operator === null || expected === undefined) return undefined
      evaluated = true
      if (expected.prerelease !== undefined) setNamesPrerelease = true
      if (!matchesComparator(actual, { operator: operator[1] ?? '=', version: expected })) matches = false
    }
    if (actual.prerelease !== undefined && !setNamesPrerelease) matches = false
    if (matches) return true
  }
  return evaluated ? false : undefined
}
