import { parseArgs } from 'node:util'
import { checkCommittedGameRegistries } from '../../lib/types/checks.js'

try {
  const { values } = parseArgs({ options: { base: { type: 'string' }, head: { type: 'string' } } })
  const base = values.base ?? process.env.DSH_SUPERAGENT_CHECK_BASE ?? ''
  const head = values.head ?? process.env.DSH_SUPERAGENT_CHECK_HEAD
  console.log(await checkCommittedGameRegistries({ cwd: process.cwd(), base, ...(head !== undefined ? { head } : {}) }))
} catch (error) {
  console.error('GAME_STUDIO_REGISTRY_BLOCKED ' + error.message)
  process.exitCode = 1
}
