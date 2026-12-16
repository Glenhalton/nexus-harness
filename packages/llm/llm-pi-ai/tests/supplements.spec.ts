import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { getBuiltinModels } from '@earendil-works/pi-ai/providers/all'
import type { Api, Model } from '@earendil-works/pi-ai'
import { PiAiAdapter } from '@deepseek-ai/dsh-llm-pi-ai'
import { resolveRouteModels } from '../src/catalog.ts'
import type { PiAiModelSupplement } from '../src/catalog.ts'
import { resolveProfiles } from '../src/config.ts'
import { memoryAuth } from './auth-double.ts'

const UNLISTED = 'acme-labs/brand-new-model'
const UNLISTED_ANTHROPIC = 'anthropic/claude-from-the-future'

const contexts: Context[] = []
afterEach(async () => {
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
})

function adapterOver(supplements: () => ReadonlyMap<string, readonly PiAiModelSupplement[]>): PiAiAdapter {
  let last: ReadonlyMap<string, readonly PiAiModelSupplement[]> | undefined
  let memo: ReturnType<typeof resolveProfiles> | undefined
  return new PiAiAdapter({
    profiles: () => {
      const current = supplements()
      if (memo !== undefined && current === last) return memo
      last = current
      memo = resolveProfiles({ openrouter: {} }, 'deferred', current)
      return memo
    },
    resolveApiKey: () => Promise.resolve(undefined),
    auth: memoryAuth(),
  })
}

const catalogRequest = {
  provider: 'openrouter',
  defaultContextWindow: 262_144,
  defaultMaxTokens: 32_768,
  defaultInput: ['text'] as Model<Api>['input'],
}

describe('supplemental models beside an installed catalog', () => {
  it('rejects an id outside the installed catalog when nothing supplements it', async () => {
    const adapter = adapterOver(() => new Map())
    await expect(adapter.resolveModel('openrouter', UNLISTED)).rejects.toMatchObject({ code: 'UNKNOWN_MODEL' })
  })

  it('serves a contributed id next to the full installed catalog', async () => {
    const installed = getBuiltinModels('openrouter').length
    const adapter = adapterOver(() => new Map([['openrouter', [
      { id: UNLISTED, name: 'Brand New', contextWindow: 131_072, maxTokens: 8192, input: ['text', 'image'] },
    ]]]))
    const listed = await adapter.listModels('openrouter')
    expect(listed).toHaveLength(installed + 1)
    const resolved = await adapter.resolveModel('openrouter', UNLISTED)
    expect(resolved).toMatchObject({
      id: UNLISTED,
      name: 'Brand New',
      inputModalities: ['text', 'image'],
      context: { contextWindow: 131_072 },
    })
    // Listing facts size the model; they are not a request default.
    expect(resolved).not.toHaveProperty('defaultMaxTokens')
  })

  it('borrows the protocol of a same-vendor sibling', () => {
    const anthropicSibling = getBuiltinModels('openrouter').find(model => model.id.startsWith('anthropic/'))
    const { models } = resolveRouteModels({
      ...catalogRequest,
      supplementalModels: [{ id: UNLISTED_ANTHROPIC }, { id: UNLISTED }],
    })
    const byId = new Map(models.map(model => [model.id, model]))
    expect(byId.get(UNLISTED_ANTHROPIC)?.api).toBe(anthropicSibling?.api)
    expect(byId.get(UNLISTED_ANTHROPIC)?.baseUrl).toBe(anthropicSibling?.baseUrl)
    expect(byId.get(UNLISTED)?.api).toBe('openai-completions')
    expect(byId.get(UNLISTED)?.contextWindow).toBe(262_144)
  })

  it('leaves installed ids, duplicates, and narrowed routes alone', () => {
    const installed = getBuiltinModels('openrouter')[0]!
    const { models } = resolveRouteModels({
      ...catalogRequest,
      supplementalModels: [{ id: installed.id, name: 'Renamed' }, { id: UNLISTED }, { id: UNLISTED }],
    })
    expect(models.filter(model => model.id === installed.id)).toHaveLength(1)
    expect(models.find(model => model.id === installed.id)?.name).toBe(installed.name)
    expect(models.filter(model => model.id === UNLISTED)).toHaveLength(1)

    const narrowed = resolveRouteModels({
      ...catalogRequest,
      models: [{ id: installed.id }],
      supplementalModels: [{ id: UNLISTED }],
    })
    expect(narrowed.models.map(model => model.id)).toEqual([installed.id])
  })

  it('drops a supplement that cannot be materialized without a route diagnostic', () => {
    const result = resolveRouteModels({
      ...catalogRequest,
      supplementalModels: [{ id: UNLISTED, contextWindow: -1 }],
    })
    expect(result.models.some(model => model.id === UNLISTED)).toBe(false)
    expect(result.modelErrors.size).toBe(0)
  })

  it('picks up a changed supplement snapshot on the next call', async () => {
    let current: ReadonlyMap<string, readonly PiAiModelSupplement[]> = new Map()
    const adapter = adapterOver(() => current)
    await expect(adapter.resolveModel('openrouter', UNLISTED)).rejects.toMatchObject({ code: 'UNKNOWN_MODEL' })
    current = new Map([['openrouter', [{ id: UNLISTED }]]])
    await expect(adapter.resolveModel('openrouter', UNLISTED)).resolves.toMatchObject({ id: UNLISTED })
  })

  it('reads the provided supplements service in a live composition', async () => {
    const { default: LlmRuntime } = await import('@deepseek-ai/dsh-llm')
    const LlmPiAi = await import('@deepseek-ai/dsh-llm-pi-ai')
    const ctx = new Context()
    contexts.push(ctx)
    let snapshot: ReadonlyMap<string, readonly PiAiModelSupplement[]> = new Map([['openrouter', [{ id: UNLISTED }]]])
    ctx.provide(LlmPiAi.PI_AI_MODEL_SUPPLEMENTS_SERVICE, { snapshot: () => snapshot })
    await ctx.plugin(LlmRuntime)
    await ctx.plugin(LlmPiAi, { providers: { openrouter: {} } })
    await expect(ctx.llm.resolveModelInfo('openrouter', UNLISTED)).resolves.toMatchObject({ id: UNLISTED })
    snapshot = new Map()
    await expect(ctx.llm.resolveModelInfo('openrouter', UNLISTED)).rejects.toMatchObject({ code: 'UNKNOWN_MODEL' })
  })
})
