import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { LOADER_SMOKE_TEST_TIMEOUT_MS, runLoaderSmoke } from '@deepseek-ai/dsh-loader-smoke'
import { ULTRAWORK_DIRECTIVE } from '../src/directive.ts'

const binScript = fileURLToPath(new URL(
  '../../../test-support/loader-smoke/tests/fixtures/headless-driver.ts',
  import.meta.url,
))
const configPath = fileURLToPath(new URL('./fixtures/ultrawork.patch.yml', import.meta.url))
const repoTsconfig = fileURLToPath(new URL('../../../../tsconfig.json', import.meta.url))

async function jsonlFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const paths = await Promise.all(entries.map(async (entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return jsonlFiles(path)
    return entry.isFile() && entry.name.endsWith('.jsonl') ? [path] : []
  }))
  return paths.flat()
}

describe('ultrawork mode through the production headless profile', () => {
  it('loads the bundled directive into a real model request', async () => {
    let events: SessionEvent[] = []
    const { stdout, stderr } = await runLoaderSmoke({
      label: 'ultrawork-mode',
      tempDirPrefix: 'ultrawork-mode-e2e-',
      binScript,
      libBinScript: binScript,
      configPath,
      binArgs: [configPath, 'prove the ultrawork directive is assembled'],
      tsconfigPath: repoTsconfig,
      inspect: async (cwd) => {
        const logs = await jsonlFiles(join(cwd, '.sessions'))
        expect(logs).toHaveLength(1)
        const lines = (await readFile(logs[0] as string, 'utf8')).trimEnd().split('\n')
        events = lines.slice(1).map(line => JSON.parse(line) as SessionEvent)
      },
    })
    expect(stderr).toBe('')
    const result = JSON.parse(stdout.trimEnd().split('\n').at(-1) ?? '') as Record<string, unknown>
    expect(result).toMatchObject({ type: 'result' })
    expect(events.some(event => event.type === 'ultrawork/mode' && event.data.active)).toBe(true)
    const systemText = events.flatMap(event => event.type === 'system/message'
      ? event.data.message.content.flatMap(block => block.type === 'text' ? [block.text] : [])
      : []).join('\n')
    expect(systemText).toContain(ULTRAWORK_DIRECTIVE)
  }, LOADER_SMOKE_TEST_TIMEOUT_MS)
})
