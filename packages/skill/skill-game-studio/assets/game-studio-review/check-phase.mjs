import { parseArgs } from 'node:util'
import { checkCommittedGamePhase } from '../../lib/types/checks.js'

try {
  const { values } = parseArgs({ options: { base: { type: 'string' }, head: { type: 'string' } } })
  const base = values.base ?? process.env.DSH_SUPERAGENT_CHECK_BASE ?? ''
  const head = values.head ?? (process.env.DSH_SUPERAGENT_CHECK_HEAD || undefined)
  if (process.env.DSH_SUPERAGENT_CHECK_HEAD !== undefined && !head) throw new Error('The Ticket has no reviewed commit.')
  console.log(await checkCommittedGamePhase({ cwd: process.cwd(), base, ...(head ? { head } : {}) }))
} catch (error) {
  console.error('GAME_STUDIO_PHASE_BLOCKED ' + error.message)
  process.exitCode = 1
}
