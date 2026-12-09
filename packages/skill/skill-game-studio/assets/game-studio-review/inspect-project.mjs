/** Read Game Studio artifact observations from the current game directory. */
import { constants } from 'node:fs'
import { open, readdir, realpath } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { committedArtifacts } from './committed-artifacts.mjs'
import { formatArtifacts, scanArtifacts } from './artifact-scan.mjs'

const decoder = new TextDecoder('utf-8', { fatal: true })

async function workingTree() {
  const cwd = await realpath(process.cwd())
  async function canonical(path) {
    const location = join(cwd, path)
    const resolved = await realpath(location)
    if (resolve(location) !== resolve(resolved)) throw new Error('Linked artifact path.')
    return location
  }
  return {
    async entries(path) {
      const location = await canonical(path)
      const rows = await readdir(location, { withFileTypes: true })
      return rows.map(item => ({
        name: item.name,
        type: item.isFile() ? 'file' : item.isDirectory() ? 'directory' : 'other',
      }))
    },
    async text(path, maxBytes) {
      const file = await open(await canonical(path), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
      try {
        const info = await file.stat()
        if (!info.isFile() || info.size > maxBytes) throw new Error('Artifact exceeds the read budget.')
        const bytes = Buffer.alloc(maxBytes + 1)
        let offset = 0
        while (offset <= maxBytes) {
          const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset)
          if (!bytesRead) return decoder.decode(bytes.subarray(0, offset))
          offset += bytesRead
        }
        throw new Error('Artifact exceeds the read budget.')
      } finally {
        await file.close()
      }
    },
  }
}

async function main() {
  const { values } = parseArgs({ options: {
    phase: { type: 'string' }, path: { type: 'string' }, head: { type: 'boolean' },
    json: { type: 'boolean' }, require: { type: 'string', multiple: true }, help: { type: 'boolean' },
  } })
  if (values.help) {
    console.log('Usage: node inspect-project.mjs [--phase ID | --path minimal] [--head] [--json] [--require ROUTE:STEP]...')
    return 0
  }
  const report = await scanArtifacts(values.head ? committedArtifacts('HEAD') : await workingTree(), values)
  const required = (values.require ?? []).map(key => {
    const row = report.rows.find(candidate => candidate.key === key)
    if (!row) throw new Error(`Unknown artifact "${key}" in the selected routes.`)
    return row
  })
  console.log(values.json ? JSON.stringify(report, null, 2) : formatArtifacts(report))
  for (const row of required) {
    if (row.status !== 'PRESENT') console.error(`Required artifact ${row.key}: ${row.status}.`)
  }
  return required.some(row => row.status !== 'PRESENT') ? 1 : 0
}

try {
  process.exitCode = await main()
} catch (error) {
  console.error(error.message)
  process.exitCode = 2
}
