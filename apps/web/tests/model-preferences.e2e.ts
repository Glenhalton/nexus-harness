// Web e2e scenario: Settings → Config → Model Preferences curates the chat
// model picker. The tab loads the OpenRouter listing (served from the Host
// package fixture through a stubbed in-process `fetch`, so no request leaves
// the machine), filters it by text, and ticks two models of different makers
// into the `model-preferences` settings document. The composer picker then
// shows Auto first (the Host default), the ticked models grouped by maker,
// narrows on search, switches to tier grouping that survives a reload, and
// drops a model the tab unticks — all without a model call: there is no
// replay fixture, so a stray stream would fail loud.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Browser, Page } from 'playwright'
import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import { launchWebScaffold, watchConsole, type WebScaffold } from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage, openSettings, saveFailureShot } from './support.ts'

/** Starts the shared Agent default on this scenario's own gateway route. */
const OVERLAY = fileURLToPath(new URL('./model-preferences.overlay.yml', import.meta.url))
/** The normalized-listing fixture the Host package's own specs use. */
const LISTING = readFileSync(fileURLToPath(new URL(
  '../../../packages/host/model-preferences/tests/fixtures/openrouter-models.json',
  import.meta.url,
)), 'utf8')
const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models'

const FABLE = { id: 'anthropic/claude-fable-5.1', name: 'Anthropic: Claude Fable 5.1' }
const V31 = { id: 'deepseek/deepseek-chat-v3.1', name: 'DeepSeek: DeepSeek V3.1' }

describe('web e2e: Model Preferences curate the composer model picker', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>
  const realFetch = globalThis.fetch
  const listingRequests: string[] = []

  /** The `model-preferences` value the Host currently serves. */
  const preferences = (): { visible: { id: string; name: string }[]; groupBy: string } => {
    const row = scaffold.ctx.settings.describe().find(descriptor => descriptor.ns === 'model-preferences')
    if (row === undefined) throw new Error('model-preferences is not served')
    return row.value as { visible: { id: string; name: string }[]; groupBy: string }
  }

  /** Open the Config section's Model Preferences tab in the Settings dialog. */
  const openModelPreferences = async () => {
    await openSettings(page, 'en')
    const dialog = page.getByRole('dialog', { name: 'Settings' })
    await dialog.waitFor({ timeout: 10_000 })
    await dialog.getByRole('button', { name: 'Config', exact: true }).click()
    const tab = dialog.getByRole('button', { name: /^Model Preferences/ })
    await tab.waitFor({ timeout: 10_000 })
    // The first tab opens by default; only toggle it when it is collapsed.
    if (await tab.getAttribute('aria-expanded') !== 'true') await tab.click()
    return dialog.getByRole('region', { name: /^Model Preferences/ })
  }

  /** Open the composer picker's model pane. */
  const openPicker = async () => {
    const trigger = page.getByRole('button', { name: /^Select model/ })
    await trigger.waitFor({ timeout: 15_000 })
    await trigger.click()
    await page.getByRole('menuitem', { name: /^Model/ }).click()
    const menu = page.getByRole('menu', { name: 'Model and reasoning effort' })
    await menu.getByRole('searchbox', { name: 'Search models' }).waitFor({ timeout: 10_000 })
    return menu
  }

  beforeAll(async () => {
    // The Host runs in this process: answer only the public listing from the
    // fixture and hand every other request (the scaffold's own login) through.
    globalThis.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url !== OPENROUTER_MODELS_URL) return realFetch(input, init)
      listingRequests.push(url)
      return Promise.resolve(new Response(LISTING, { headers: { 'content-type': 'application/json' } }))
    }
    scaffold = await launchWebScaffold({ extraOverlayPath: OVERLAY })
    // The default's gateway plus the openrouter route the ticks govern,
    // declared through the settings seam (the Models page has its own scenario).
    await scaffold.ctx.settings.update('llm-pi-ai', {
      providers: {
        'origin-gateway': {
          displayName: 'Origin Gateway',
          api: 'openai-completions',
          baseURL: 'https://gateway.origin.example/v1',
          models: [{ id: 'origin-large', name: 'Origin Large' }],
        },
        openrouter: {},
      },
    })
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    await connectFreshWorkspace(page, scaffold.workspaceCwd)
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
    globalThis.fetch = realFetch
  })

  it('loads the catalog table, filters it, and ticks two makers into the settings document', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-model-preferences-tick'))
    const tab = await openModelPreferences()
    await tab.getByText('No models picked yet', { exact: false }).waitFor({ timeout: 10_000 })
    await tab.getByRole('button', { name: 'Add models' }).click()

    // The table holds the normalized fixture: four usable entries.
    await tab.getByRole('table').waitFor({ timeout: 15_000 })
    await tab.getByText('4 of 4 models').waitFor({ timeout: 10_000 })
    expect(listingRequests).toEqual([OPENROUTER_MODELS_URL])

    const search = tab.getByRole('searchbox', { name: 'Search by name, ID, or maker' })
    await search.fill('deepseek')
    await tab.getByText('1 of 4 models').waitFor({ timeout: 10_000 })
    expect(await tab.getByRole('checkbox', { name: `Show ${FABLE.name} in the picker` }).count()).toBe(0)
    await tab.getByRole('checkbox', { name: `Show ${V31.name} in the picker` }).check()

    await search.fill('')
    await tab.getByText('4 of 4 models').waitFor({ timeout: 10_000 })
    await tab.getByRole('checkbox', { name: `Show ${FABLE.name} in the picker` }).check()

    // Both ticks land in the Host settings document, names stored for offline use.
    await expect.poll(() => preferences().visible.map(entry => entry.id).toSorted(), { timeout: 10_000 })
      .toEqual([FABLE.id, V31.id])
    await tab.getByRole('button', { name: `Remove ${V31.name}` }).waitFor({ timeout: 10_000 })
    await page.keyboard.press('Escape')
    await page.getByRole('dialog', { name: 'Settings' }).waitFor({ state: 'hidden', timeout: 10_000 })
    expect(tripwire.pageErrors).toEqual([])
  }, 90_000)

  it('shows Auto first, then the ticked models grouped by maker, and narrows on search', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-model-preferences-picker'))
    const menu = await openPicker()
    const radios = menu.getByRole('menuitemradio')
    await expect.poll(async () => (await radios.first().textContent()) ?? '', { timeout: 10_000 })
      .toMatch(/^Auto/)
    expect(await radios.first().textContent()).toContain('Origin Large')

    // Maker grouping is the default.
    expect(await menu.getByRole('button', { name: 'Maker', exact: true }).getAttribute('aria-pressed')).toBe('true')
    await menu.getByRole('group', { name: 'Anthropic', exact: true })
      .getByRole('menuitemradio', { name: /Claude Fable 5\.1/ }).waitFor({ timeout: 10_000 })
    await menu.getByRole('group', { name: 'DeepSeek', exact: true })
      .getByRole('menuitemradio', { name: /DeepSeek V3\.1/ }).waitFor({ timeout: 10_000 })
    // Only the curated OpenRouter models: the rest of the installed route stays out.
    expect(await menu.getByRole('menuitemradio', { name: /Llama 3\.3/ }).count()).toBe(0)

    await menu.getByRole('searchbox', { name: 'Search models' }).fill('fable')
    await expect.poll(() => menu.getByRole('menuitemradio', { name: /DeepSeek V3\.1/ }).count(), { timeout: 10_000 })
      .toBe(0)
    expect(await menu.getByRole('menuitemradio', { name: /Claude Fable 5\.1/ }).count()).toBe(1)
    await menu.getByRole('searchbox', { name: 'Search models' }).fill('')
    await menu.getByRole('menuitemradio', { name: /DeepSeek V3\.1/ }).waitFor({ timeout: 10_000 })
    expect(tripwire.pageErrors).toEqual([])
  }, 60_000)

  it('switches to tier grouping, which persists across a reload', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-model-preferences-tier'))
    const menu = page.getByRole('menu', { name: 'Model and reasoning effort' })
    await menu.getByRole('button', { name: 'Tier', exact: true }).click()
    // Output $/1M: Fable 50 → Most capable; DeepSeek V3.1 0.8 → Fast & cheap.
    await menu.getByRole('group', { name: 'Most capable', exact: true })
      .getByRole('menuitemradio', { name: /Claude Fable 5\.1/ }).waitFor({ timeout: 10_000 })
    await menu.getByRole('group', { name: 'Fast & cheap', exact: true })
      .getByRole('menuitemradio', { name: /DeepSeek V3\.1/ }).waitFor({ timeout: 10_000 })
    await expect.poll(() => preferences().groupBy, { timeout: 10_000 }).toBe('tier')

    await page.reload({ waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    const reopened = await openPicker()
    expect(await reopened.getByRole('button', { name: 'Tier', exact: true }).getAttribute('aria-pressed')).toBe('true')
    await reopened.getByRole('group', { name: 'Most capable', exact: true })
      .getByRole('menuitemradio', { name: /Claude Fable 5\.1/ }).waitFor({ timeout: 10_000 })
    await page.keyboard.press('Escape')
    expect(tripwire.pageErrors).toEqual([])
  }, 90_000)

  it('drops a model from the picker once the tab unticks it', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-model-preferences-untick'))
    const tab = await openModelPreferences()
    await tab.getByRole('button', { name: `Remove ${V31.name}` }).click()
    await expect.poll(() => preferences().visible.map(entry => entry.id), { timeout: 10_000 }).toEqual([FABLE.id])
    await page.keyboard.press('Escape')
    await page.getByRole('dialog', { name: 'Settings' }).waitFor({ state: 'hidden', timeout: 10_000 })

    const menu = await openPicker()
    await menu.getByRole('menuitemradio', { name: /Claude Fable 5\.1/ }).waitFor({ timeout: 10_000 })
    expect(await menu.getByRole('menuitemradio', { name: /DeepSeek V3\.1/ }).count()).toBe(0)
    expect(tripwire.pageErrors).toEqual([])
  }, 60_000)
})
