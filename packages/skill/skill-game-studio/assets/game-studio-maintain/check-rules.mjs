/** Fail a review when a mechanically checkable Studio rule is violated in the reviewed commit. */
import { parseArgs } from 'node:util'
import { committedArtifacts } from '../game-studio-review/committed-artifacts.mjs'
import { inspectGameRules } from '../../lib/types/checks.js'

try {
  const { values } = parseArgs({ options: { head: { type: 'boolean' } } })
  const revision = process.env.DSH_SUPERAGENT_CHECK_HEAD
    ?? (values.head ? 'HEAD' : undefined)
  if (revision === undefined) throw new Error('Use --head to inspect the reviewed game commit.')
  const findings = await inspectGameRules(committedArtifacts(revision))
  if (findings.length === 0) {
    console.log('GAME_STUDIO_RULES_OK')
  } else {
    for (const finding of findings) {
      console.error(`${finding.rule} ${finding.path}${finding.line === undefined ? '' : `:${finding.line}`} — ${finding.detail}`)
    }
    throw new Error(`${findings.length} rule finding(s)`)
  }
} catch (error) {
  console.error('GAME_STUDIO_RULES_BLOCKED ' + error.message)
  process.exitCode = 1
}
