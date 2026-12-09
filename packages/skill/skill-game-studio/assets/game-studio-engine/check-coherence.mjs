import { parseArgs } from 'node:util'
import { checkCommittedEngineCoherence } from '../../lib/types/checks.js'

try {
  const { values } = parseArgs({ options: {
    head: { type: 'boolean' }, platform: { type: 'string' }, 'require-match': { type: 'string', multiple: true },
  } })
  if (!values.head) throw new Error('Use --head to inspect the reviewed game commit.')
  const platform = values.platform ?? (process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'macos' : 'linux')
  if (!['windows', 'macos', 'linux'].includes(platform)) throw new Error('Choose linux, windows or macos.')
  const head = process.env.DSH_SUPERAGENT_CHECK_HEAD
  console.log(await checkCommittedEngineCoherence({
    cwd: process.cwd(), platform, ...(head !== undefined ? { head } : {}), requireMatch: values['require-match'],
  }))
} catch (error) {
  console.error('GAME_STUDIO_COHERENCE_FAILED ' + error.message)
  process.exitCode = 1
}
