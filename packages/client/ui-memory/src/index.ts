/**
 * Workspace Memory plugin, node half. Pure UI plugin: the empty apply makes
 * the package addressable in the host cordis.yml / Loader; the browser half
 * ships via exports["./client"] discovered through the package.json dsh.client
 * declaration.
 */

/** Host plugin body — no host-side behavior for this surface plugin. */
export function apply(): void {}
