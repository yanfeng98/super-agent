/** Verify the portable Game Studio check against git's stored bytes. */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const checker = fileURLToPath(new URL('../assets/game-studio-verify/check-assets.mjs', import.meta.url))
const asset = 'assets/data/role stats.json'

it('validates the index for commits and the committed tree for review in an isolated repository', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'game-studio-asset-check-'))
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Studio Test', '-c', 'user.email=studio@example.test', ...args],
    { cwd: directory, stdio: ['ignore', 'pipe', 'pipe'] })
  const check = (mode: '--staged' | '--head') => spawnSync(process.execPath, [checker, mode], { cwd: directory, encoding: 'utf8' })
  try {
    git('init', '-q')
    await mkdir(join(directory, 'assets/data'), { recursive: true })
    await mkdir(join(directory, 'Assets/Game/Data'), { recursive: true })
    await writeFile(join(directory, asset), '{')
    await writeFile(join(directory, 'Assets/Game/Data/UnityData.JSON'), '{"valid":true}')
    await writeFile(join(directory, 'assets/ignored.json'), 'malformed and outside the data folders')
    git('add', '--', '.')
    await writeFile(join(directory, asset), '\uFEFF{"valid":true}')

    const rejectedStage = check('--staged')
    expect(rejectedStage.status).toBe(1)
    expect(rejectedStage.stderr).toContain('"assets/data/role stats.json" is not valid UTF-8 JSON')
    git('commit', '-qm', 'Fixture commits malformed staged data')
    expect(check('--head').status).toBe(1)

    git('add', '--', asset)
    expect(check('--staged')).toMatchObject({ status: 0, stdout: 'Game Studio: checked 1 data assets in the Git index.\n' })
    git('commit', '-qm', 'Fix game data')
    await writeFile(join(directory, asset), '{')
    expect(check('--head')).toMatchObject({ status: 0, stdout: 'Game Studio: checked 2 data assets in HEAD.\n' })
    git('rm', '-f', '--', asset)
    expect(check('--staged')).toMatchObject({ status: 0, stdout: 'Game Studio: checked 0 data assets in the Git index.\n' })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

it('limits checks to the selected game directory in a shared repository', async () => {
  const root = await mkdtemp(join(tmpdir(), 'game-studio-two-games-'))
  const games = ['game one', 'game two'].map(name => join(root, name))
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Studio Test', '-c', 'user.email=studio@example.test', ...args],
    { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] })
  const check = (directory: string, mode: '--staged' | '--head') =>
    spawnSync(process.execPath, [checker, mode], { cwd: directory, encoding: 'utf8' })
  try {
    git('init', '-q')
    for (const [index, directory] of games.entries()) {
      await mkdir(join(directory, 'assets/data'), { recursive: true })
      await writeFile(join(directory, asset), index === 0 ? '{}' : '{')
    }
    git('add', '--', '.')
    expect(check(games[0]!, '--staged').status).toBe(0)
    expect(check(games[1]!, '--staged').status).toBe(1)
    git('commit', '-qm', 'Separate game fixtures')
    expect(check(games[0]!, '--head').status).toBe(0)
    expect(check(games[1]!, '--head').status).toBe(1)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
