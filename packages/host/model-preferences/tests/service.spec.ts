import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { remoteMethods } from '@deepseek-ai/dsh-typert-protocol'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import * as LlmPiAi from '@deepseek-ai/dsh-llm-pi-ai'
import type { PiAiModelSupplements } from '@deepseek-ai/dsh-llm-pi-ai'
import { liveConfig } from '../../../settings/settings/tests/live-config.ts'
import ModelPreferencesService, { supplementOf } from '../src/index.ts'

const FIXTURE = readFileSync(join(import.meta.dirname, 'fixtures', 'openrouter-models.json'), 'utf8')
const UNLISTED = 'acme-labs/brand-new-model'

const contexts: Context[] = []
const homes: string[] = []
afterEach(async () => {
  vi.unstubAllGlobals()
  for (const ctx of contexts.splice(0).reverse()) await ctx.fiber.dispose()
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true })
})

async function boot(initial: object = {}) {
  const ctx = new Context()
  contexts.push(ctx)
  const live = await liveConfig(ctx, ModelPreferencesService, initial)
  const service = live.fiber.ctx.get('modelPreferences') as ModelPreferencesService
  return { ctx, live, service }
}

function supplier(ctx: Context): PiAiModelSupplements {
  return ctx.get(LlmPiAi.PI_AI_MODEL_SUPPLEMENTS_SERVICE) as PiAiModelSupplements
}

describe('ModelPreferencesService', () => {
  it('exposes the catalog and refresh as direct Remote methods', async () => {
    const { service } = await boot()
    expect(remoteMethods(service)).toEqual([
      { method: 'catalog', invocation: { kind: 'direct' } },
      { method: 'refreshCatalog', invocation: { kind: 'direct' } },
    ])
  })

  it('serves the OpenRouter listing through the Remote methods, offline-tolerant', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response(FIXTURE))
      .mockRejectedValue(new Error('offline'))
    vi.stubGlobal('fetch', fetch)
    const { service } = await boot()
    const first = await service.catalog()
    expect(first.models.map(model => model.id)).toContain('anthropic/claude-fable-5.1')
    expect(first.error).toBeNull()
    // Fresh: no second request.
    await service.catalog()
    expect(fetch).toHaveBeenCalledTimes(1)
    const retried = await service.refreshCatalog()
    expect(retried).toMatchObject({ stale: true, error: 'offline' })
    expect(retried.models).toHaveLength(first.models.length)
  })

  it('resolves default preferences and follows live edits without a reload', async () => {
    const { ctx, live, service } = await boot()
    expect(service.supplements().size).toBe(0)
    const before = supplier(ctx).snapshot()
    expect(supplier(ctx).snapshot()).toBe(before)

    await live.update({ visible: [{ id: UNLISTED, name: 'Brand New' }], groupBy: 'tier' })
    const after = supplier(ctx).snapshot()
    expect(after).not.toBe(before)
    expect(after.get('openrouter')).toEqual([{ id: UNLISTED, name: 'Brand New' }])
    // Identity holds while nothing changes, so llm-pi-ai keeps its snapshot.
    expect(supplier(ctx).snapshot()).toBe(after)
  })

  it('lets the openrouter route serve a ticked id outside the installed pi-ai catalog', async () => {
    const { ctx, live } = await boot()
    await ctx.plugin(LlmRuntime)
    await ctx.plugin(LlmPiAi, { providers: { openrouter: {} } })
    await expect(ctx.llm.resolveModelInfo('openrouter', UNLISTED)).rejects.toMatchObject({ code: 'UNKNOWN_MODEL' })
    await live.update({ visible: [{ id: UNLISTED, name: 'Brand New' }] })
    await expect(ctx.llm.resolveModelInfo('openrouter', UNLISTED))
      .resolves.toMatchObject({ id: UNLISTED, name: 'Brand New' })
  })

  it('keeps serving an unticked id a chat may still select', async () => {
    const { ctx, live, service } = await boot()
    await ctx.plugin(LlmRuntime)
    await ctx.plugin(LlmPiAi, { providers: { openrouter: {} } })
    await live.update({ visible: [{ id: UNLISTED, name: 'Brand New' }] })
    // Untick before any request reads the supplements: the tick was still retained.
    await live.update({ visible: [] })
    await expect(ctx.llm.resolveModelInfo('openrouter', UNLISTED))
      .resolves.toMatchObject({ id: UNLISTED, name: 'Brand New' })
    expect(service.supplements().get('openrouter')).toEqual([{ id: UNLISTED, name: 'Brand New' }])
  })

  it('lists current ticks before retained ids, without duplicates', async () => {
    const { live, service } = await boot()
    await live.update({ visible: [{ id: 'a/one', name: 'One' }, { id: UNLISTED, name: 'Brand New' }] })
    await live.update({ visible: [{ id: 'b/two', name: 'Two' }, { id: 'a/one', name: 'One' }] })
    expect(service.supplements().get('openrouter')?.map(entry => entry.id)).toEqual(['b/two', 'a/one', UNLISTED])
  })

  it('prunes an unticked id once a fresh listing no longer publishes it', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(FIXTURE)))
    const { live, service } = await boot()
    const listed = 'deepseek/deepseek-chat-v3.1'
    await live.update({ visible: [{ id: UNLISTED, name: 'Brand New' }, { id: listed, name: 'Chat' }] })
    await live.update({ visible: [] })
    expect(service.supplements().get('openrouter')?.map(entry => entry.id)).toEqual([UNLISTED, listed])
    await service.refreshCatalog()
    expect(service.supplements().get('openrouter')?.map(entry => entry.id)).toEqual([listed])
  })

  it('persists retained ids beside the settings document across restarts', async () => {
    const home = mkdtempSync(join(tmpdir(), 'dsh-model-preferences-home-'))
    homes.push(home)
    const first = new Context()
    contexts.push(first)
    first.provide('profileContext', { home } as never)
    const one = await liveConfig(first, ModelPreferencesService, { visible: [{ id: UNLISTED, name: 'Brand New' }] })
    const service = one.fiber.ctx.get('modelPreferences') as ModelPreferencesService
    await service.retained.flushed()
    expect(JSON.parse(readFileSync(join(home, 'model-preferences-retained.json'), 'utf8')))
      .toEqual({ version: 1, models: [{ id: UNLISTED, name: 'Brand New' }] })

    // Restarted with the id no longer ticked: still served once the file is read.
    const second = new Context()
    contexts.push(second)
    second.provide('profileContext', { home } as never)
    const two = await liveConfig(second, ModelPreferencesService, {})
    const restarted = two.fiber.ctx.get('modelPreferences') as ModelPreferencesService
    await restarted.retained.load()
    expect(restarted.supplements().get('openrouter')).toEqual([{ id: UNLISTED, name: 'Brand New' }])
  })

  it('withdraws the supplements seam when the service is disposed', async () => {
    const { ctx, live } = await boot()
    expect(ctx.get(LlmPiAi.PI_AI_MODEL_SUPPLEMENTS_SERVICE)).toBeDefined()
    await live.fiber.dispose()
    expect(ctx.get(LlmPiAi.PI_AI_MODEL_SUPPLEMENTS_SERVICE)).toBeUndefined()
  })
})

describe('supplementOf', () => {
  it('carries listing capacities and the modalities pi-ai can declare', () => {
    expect(supplementOf({ id: 'a/b', name: 'B' }, {
      id: 'a/b', name: 'Listed B', maker: 'A', pricing: { input: 1, output: 2 },
      contextLength: 1000, maxOutput: 100, inputModalities: ['text', 'image', 'file'], reasoning: true, created: 1,
    })).toEqual({ id: 'a/b', name: 'B', contextWindow: 1000, maxTokens: 100, input: ['text', 'image'] })
  })

  it('falls back to the listing name, then the id, and omits unknown facts', () => {
    expect(supplementOf({ id: 'a/b', name: '' }, undefined)).toEqual({ id: 'a/b', name: 'a/b' })
    expect(supplementOf({ id: 'a/b', name: '' }, {
      id: 'a/b', name: 'Listed', maker: 'A', pricing: { input: null, output: null },
      contextLength: null, maxOutput: null, inputModalities: ['audio'], reasoning: false, created: null,
    })).toEqual({ id: 'a/b', name: 'Listed' })
  })
})
