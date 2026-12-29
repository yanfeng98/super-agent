/**
 * Recorded differences between the SDK and Desktop standard model context. An entry with `debt` is an inconsistency
 * to fix; fixing it makes the entry stale, so the fix removes it. The entries also apply to the Team-on comparison.
 */
import type { ParityException } from './parity.ts'

const modelSelection = 'Desktop enables subagent model selection and discovery; SDK delegation inherits the caller model by default.'
const webSurface = 'Desktop tells the model about the Web GUI that serves it; the SDK has no graphical surface.'
const harnessSource = 'Desktop composes harness-dev-context to name the Harness checkout that serves its GUI; SDK embedders do not run the GUI.'
const primaryRuntime = 'Desktop always ships the primary runtime and selects it for the desktop profile; the SDK uses it only when the caller provides DSH_PRIMARY_RUNTIME or downloads it, and otherwise points the Office skills at the user Python.'
const presetRegistry = 'Desktop mounts each Session agent from an agent preset selected through the registry; the SDK composes its agent rows directly, so its base row stays disabled.'
const searchWarmup = 'The Web Host starts building the session search index in the background at startup; SDK processes start it at their first search, so short runs do no indexing work.'
const sdkTransport = 'The SDK serves JSON-RPC over stdio instead of a Web server; the rows contribute no model context.'

const nativeSurface = 'The fork mounts its native IM and MCP plugin rows in the Web/Desktop composition only; the SDK profile has no graphical or native plugin surface.'

const computerUse = 'Desktop enables native Computer Use by default on macOS and Windows. SDK profiles connect to it separately through cua-mcp.'
const nativeDesktop = process.platform === 'darwin' || process.platform === 'win32'
const computerUseTool: readonly ParityException[] = nativeDesktop
  ? [{ kind: 'tool', key: 'cua_run_code', side: 'desktop', reason: computerUse }]
  : []
const computerUseGuidance: readonly ParityException[] = nativeDesktop ? [
  { kind: 'section', key: 'computer-use:dsh-cua', side: 'desktop', reason: computerUse },
  { kind: 'skill', key: 'computer-use', side: 'desktop', reason: computerUse },
] : []
const computerUseBinding: readonly ParityException[] = nativeDesktop
  ? [{ kind: 'section', key: 'tools:sdk/cua', side: 'desktop', reason: computerUse }]
  : []

/** Every accepted difference; an entry that no longer matches an observed difference fails the comparison. */
export const parityExceptions: readonly ParityException[] = [
  ...computerUseTool,
  ...computerUseGuidance,
  { kind: 'tool', key: 'list_subagent_models', side: 'desktop', reason: modelSelection },
  { kind: 'schema', key: 'subagent:/parameters/properties/provider', reason: modelSelection },
  { kind: 'schema', key: 'subagent:/parameters/properties/model', reason: modelSelection },
  { kind: 'schema', key: 'subagent:/parameters/properties/reasoning_effort', reason: modelSelection },
  { kind: 'config', key: 'tool-subagent:/config/modelSelection', reason: modelSelection },
  { kind: 'config', key: 'tool-subagent:/config/modelDiscovery', reason: modelSelection },
  { kind: 'section', key: 'app:web-surface', side: 'desktop', reason: webSurface },
  { kind: 'section', key: 'runtime-context/app:web-surface', side: 'desktop', reason: webSurface },
  { kind: 'section', key: 'harness:source', side: 'desktop', reason: harnessSource },
  { kind: 'section', key: 'runtime-context/harness:source', side: 'desktop', reason: harnessSource },
  { kind: 'config', key: 'tool-cua', side: 'desktop',
    reason: 'Desktop opts its standard preset into native Computer use when enabled. The SDK profile has no preset.' },
  { kind: 'config', key: 'tool-plugin-manager:/disabled',
    reason: 'Desktop gates the tool on a profile-backed Host; the SDK always boots a profile, so both expose plugin_manager.' },
  { kind: 'config', key: 'tool-plugin-market', side: 'desktop',
    reason: 'The Desktop preset declares the plugin market tools switched off; the SDK profile omits the row, so neither side exposes the tools.' },
  { kind: 'config', key: 'workspace-dependencies:/disabled', reason: primaryRuntime },
  { kind: 'config', key: 'workspace-dependencies:/config/source', reason: primaryRuntime },
  { kind: 'config', key: 'workspace-dependencies:/config/root', reason: primaryRuntime },
  { kind: 'config', key: 'skill-office:/config/pythonEnvironment', reason: primaryRuntime },
  { kind: 'config', key: 'hmr:/disabled',
    reason: 'The SDK disables HMR so one stdio connection never observes its server or agent dependencies replaced; plugin_manager changes report restart-required instead of applied.' },
  { kind: 'config', key: 'session-title-llm:/disabled',
    reason: 'The SDK has no title surface and skips the separate title request; the request is outside the agent context.' },
  { kind: 'config', key: 'sdk-app-startup', side: 'sdk', reason: sdkTransport },
  { kind: 'config', key: 'sdk-jsonrpc-server', side: 'sdk', reason: sdkTransport },
  { kind: 'config', key: 'agent-preset-registry:/disabled', reason: presetRegistry },
  { kind: 'config', key: 'agent-preset-registry:/config', reason: presetRegistry },
  { kind: 'config', key: 'session-search-sqlite:/config/warmup', reason: searchWarmup },
  { kind: 'config', key: 'connection:/config', reason: 'Desktop passes the trusted hosts of its Web server to the client connection; the SDK has no browser transport.' },
  { kind: 'config', key: 'mcp-craft-anything', side: 'desktop', reason: nativeSurface },
  { kind: 'config', key: 'mcp-fast-anything', side: 'desktop', reason: nativeSurface },
  { kind: 'config', key: 'mcp-rea', side: 'desktop', reason: nativeSurface },
  { kind: 'config', key: 'mcp-rust-anything', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'dsh_im_group_file', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'dsh_im_group_history', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'dsh_im_return_file', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'list_mcp_resource_templates', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'list_mcp_resources', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__craft-anything__load_tools', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__fast-anything__fast_bench', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__fast-anything__fast_disable', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__fast-anything__fast_enable', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__fast-anything__fast_port', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__fast-anything__fast_report', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__fast-anything__fast_scan', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__fast-anything__fast_status', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__fast-anything__fast_verify', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__rea__load_tools', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__rust-anything__analyze', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__rust-anything__app_front_door', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__rust-anything__app_lift', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__rust-anything__app_record', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__rust-anything__app_replay', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__rust-anything__app_wire', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__rust-anything__bench', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__rust-anything__bridge', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__rust-anything__build', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__rust-anything__diff', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__rust-anything__disable', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__rust-anything__enable', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__rust-anything__fuzz', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__rust-anything__gate', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__rust-anything__go', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__rust-anything__map', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__rust-anything__package', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__rust-anything__profile', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__rust-anything__record', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__rust-anything__refresh', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__rust-anything__report', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'mcp__rust-anything__shadow', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'read_mcp_resource', side: 'desktop', reason: nativeSurface },
  { kind: 'section', key: 'mcp:craft-anything', side: 'desktop', reason: nativeSurface },
  { kind: 'section', key: 'mcp:craft-anything:tools', side: 'desktop', reason: nativeSurface },
  { kind: 'section', key: 'mcp:fast-anything', side: 'desktop', reason: nativeSurface },
  { kind: 'section', key: 'mcp:rea', side: 'desktop', reason: nativeSurface },
  { kind: 'section', key: 'mcp:rea:tools', side: 'desktop', reason: nativeSurface },
  { kind: 'section', key: 'mcp:rust-anything', side: 'desktop', reason: nativeSurface },
  { kind: 'section', key: 'runtime-context/dsh-im:group-history', side: 'desktop', reason: nativeSurface },
  { kind: 'section', key: 'runtime-context/dsh-im:return-file', side: 'desktop', reason: nativeSurface },
  { kind: 'section', key: 'runtime-context/dsh-im:source-guidance', side: 'desktop', reason: nativeSurface },
  { kind: 'skill', key: 'dsh-craft-anything', side: 'desktop', reason: nativeSurface },
  { kind: 'skill', key: 'dsh-fast-anything', side: 'desktop', reason: nativeSurface },
  { kind: 'skill', key: 'dsh-img2threejs', side: 'desktop', reason: nativeSurface },
  { kind: 'skill', key: 'dsh-rea', side: 'desktop', reason: nativeSurface },
  { kind: 'skill', key: 'dsh-rust-anything', side: 'desktop', reason: nativeSurface },
  { kind: 'skill', key: 'dsh-scene-laas', side: 'desktop', reason: nativeSurface },
  { kind: 'skill', key: 'dsh-threejs', side: 'desktop', reason: nativeSurface },
  { kind: 'section', key: 'mcp-resource-servers', reason: nativeSurface },
]

const graphicalContext: readonly ParityException[] = [
  { kind: 'section', key: 'app:web-surface', side: 'desktop', reason: webSurface },
  { kind: 'section', key: 'runtime-context/app:web-surface', side: 'desktop', reason: webSurface },
  { kind: 'section', key: 'harness:source', side: 'desktop', reason: harnessSource },
  { kind: 'section', key: 'runtime-context/harness:source', side: 'desktop', reason: harnessSource },
]

/**
 * Every accepted difference between an Agent of the `sdk-preset` profile and the Desktop Agent of the same agent
 * preset, by preset id. Both sides mount the same child rows, so only Host rows of one side can differ. A preset
 * whose persona is the complete system prompt renders no Host section. A preset the Web bundle declares needs an
 * entry here.
 */
// The fork mounts its native IM tools, native plugin skills and MCP rows in the
// Web/Desktop composition only. Each preset that exposes them records the same
// surfaces under `nativeSurface`; the preset whose persona is the complete
// prompt renders no Host section, so it records only the tool rows.
const localNativeTools: readonly ParityException[] = [
  { kind: 'tool', key: 'dsh_im_group_file', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'dsh_im_group_history', side: 'desktop', reason: nativeSurface },
  { kind: 'tool', key: 'dsh_im_return_file', side: 'desktop', reason: nativeSurface },
]
const localNativeSections: readonly ParityException[] = [
  { kind: 'section', key: 'runtime-context/dsh-im:group-history', side: 'desktop', reason: nativeSurface },
  { kind: 'section', key: 'runtime-context/dsh-im:return-file', side: 'desktop', reason: nativeSurface },
  { kind: 'section', key: 'runtime-context/dsh-im:source-guidance', side: 'desktop', reason: nativeSurface },
]
const localNativeSkills: readonly ParityException[] = [
  { kind: 'skill', key: 'dsh-craft-anything', side: 'desktop', reason: nativeSurface },
  { kind: 'skill', key: 'dsh-fast-anything', side: 'desktop', reason: nativeSurface },
  { kind: 'skill', key: 'dsh-img2threejs', side: 'desktop', reason: nativeSurface },
  { kind: 'skill', key: 'dsh-rea', side: 'desktop', reason: nativeSurface },
  { kind: 'skill', key: 'dsh-rust-anything', side: 'desktop', reason: nativeSurface },
  { kind: 'skill', key: 'dsh-scene-laas', side: 'desktop', reason: nativeSurface },
  { kind: 'skill', key: 'dsh-threejs', side: 'desktop', reason: nativeSurface },
]
const localNativeSurfaces = [...localNativeTools, ...localNativeSections, ...localNativeSkills]

export const presetParityExceptions: Readonly<Record<string, readonly ParityException[]>> = {
  standard: [...graphicalContext, ...localNativeSurfaces, ...computerUseTool, ...computerUseGuidance],
  chat: localNativeTools,
  // PTC exposes no native tool entries; its tools section lists them for the program.
  ptc: [...graphicalContext, ...localNativeSections, ...localNativeSkills,
    { kind: 'section', key: 'tools:sdk', reason: nativeSurface }, ...computerUseBinding, ...computerUseGuidance],
  minimal: localNativeTools,
  // The fork's own main-Session presets mount under the Web bundle only.
  'dsh-superagent-worker': [...graphicalContext, ...localNativeSurfaces, ...computerUseTool, ...computerUseGuidance],
  'dsh-superagent-router': [...graphicalContext, ...localNativeSurfaces, ...computerUseTool, ...computerUseGuidance],
}

const browserTransport = 'Desktop serves a browser client over its Web server; the row carries that transport, the client module roster, or the client runtime. The SDK serves JSON-RPC over stdio.'
const browserApi = 'The row serves the browser client: a Remote API, a GUI action, or a Session projection the GUI renders. The SDK protocol exposes none of them.'
const desktopOnly = 'Product telemetry and analytics of the desktop application; the row is switched off outside the desktop profile.'

/** Desktop Host rows that `sdk-preset` lacks, with the reason each has no counterpart. */
function desktopOnlyRows(reason: string, ids: readonly string[]): ParityException[] {
  return ids.map(key => ({ kind: 'config', key, side: 'desktop', reason }))
}

/**
 * Every accepted difference between the Host rows of the `sdk-preset` profile and the Desktop composition; the agent
 * preset child rows must be equal and take no exception. Desktop rows of browser UI plugins are not compared.
 */
export const presetConfigParityExceptions: readonly ParityException[] = [
  { kind: 'config', key: 'sdk-app-startup', side: 'sdk', reason: sdkTransport },
  { kind: 'config', key: 'sdk-jsonrpc-server', side: 'sdk', reason: sdkTransport },
  // The fork's native Web/Desktop plugin rows; the SDK profile has no graphical
  // or native plugin surface.
  ...desktopOnlyRows(nativeSurface, [
    'dsh-im', 'dsh-superagent', 'dsh-superagent-feishu', 'dsh-superagent-local', 'dsh-connect-workbuddy',
    'skill-craft-anything', 'skill-fast-anything', 'skill-rea', 'skill-rust-anything', 'skill-threejs',
  ]),
  ...desktopOnlyRows(browserTransport, [
    'web-startup', 'webserver', 'authentication-token', 'api-remotes', 'cordis-client-runner', 'client-hmr', 'modules',
    'script-realm', 'script-realm-iframe', 'locale', 'shortcuts', 'resources', 'input-trigger', 'client-commands', 'remote-connection',
  ]),
  ...desktopOnlyRows(browserApi, [
    'session-controller', 'job-controller', 'terminal-controller', 'workspace-files', 'settings-controller',
    'workspace-controller', 'directory-picker', 'plugin-inventory', 'open-in-app', 'shared-texture', 'session-log-download',
    'message-feedback', 'message-quotes', 'session-stats', 'session-turn-outline', 'workspace-changes', 'deepseek-chat-import',
    'deepseek-account-notifications',
  ]),
  { kind: 'config', key: 'device-hub', side: 'desktop',
    reason: 'Device Hub tracks browser logins and presence for the Web client. The SDK has no browser login.' },
  ...desktopOnlyRows(desktopOnly, ['desktop-product-telemetry', 'product-analytics']),
  { kind: 'config', key: 'web-runtime', side: 'desktop', reason: webSurface },
  { kind: 'config', key: 'harness-dev-context', side: 'desktop', reason: harnessSource },
  { kind: 'config', key: 'session-reference', side: 'desktop',
    reason: 'A Session reference enters a prompt through the Web composer; the SDK protocol carries text and image blocks only.' },
  { kind: 'config', key: 'mcp-account', side: 'desktop',
    reason: 'Starting an MCP OAuth authorization needs the Web server; the SDK connects OAuth servers only with a saved grant.' },
  { kind: 'config', key: 'session-title-llm:/disabled',
    reason: 'The SDK has no title surface and skips the separate title request, which would add a model call to each Session; the request is outside the agent context.' },
  { kind: 'config', key: 'connection:/config', reason: 'Desktop passes the trusted hosts of its Web server to the client connection; the SDK has no browser transport.' },
  { kind: 'config', key: 'workspace-dependencies:/disabled', reason: primaryRuntime },
  { kind: 'config', key: 'workspace-dependencies:/config/source', reason: primaryRuntime },
  { kind: 'config', key: 'workspace-dependencies:/config/root', reason: primaryRuntime },
  { kind: 'config', key: 'skill-office:/config/pythonEnvironment', reason: primaryRuntime },
  ...desktopOnlyRows(computerUse, ['ui-cua', 'cua-runtime']),
  { kind: 'config', key: 'session-search-sqlite:/config/warmup', reason: searchWarmup },
]
