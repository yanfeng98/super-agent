/**
 * The vendored WorkBuddy connector is mounted by the shipped base and Web bundles, not by the profile. Its visible entry
 * is the Settings WorkBuddy section; the composition row stays switchable through plugin management: turning it off
 * unloads both providers and the browser entry, and turning it on restores them.
 */

import { readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { FiberState } from '@deepseek-ai/cordis'
import { readProfileManifest } from '@deepseek-ai/dsh-app-boot'
import { expect, it } from 'vitest'
import { withDefaultWeb, webGet } from './default-web-process.ts'
import { WORKBUDDY_PROVIDERS, WORKBUDDY_ROW_ID } from './runtime-roster.ts'

const PROVIDERS = [...WORKBUDDY_PROVIDERS].sort()

it('mounts the WorkBuddy connector from the shipped Web bundles and switches its management row off and on', async (test) => {
  // The profile predates this plugin: it lists only the shipped base and Web bundles and names no connector.
  const prepareProfile = async (root: string): Promise<void> => {
    const profileDir = join(root, 'home', 'profiles', 'web')
    await mkdir(profileDir, { recursive: true })
    await writeFile(join(profileDir, 'package.json'), JSON.stringify({
      name: 'dsh-profile-web',
      private: true,
      dependencies: {},
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } },
    }, undefined, 2) + '\n')
    await writeFile(join(profileDir, 'cordis.patch.yml'), '[]\n')
  }
  await withDefaultWeb(test, async ({ root, url, request }) => {
    const profileDir = join(root, 'home', 'profiles', 'web')
    const profile = readProfileManifest('workbuddy-mount', profileDir)
    // The existing profile still selects only the shipped layers; the plugin arrives inside the Web bundle.
    expect(profile.dsh?.profile?.bundles).toEqual(['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'])
    expect(profile.dependencies ?? {}).not.toHaveProperty(WORKBUDDY_ROW_ID)
    expect(readFileSync(join(profileDir, 'cordis.patch.yml'), 'utf8')).not.toContain(WORKBUDDY_ROW_ID)

    const mounted = (await request('workbuddy')).workbuddy
    expect(mounted).toBeDefined()
    expect(mounted!.entry).toMatchObject({ name: WORKBUDDY_ROW_ID, state: FiberState.ACTIVE })
    expect(mounted!.providers).toEqual(PROVIDERS)
    expect(mounted!.client?.id).toBe(WORKBUDDY_ROW_ID)
    // The plugin management row the Plugins page's inventory lists: switchable, with the package's title, description and icon.
    expect(mounted!.row).toMatchObject({
      entryId: mounted!.entry!.id,
      moduleName: WORKBUDDY_ROW_ID,
      enabled: true,
      fiberPhase: 'active',
      patchId: WORKBUDDY_ROW_ID,
    })
    expect(mounted!.row?.readOnlyReason).toBeUndefined()
    expect(mounted!.row?.title).toBeTruthy()
    expect(mounted!.row?.description).toBeTruthy()
    expect(mounted!.row?.icon).toMatch(/^data:image\/png;base64,/)

    // The browser roster serves the client bundle under the module id the Loader row and the banner share.
    const auth = await webGet(url, test.signal)
    const cookie = auth.headers['set-cookie']?.[0]?.split(';', 1)[0]
    expect(cookie).toBeDefined()
    const bundle = await webGet(new URL(mounted!.client!.url, url), test.signal, { cookie: cookie! })
    expect(bundle.status).toBe(200)
    expect(bundle.text).toMatch(/window\.__ModuleLoader__\.load\(\{\s*id:\s*"dsh-connect-workbuddy"/)

    // Off: the management switch the plugin manager exposes unloads the plugin and both provider routes.
    await request('workbuddy-off')
    await expect.poll(async () => (await request('workbuddy')).workbuddy, { timeout: 30_000 }).toMatchObject({
      providers: [],
      row: { enabled: false, fiberPhase: null },
    })
    const off = (await request('workbuddy')).workbuddy!
    expect(off.entry?.state).not.toBe(FiberState.ACTIVE)
    expect(off.client).toBeUndefined()
    // The switch records the departure in the profile patch; the bundle still declares the row.
    expect(readFileSync(join(profileDir, 'cordis.patch.yml'), 'utf8')).toContain(WORKBUDDY_ROW_ID)

    // On: the row restores the plugin, its providers, and its browser entry.
    await request('workbuddy-on')
    await expect.poll(async () => (await request('workbuddy')).workbuddy, { timeout: 30_000 }).toMatchObject({
      providers: PROVIDERS,
      row: { enabled: true, fiberPhase: 'active' },
    })
    const restored = (await request('workbuddy')).workbuddy!
    expect(restored.entry?.state).toBe(FiberState.ACTIVE)
    expect(restored.client?.id).toBe(WORKBUDDY_ROW_ID)
  }, { prepare: prepareProfile })
})

it('loads the connector in a Web profile the first start creates from the shipped template', async (test) => {
  await withDefaultWeb(test, async ({ root, request }) => {
    const profile = readProfileManifest('workbuddy-fresh', join(root, 'home', 'profiles', 'web'))
    expect(profile.dsh?.profile?.bundles).toEqual(['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'])
    const mounted = (await request('workbuddy')).workbuddy
    expect(mounted?.entry).toMatchObject({ name: WORKBUDDY_ROW_ID, state: FiberState.ACTIVE })
    expect(mounted?.providers).toEqual(PROVIDERS)
    expect(mounted?.client?.id).toBe(WORKBUDDY_ROW_ID)
  })
})
