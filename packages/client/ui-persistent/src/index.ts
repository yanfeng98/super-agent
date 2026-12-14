/**
 * Persistent-mode control plugin, node half. Pure UI plugin: the empty apply
 * exists so the plugin appears in the host cordis.yml / Loader; the browser
 * half ships via exports["./client"], discovered through the package.json
 * dsh.client declaration. Persistent behavior itself (the `/persistent`
 * command, the `persistent` projection unit, the policy and budget sections,
 * and the wait and completion actions) is owned by
 * `@deepseek-ai/dsh-persistent-mode`, composed independently on the host
 * roster.
 */

/** Host plugin body — no host-side behavior for this surface plugin. */
export function apply(): void {}
