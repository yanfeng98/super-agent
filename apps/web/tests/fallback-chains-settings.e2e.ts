// Web e2e scenario: Models settings creates, renames, validates, persists, and
// deletes a named fallback chain through the real settings document while the
// live LLM runtime catalog reloads without a restart. Zero model calls.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { expect, it, vi } from 'vitest'
import { parseEntryYaml } from '@deepseek-ai/cordis-plugin-include'
import { launchWebScaffold, watchConsole } from './scaffold.ts'
import { openSettings } from './support.ts'

interface PatchRow {
  id?: string
  config?: {
    fallbackChains?: unknown
  }
}

it('creates, persists, renames, validates, and deletes a fallback chain', async () => {
  vi.stubEnv('OPENAI_API_KEY', 'models-settings-test-key')
  const scaffold = await launchWebScaffold({})
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'en-US' })
    const tripwire = watchConsole(page)
    const patchPath = join(scaffold.harnessHome, 'profiles', 'scaffold', 'cordis.patch.yml')
    const storedChains = (): unknown => {
      const rows = parseEntryYaml(readFileSync(patchPath, 'utf8')) as PatchRow[]
      return rows.find(row => row.id === 'llm')?.config?.fallbackChains
    }
    const openModels = async (): Promise<ReturnType<typeof page.getByRole>> => {
      await openSettings(page, 'en')
      const dialog = page.getByRole('dialog', { name: 'Settings' })
      await dialog.getByRole('button', { name: 'Models', exact: true }).click()
      await dialog.getByRole('heading', { name: 'Fallback chains' }).waitFor({ timeout: 10_000 })
      return dialog
    }

    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    let dialog = await openModels()
    await dialog.getByRole('button', { name: 'Add fallback chain' }).click()
    await dialog.getByLabel('Identifier', { exact: true }).fill('primary')
    await dialog.getByLabel('Name', { exact: true }).fill('Primary')
    const entryOne = dialog.getByRole('group', { name: 'Entry 1' })
    const entryTwo = dialog.getByRole('group', { name: 'Entry 2' })
    await entryOne.getByLabel('Provider', { exact: true }).selectOption('deepseek-official')
    await entryOne.getByLabel('Model', { exact: true }).selectOption('deepseek-v4-flash')
    await entryTwo.getByLabel('Provider', { exact: true }).selectOption('deepseek-official')
    await entryTwo.getByLabel('Model', { exact: true }).selectOption('deepseek-v4-flash-vision-exp')
    await dialog.getByLabel('Retry limit', { exact: true }).fill('1')
    await dialog.getByRole('button', { name: 'Apply' }).click()
    await dialog.getByText('Saved fallback chain Primary.').waitFor({ timeout: 10_000 })
    const created = [{
      id: 'primary',
      name: 'Primary',
      retryLimit: 1,
      entries: [
        { provider: 'deepseek-official', model: 'deepseek-v4-flash' },
        { provider: 'deepseek-official', model: 'deepseek-v4-flash-vision-exp' },
      ],
    }]
    await expect.poll(storedChains, { timeout: 10_000 }).toEqual(created)

    // A fresh page load validates and exposes the stored chain again.
    await page.reload({ waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    dialog = await openModels()
    await dialog.getByRole('button', { name: 'Edit fallback chain Primary' }).waitFor({ timeout: 10_000 })

    await dialog.getByRole('button', { name: 'Edit fallback chain Primary' }).click()
    const identifier = dialog.getByLabel('Identifier', { exact: true })
    expect(await identifier.inputValue()).toBe('primary')
    expect(await identifier.isEditable()).toBe(false)
    await dialog.getByLabel('Name', { exact: true }).fill('Renamed')
    await dialog.getByRole('button', { name: 'Apply' }).click()
    await dialog.getByText('Saved fallback chain Renamed.').waitFor({ timeout: 10_000 })
    await expect.poll(storedChains, { timeout: 10_000 }).toEqual([{ ...created[0], name: 'Renamed' }])

    await dialog.getByRole('button', { name: 'Edit fallback chain Renamed' }).click()
    await dialog.getByLabel('Name', { exact: true }).fill('')
    await dialog.getByLabel('Retry limit', { exact: true }).fill('-1')
    await dialog.getByRole('button', { name: 'Apply' }).click()
    await dialog.getByText('Enter a chain name.').waitFor({ timeout: 5_000 })
    await dialog.getByText('Enter a whole number of 0 or more.').waitFor({ timeout: 5_000 })
    expect(storedChains()).toEqual([{ ...created[0], name: 'Renamed' }])
    await dialog.getByRole('button', { name: 'Cancel' }).click()

    await dialog.getByRole('button', { name: 'Delete fallback chain Renamed' }).click()
    const deleteDialog = page.getByRole('dialog', { name: 'Delete fallback chain Renamed?' })
    await deleteDialog.getByRole('button', { name: 'Delete fallback chain Renamed' }).click()
    await dialog.getByText('No fallback chains configured yet.').waitFor({ timeout: 10_000 })
    await expect.poll(storedChains, { timeout: 10_000 }).toEqual([])
    expect(tripwire.warnings).toEqual([])
    expect(tripwire.pageErrors).toEqual([])
  } finally {
    vi.unstubAllEnvs()
    await browser.close()
    await scaffold.close()
  }
}, 120_000)
