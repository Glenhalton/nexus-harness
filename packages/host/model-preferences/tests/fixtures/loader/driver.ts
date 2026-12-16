#!/usr/bin/env node
/**
 * Test driver: boot the headless Loader composition with the
 * model-preferences row, serve the OpenRouter listing from the package
 * fixture through a stubbed process `fetch`, tick models through a live
 * Loader entry update, and write what the Host observed to `./observed.json`.
 */

import { readFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { resolveConfigPath } from '@deepseek-ai/dsh-app-boot'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-settings'
import type {} from '@deepseek-ai/dsh-config-editor'
import type ModelPreferencesService from '@deepseek-ai/dsh-host-model-preferences'
import { buildModelCatalog } from '../../../../../api/session-controller/src/catalog.ts'
import { bootProductionProfile } from '../../../../../test-support/loader-smoke/tests/fixtures/production-profile.ts'

const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models'
const LISTING = readFileSync(new URL('../openrouter-models.json', import.meta.url), 'utf8')
const UNLISTED = 'acme-labs/brand-new-model'
const LISTED = 'anthropic/claude-fable-5.1'

const configPath = process.argv[2]
if (configPath === undefined) throw new Error('model-preferences driver requires a config path')

// The only external service: answer the public listing from the fixture and
// refuse every other request, so the composition can never reach the network.
const requests: string[] = []
globalThis.fetch = (input: string | URL | Request) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  requests.push(url)
  return url === OPENROUTER_MODELS_URL
    ? Promise.resolve(new Response(LISTING, { headers: { 'content-type': 'application/json' } }))
    : Promise.reject(new Error(`model-preferences driver: unexpected fetch ${url}`))
}

async function until<T>(read: () => Promise<T> | T, done: (value: T) => boolean, label: string): Promise<T> {
  const deadline = Date.now() + 15_000
  for (;;) {
    const value = await read()
    if (done(value)) return value
    if (Date.now() > deadline) throw new Error(`model-preferences driver: timed out waiting for ${label}`)
    await new Promise(resolve => setTimeout(resolve, 50))
  }
}

async function openRouterIds(ctx: Context): Promise<string[]> {
  return (await ctx.llm.listModels('openrouter')).map(model => model.id)
}

const ctx = await bootProductionProfile({
  binName: 'model-preferences-e2e',
  profile: 'headless',
  overlayPaths: [resolveConfigPath(configPath, undefined)],
})
try {
  const descriptor = ctx.settings.describe().find(row => row.ns === 'model-preferences')
  const service = ctx.get('modelPreferences') as ModelPreferencesService | undefined
  if (service === undefined) throw new Error('model-preferences did not activate')
  const catalog = await service.catalog()
  const before = await openRouterIds(ctx)

  // The overlay owns this row, so the settings editor refuses it; tick through
  // the same live Loader entry update a settings write ends in.
  const entry = ctx.configEditor.entries().find(row => row.options.id === 'model-preferences')
  if (entry === undefined) throw new Error('model-preferences has no Loader entry')
  await entry.update({ config: {
    ...entry.options.config as object,
    visible: [{ id: LISTED, name: 'Claude Fable 5.1' }, { id: UNLISTED, name: 'Brand New' }],
  } })
  const after = await until(() => openRouterIds(ctx), ids => ids.includes(UNLISTED), 'the ticked ids to reach llm-pi-ai')
  const resolved = await ctx.llm.resolveModelInfo('openrouter', UNLISTED)
  const hostCatalog = await buildModelCatalog(ctx, { provider: 'openrouter', model: LISTED })

  await writeFile('./observed.json', JSON.stringify({
    descriptor: descriptor === undefined ? null : { autoGenerate: descriptor.autoGenerate, value: descriptor.value },
    catalog: { ids: catalog.models.map(model => model.id), stale: catalog.stale, error: catalog.error },
    before: { unlisted: before.includes(UNLISTED), listed: before.includes(LISTED), count: before.length },
    after: { unlisted: after.includes(UNLISTED), listed: after.includes(LISTED), count: after.length },
    resolved: { id: resolved.id, name: resolved.name },
    hostGroup: hostCatalog.groups.find(group => group.id === 'openrouter')?.models
      .filter(model => model.id === LISTED || model.id === UNLISTED)
      .map(model => ({ id: model.id, name: model.name })) ?? null,
    settingsAfter: ctx.settings.describe().find(row => row.ns === 'model-preferences')?.value ?? null,
    requests,
  }))
} finally {
  await ctx.fiber.dispose()
}
