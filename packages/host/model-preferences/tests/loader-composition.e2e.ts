/**
 * REAL-composition tier: the model-preferences row booted through the shipped
 * headless Loader profile. Only the external OpenRouter listing is replaced
 * (a fixture behind the process `fetch`); settings, the catalog Remote and
 * the llm-pi-ai supplement seam are the production plugins.
 */

import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { LOADER_SMOKE_TEST_TIMEOUT_MS, runLoaderSmoke } from '@deepseek-ai/dsh-loader-smoke'

const driver = fileURLToPath(new URL('./fixtures/loader/driver.ts', import.meta.url))
const configPath = fileURLToPath(new URL('./fixtures/loader/model-preferences.patch.yml', import.meta.url))
const repoTsconfig = fileURLToPath(new URL('../../../../tsconfig.json', import.meta.url))

const UNLISTED = 'acme-labs/brand-new-model'
const LISTED = 'anthropic/claude-fable-5.1'

interface Observed {
  descriptor: { autoGenerate: boolean; value: unknown } | null
  catalog: { ids: string[]; stale: boolean; error: string | null }
  before: { unlisted: boolean; listed: boolean; count: number }
  after: { unlisted: boolean; listed: boolean; count: number }
  resolved: { id: string; name: string }
  hostGroup: { id: string; name: string }[] | null
  settingsAfter: unknown
  requests: string[]
}

it('serves the catalog, the defaulted namespace, and ticked-id supplements through the Loader', async () => {
  let observed!: Observed
  const { stderr } = await runLoaderSmoke({
    label: 'model-preferences loader composition',
    tempDirPrefix: 'model-preferences-e2e-',
    binScript: driver,
    libBinScript: driver,
    configPath,
    tsconfigPath: repoTsconfig,
    inspect: async (cwd) => {
      observed = JSON.parse(await readFile(join(cwd, 'observed.json'), 'utf8')) as Observed
    },
  })
  expect(stderr).not.toContain('UNHANDLED')

  // Namespace: served with its defaults, and no generated settings page.
  expect(observed.descriptor).toEqual({
    autoGenerate: false,
    value: { visible: [], groupBy: 'maker', tiers: { cheapMax: 2, balancedMax: 15 } },
  })

  // Catalog Remote: the normalized fixture listing, fetched once from OpenRouter only.
  expect(observed.catalog).toEqual({
    ids: [LISTED, 'deepseek/deepseek-chat-v3.1', 'meta-llama/llama-3.3-70b-instruct:free', 'openrouter/auto'],
    stale: false,
    error: null,
  })
  expect(observed.requests).toEqual(['https://openrouter.ai/api/v1/models'])

  // Supplements: an id outside pi-ai's installed catalog appears only once
  // ticked; a ticked id pi-ai already installs is not duplicated.
  expect(observed.before).toMatchObject({ unlisted: false, listed: true })
  expect(observed.after).toEqual({ unlisted: true, listed: true, count: observed.before.count + 1 })
  expect(observed.resolved).toEqual({ id: UNLISTED, name: 'Brand New' })
  expect(observed.settingsAfter).toMatchObject({
    visible: [{ id: LISTED, name: 'Claude Fable 5.1' }, { id: UNLISTED, name: 'Brand New' }],
  })

  // The Host ModelCatalog the picker reads lists both ticked ids under openrouter.
  expect(observed.hostGroup?.map(model => model.id).toSorted()).toEqual([UNLISTED, LISTED])
  expect(observed.hostGroup).toContainEqual({ id: UNLISTED, name: 'Brand New' })
}, LOADER_SMOKE_TEST_TIMEOUT_MS)
