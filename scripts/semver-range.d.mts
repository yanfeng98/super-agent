/** Minimal semver range evaluation for the pre-push hook. */

/**
 * Evaluate a semver range of `||`-separated comparator sets against a version.
 * @param version - Version to test, such as the running Node.js version.
 * @param range - Semver range, such as `^24.22.3 || >=26.13.1`.
 * @returns Whether the version satisfies the range, or undefined when the range cannot be evaluated.
 */
export function satisfiesVersion(version: string, range: string): boolean | undefined
