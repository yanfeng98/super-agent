/**
 * WSL: a versioned Windows install must be corrected to the Electron binary.
 *
 * The launcher at the install root is a .NET stub on 5.12.x, so starting it with
 * `ELECTRON_RUN_AS_NODE` never yields the at-rest key and every encrypted
 * credential reads as "signed out". Windows discovery already corrects the stub
 * (#355); WSL discovery hands back POSIX `/mnt/c/...` paths and skipped the
 * correction because the platform is `linux`, which is the case this pins.
 *
 * A fake WSL host supplies the drive mount, so the case does not depend on the
 * machine running the suite having WorkBuddy installed under a real `/mnt`.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { correctVersionedExecutable } from '../src/at-rest.ts'
import { createWslHostEnvironment, nativeHostEnvironment } from '../src/host-environment.ts'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

/** A Windows install layout exposed through a WSL drive mount. */
function wslInstall(options: { stub: boolean }): {
  host: ReturnType<typeof createWslHostEnvironment>
  executable: string
  electron: string
} {
  const root = mkdtempSync(join(tmpdir(), 'wb-wsl-versioned-'))
  roots.push(root)
  const mount = join(root, 'mnt-c')
  const install = join(mount, 'Program Files', 'WorkBuddy')
  const electron = join(install, 'versions', '5.12.3', 'WorkBuddy-app.exe')
  mkdirSync(join(install, 'versions', '5.12.3'), { recursive: true })
  writeFileSync(electron, '')
  if (options.stub) {
    writeFileSync(join(install, 'WorkBuddy.exe'), '')
    writeFileSync(join(install, 'activation.record'), 'header\nkey\nnoise\n5.12.3\n')
  } else {
    mkdirSync(join(install, 'resources'), { recursive: true })
    writeFileSync(join(install, 'resources', 'app.asar'), '')
    writeFileSync(join(install, 'WorkBuddy-app.exe'), '')
  }
  const host = createWslHostEnvironment({
    env: { WSL_DISTRO_NAME: 'Ubuntu' },
    driveMounts: [{ drive: 'C', mount }],
    userHomes: [],
  })
  return { host, executable: join(install, options.stub ? 'WorkBuddy.exe' : 'WorkBuddy-app.exe'), electron }
}

describe('correctVersionedExecutable on WSL', () => {
  it('replaces the .NET launcher stub with the versioned Electron binary', () => {
    const { host, executable, electron } = wslInstall({ stub: true })
    expect(correctVersionedExecutable('linux', executable, host)).toBe(electron)
  })

  it('keeps a real Electron binary as it is', () => {
    const { host, executable } = wslInstall({ stub: false })
    expect(correctVersionedExecutable('linux', executable, host)).toBe(executable)
  })

  it('leaves a native Linux path untouched', () => {
    const { executable } = wslInstall({ stub: true })
    expect(correctVersionedExecutable('linux', executable, nativeHostEnvironment())).toBe(executable)
  })
})
