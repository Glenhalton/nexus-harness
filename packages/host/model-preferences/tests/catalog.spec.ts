import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  CATALOG_TTL_MS, FAILURE_BACKOFF_MS, MAX_CREATED_SECONDS,
  normalizeOpenRouterListing, normalizeOpenRouterModel, OpenRouterCatalog, OPENROUTER_MODELS_URL,
} from '../src/catalog.ts'
import type { CatalogFetch } from '../src/catalog.ts'

const FIXTURE = readFileSync(join(import.meta.dirname, 'fixtures', 'openrouter-models.json'), 'utf8')

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function tempFile(): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-model-preferences-'))
  roots.push(root)
  return join(root, 'cache', 'openrouter-models.json')
}

/** A fetch double answering from a queue and counting requests. */
function fetchQueue(...replies: Array<() => Response | Promise<Response>>): CatalogFetch & { calls: string[] } {
  const calls: string[] = []
  const fetch: CatalogFetch = (input) => {
    calls.push(input)
    const next = replies.shift()
    if (next === undefined) return Promise.reject(new Error('offline'))
    return Promise.resolve(next())
  }
  return Object.assign(fetch, { calls })
}

const ok = (body: string = FIXTURE): Response => new Response(body, { status: 200 })

describe('normalizeOpenRouterListing', () => {
  it('normalizes prices, capacities, modalities, reasoning, and maker', () => {
    const models = normalizeOpenRouterListing(JSON.parse(FIXTURE))
    expect(models.map(model => model.id)).toEqual([
      'anthropic/claude-fable-5.1',
      'deepseek/deepseek-chat-v3.1',
      'meta-llama/llama-3.3-70b-instruct:free',
      'openrouter/auto',
    ])
    expect(models[0]).toEqual({
      id: 'anthropic/claude-fable-5.1',
      name: 'Anthropic: Claude Fable 5.1',
      maker: 'Anthropic',
      pricing: { input: 10, output: 50 },
      contextLength: 1_000_000,
      maxOutput: 128_000,
      inputModalities: ['text', 'image', 'file'],
      reasoning: true,
      created: 1788285838,
    })
    expect(models[1]).toMatchObject({
      maker: 'DeepSeek', pricing: { input: 0.2, output: 0.8 }, maxOutput: null, reasoning: false,
    })
    expect(models[2]).toMatchObject({ maker: 'Meta', pricing: { input: 0, output: 0 }, maxOutput: 8192 })
    // Variable router pricing and missing facts are absent, not zero.
    expect(models[3]).toMatchObject({
      maker: 'OpenRouter', pricing: { input: null, output: null }, contextLength: null, created: null,
    })
  })

  it('drops a release time that is not plausible epoch seconds', () => {
    const at = (created: unknown) => normalizeOpenRouterModel({ id: 'a/b', created })?.created
    expect(at(MAX_CREATED_SECONDS)).toBe(MAX_CREATED_SECONDS)
    // Milliseconds, and anything Date#toISOString would throw on, are not a release time.
    expect(at(MAX_CREATED_SECONDS + 1)).toBeNull()
    expect(at(8.64e12 + 1)).toBeNull()
    expect(at(1_788_285_838_000)).toBeNull()
  })

  it('drops a price that overflows once scaled to 1M tokens', () => {
    const model = normalizeOpenRouterModel({ id: 'a/b', pricing: { prompt: '1e300', completion: 1e297 } })
    expect(model?.pricing).toEqual({ input: null, output: null })
    expect(Number.isFinite(normalizeOpenRouterModel({ id: 'a/b', pricing: { prompt: '1e290' } })?.pricing.input)).toBe(true)
  })

  it('rejects a reply without a data array', () => {
    expect(() => normalizeOpenRouterListing({ models: [] })).toThrow(/data/)
    expect(() => normalizeOpenRouterListing(null)).toThrow(/data/)
  })
})

describe('OpenRouterCatalog', () => {
  it('fetches the public listing once and serves it fresh for a day', async () => {
    let now = 1_000_000
    const fetch = fetchQueue(ok, ok)
    const catalog = new OpenRouterCatalog({ fetch, now: () => now })
    expect(catalog.snapshot()).toEqual({ models: [], fetchedAt: null, stale: true, error: null })

    const first = await catalog.load()
    expect(fetch.calls).toEqual([OPENROUTER_MODELS_URL])
    expect(first).toMatchObject({ fetchedAt: 1_000_000, stale: false, error: null })
    expect(first.models).toHaveLength(4)

    now += CATALOG_TTL_MS - 1
    await catalog.load()
    expect(fetch.calls).toHaveLength(1)

    now += 1
    expect(catalog.snapshot().stale).toBe(true)
    await catalog.load()
    expect(fetch.calls).toHaveLength(2)
  })

  it('shares one request between concurrent loads', async () => {
    const fetch = fetchQueue(ok)
    const catalog = new OpenRouterCatalog({ fetch })
    const [a, b] = await Promise.all([catalog.load(), catalog.load(true)])
    expect(fetch.calls).toHaveLength(1)
    expect(a).toEqual(b)
  })

  it('serves the last good copy, marked stale with the error, when offline', async () => {
    const fetch = fetchQueue(ok)
    const catalog = new OpenRouterCatalog({ fetch })
    await catalog.load()
    const offline = await catalog.load(true)
    expect(offline.models).toHaveLength(4)
    expect(offline).toMatchObject({ stale: true, error: 'offline' })
  })

  it('reports an error with no models when the first fetch fails, then recovers on retry', async () => {
    let now = 1_000
    const fetch = fetchQueue(() => new Response('nope', { status: 503 }), ok)
    const catalog = new OpenRouterCatalog({ fetch, now: () => now })
    const failed = await catalog.load()
    expect(failed).toEqual({ models: [], fetchedAt: null, stale: true, error: 'OpenRouter model listing answered HTTP 503' })
    // A failed copy is retried once the failure backoff passes, not held for a day.
    now += FAILURE_BACKOFF_MS
    const recovered = await catalog.load()
    expect(recovered).toMatchObject({ stale: false, error: null })
    expect(recovered.models).toHaveLength(4)
  })

  it('holds unforced loads back for the failure backoff, but never Retry', async () => {
    let now = 1_000
    const fetch = fetchQueue()
    const catalog = new OpenRouterCatalog({ fetch, now: () => now })
    expect((await catalog.load()).error).toBe('offline')
    expect(fetch.calls).toHaveLength(1)
    // Every reader within the backoff gets the failed result without a request.
    now += FAILURE_BACKOFF_MS - 1
    for (let index = 0; index < 5; index++) expect((await catalog.load()).error).toBe('offline')
    expect(fetch.calls).toHaveLength(1)
    // An explicit refresh is never held back.
    await catalog.load(true)
    expect(fetch.calls).toHaveLength(2)
    // The forced failure restarts the backoff window.
    now += FAILURE_BACKOFF_MS - 1
    await catalog.load()
    expect(fetch.calls).toHaveLength(2)
    now += 1
    await catalog.load()
    expect(fetch.calls).toHaveLength(3)
  })

  it('rejects an oversized reply by its declared length', async () => {
    const fetch = fetchQueue(() => new Response(FIXTURE, { headers: { 'content-length': '999999' } }))
    const catalog = new OpenRouterCatalog({ fetch, maxBytes: 1024 })
    const result = await catalog.load()
    expect(result.error).toMatch(/exceeds 1024 bytes/)
    expect(result.models).toEqual([])
  })

  it('rejects an oversized streamed reply that under-declares', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        const chunk = new TextEncoder().encode('x'.repeat(600))
        controller.enqueue(chunk)
        controller.enqueue(chunk)
        controller.close()
      },
    })
    const fetch = fetchQueue(() => new Response(body, { headers: { 'content-length': '10' } }))
    const catalog = new OpenRouterCatalog({ fetch, maxBytes: 1024 })
    expect((await catalog.load()).error).toMatch(/exceeds 1024 bytes/)
  })

  it('accepts a reply of exactly the ceiling', async () => {
    const body = JSON.stringify({ data: [] })
    const fetch = fetchQueue(() => ok(body))
    const catalog = new OpenRouterCatalog({ fetch, maxBytes: new TextEncoder().encode(body).byteLength })
    expect(await catalog.load()).toMatchObject({ error: null, models: [] })
  })

  it('reports malformed JSON without discarding the previous copy', async () => {
    const fetch = fetchQueue(ok, () => ok('{not json'))
    const catalog = new OpenRouterCatalog({ fetch })
    await catalog.load()
    const result = await catalog.load(true)
    expect(result.models).toHaveLength(4)
    expect(result.error).not.toBeNull()
  })

  it('aborts a request that exceeds the timeout', async () => {
    const fetch: CatalogFetch = (_input, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => { reject(new Error(String(init.signal.reason))) })
    })
    const catalog = new OpenRouterCatalog({ fetch, timeoutMs: 5 })
    expect((await catalog.load()).error).toMatch(/timed out/)
  })

  it('persists a fetched copy and serves it offline after a restart', async () => {
    const cacheFile = tempFile()
    let now = 5_000
    const online = new OpenRouterCatalog({ fetch: fetchQueue(ok), now: () => now, cacheFile })
    await online.load()
    expect(JSON.parse(readFileSync(cacheFile, 'utf8'))).toMatchObject({ version: 1, fetchedAt: 5_000 })

    // Still fresh after a restart: served from disk with no request.
    const restarted = fetchQueue()
    const fresh = new OpenRouterCatalog({ fetch: restarted, now: () => now, cacheFile })
    expect((await fresh.load()).models).toHaveLength(4)
    expect(restarted.calls).toHaveLength(0)

    // Expired and offline: the disk copy is still served, marked stale.
    now += CATALOG_TTL_MS
    const offline = new OpenRouterCatalog({ fetch: fetchQueue(), now: () => now, cacheFile })
    const result = await offline.load()
    expect(result.models).toHaveLength(4)
    expect(result).toMatchObject({ fetchedAt: 5_000, stale: true, error: 'offline' })
  })

  it('ignores a malformed or foreign cache file and reports it', async () => {
    const cacheFile = tempFile()
    const errors: unknown[] = []
    const { mkdirSync } = await import('node:fs')
    mkdirSync(join(cacheFile, '..'), { recursive: true })
    writeFileSync(cacheFile, '{broken')
    const broken = new OpenRouterCatalog({ fetch: fetchQueue(), cacheFile, onCacheError: (error) => { errors.push(error) } })
    expect((await broken.load()).models).toEqual([])
    expect(errors).toHaveLength(1)

    writeFileSync(cacheFile, JSON.stringify({ version: 1, fetchedAt: 1, models: [{ id: 'x' }] }))
    const foreign = new OpenRouterCatalog({ fetch: fetchQueue(), cacheFile })
    expect((await foreign.load()).models).toEqual([])
  })

  it('re-bounds a cached release time written before the bound existed', async () => {
    const cacheFile = tempFile()
    const { mkdirSync } = await import('node:fs')
    mkdirSync(join(cacheFile, '..'), { recursive: true })
    const model = {
      id: 'a/b', name: 'B', maker: 'A', reasoning: false, contextLength: null, maxOutput: null,
      pricing: { input: null, output: null }, inputModalities: [], created: 9e12,
    }
    writeFileSync(cacheFile, JSON.stringify({ version: 1, fetchedAt: 1, models: [model] }))
    const catalog = new OpenRouterCatalog({ fetch: fetchQueue(), cacheFile, now: () => 2 })
    await catalog.loadCached()
    expect(catalog.snapshot().models).toEqual([{ ...model, created: null }])
  })

  it('notifies subscribers when the served copy changes', async () => {
    const catalog = new OpenRouterCatalog({ fetch: fetchQueue(ok) })
    let calls = 0
    const dispose = catalog.subscribe(() => { calls += 1 })
    await catalog.load()
    expect(calls).toBe(1)
    dispose()
    await catalog.load(true)
    expect(calls).toBe(1)
  })
})
