/**
 * Validation of optional deployment-owned ultrawork guidance.
 *
 * @module @deepseek-ai/dsh-ultrawork-mode/config
 */

import type { UltraworkModeConfig } from './index.ts'

/**
 * Validate optional deployment-owned guidance. Without a config the bundled
 * directive stands alone; a supplied config must carry exactly one non-blank
 * string `section`. A missing, blank, non-string or unknown key fails at plugin
 * load rather than being ignored.
 *
 * @param config - raw plugin config, or `undefined` when none is configured.
 * @returns the validated config, or `undefined` when none was supplied.
 */
export function resolveConfig(config: UltraworkModeConfig | undefined): UltraworkModeConfig | undefined {
  if (config === undefined) return undefined
  const section = (config as Partial<UltraworkModeConfig>).section
  if (typeof section !== 'string') {
    throw new Error('UltraworkModeConfig needs a string `section`')
  }
  if (section.trim() === '') {
    throw new Error('UltraworkModeConfig needs a non-empty `section`')
  }
  const unknown = Object.keys(config).filter(key => key !== 'section')
  if (unknown.length > 0) {
    throw new Error(`UltraworkModeConfig has unknown key(s) ${unknown.join(', ')} — config is { section }`)
  }
  return { section }
}
