/**
 * The public OpenRouter model listing (`GET /api/v1/models`, no key): fetched
 * on the Host, normalized to {@link OpenRouterModel}, cached for a day in
 * memory and on disk, and served from the last good copy when a refresh fails.
 *
 * @module dsh-host-model-preferences/catalog
 */

import { readFile } from 'node:fs/promises'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { makerOf } from './shared.ts'
import type { OpenRouterCatalogSnapshot, OpenRouterModel } from './types.ts'

/** The public, unauthenticated listing endpoint. */
export const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models'

/** A fetched copy is fresh for one day. */
export const CATALOG_TTL_MS = 24 * 60 * 60 * 1000

/**
 * Replies larger than this are refused. The listing is about 1 MiB for ~350
 * models; the ceiling leaves room for growth while bounding a hostile or
 * broken reply. Overflow rejects rather than truncates, because a truncated
 * JSON document is not parseable.
 */
export const MAX_CATALOG_BYTES = 16 * 1024 * 1024

/**
 * After a failed fetch, an unforced load serves the copy it has (possibly
 * none) for this long instead of asking again, so an offline Host is not
 * re-requesting on every reader. `refreshCatalog()` (Retry) is never held back.
 */
export const FAILURE_BACKOFF_MS = 60_000

/** A listing request that has not answered within this time is abandoned. */
export const FETCH_TIMEOUT_MS = 20_000

/**
 * Latest plausible release time in epoch seconds (9999-12-31T23:59:59Z). A
 * larger `created` is not epoch seconds (milliseconds, or garbage) and would
 * make `Date#toISOString` throw in a client, so it normalizes to `null`.
 */
export const MAX_CREATED_SECONDS = 253_402_300_799

/** On-disk cache format version; a mismatching file is ignored. */
const CACHE_VERSION = 1

/** The fetch shape this module uses, injectable for tests. */
export type CatalogFetch = (input: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<Response>

/** Construction options; every field has a production default. */
export interface OpenRouterCatalogOptions {
  /** HTTP carrier; defaults to the global `fetch`. */
  fetch?: CatalogFetch
  /** Clock in epoch milliseconds; defaults to `Date.now`. */
  now?: () => number
  /** Listing URL; defaults to {@link OPENROUTER_MODELS_URL}. */
  url?: string
  /** Freshness lifetime; defaults to {@link CATALOG_TTL_MS}. */
  ttlMs?: number
  /** Response byte ceiling; defaults to {@link MAX_CATALOG_BYTES}. */
  maxBytes?: number
  /** Hold-off after a failed fetch; defaults to {@link FAILURE_BACKOFF_MS}. */
  failureBackoffMs?: number
  /** Request timeout; defaults to {@link FETCH_TIMEOUT_MS}. */
  timeoutMs?: number
  /** Absolute cache file path; absent keeps the copy in memory only. */
  cacheFile?: string
  /** Receives non-fatal cache-file failures; defaults to ignoring them. */
  onCacheError?: (error: unknown) => void
}

/** One cached copy. */
interface CatalogCopy {
  readonly models: readonly OpenRouterModel[]
  readonly fetchedAt: number
}

/** A finite, non-negative number, or `null`. */
function finite(value: unknown): number | null {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  return typeof number === 'number' && Number.isFinite(number) ? number : null
}

/** A positive integer, or `null`. */
function positiveInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null
}

/**
 * Convert one OpenRouter per-token USD price (a decimal string such as
 * `"0.000003"`) to USD per one million tokens. Negative prices — OpenRouter's
 * marker for variable pricing on routers — and unparseable values are `null`.
 * Rounded to 1e-6 so binary floating point does not print `3.0000000000000004`.
 */
function perMillion(value: unknown): number | null {
  const perToken = finite(value)
  if (perToken === null || perToken < 0) return null
  // A huge per-token price overflows to Infinity once scaled.
  const scaled = Math.round(perToken * 1e12) / 1e6
  return Number.isFinite(scaled) ? scaled : null
}

/** A plausible release time in epoch seconds, or `null`. */
function createdSeconds(value: unknown): number | null {
  const seconds = positiveInteger(value)
  return seconds !== null && seconds <= MAX_CREATED_SECONDS ? seconds : null
}

/** A plain object, or undefined. */
function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

/** The string members of a value that should be a string array. */
function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

/**
 * Normalize one listing entry. Entries without a usable id are skipped by the
 * caller rather than failing the listing.
 * @param raw - one element of the listing's `data` array.
 * @returns the normalized model, or undefined when the entry has no id.
 */
export function normalizeOpenRouterModel(raw: unknown): OpenRouterModel | undefined {
  const entry = record(raw)
  const id = entry?.['id']
  if (entry === undefined || typeof id !== 'string' || id.trim() === '') return undefined
  const name = typeof entry['name'] === 'string' && entry['name'] !== '' ? entry['name'] : id
  const pricing = record(entry['pricing'])
  const architecture = record(entry['architecture'])
  const topProvider = record(entry['top_provider'])
  const created = createdSeconds(entry['created'])
  return {
    id,
    name,
    maker: makerOf(id),
    pricing: { input: perMillion(pricing?.['prompt']), output: perMillion(pricing?.['completion']) },
    contextLength: positiveInteger(entry['context_length']) ?? positiveInteger(topProvider?.['context_length']),
    maxOutput: positiveInteger(topProvider?.['max_completion_tokens']),
    inputModalities: strings(architecture?.['input_modalities']),
    reasoning: strings(entry['supported_parameters']).includes('reasoning'),
    created,
  }
}

/**
 * Normalize a whole listing reply.
 * @param body - parsed JSON reply.
 * @returns models in listing order, de-duplicated by id (first wins).
 * @throws when the reply has no `data` array.
 */
export function normalizeOpenRouterListing(body: unknown): OpenRouterModel[] {
  const data = record(body)?.['data']
  if (!Array.isArray(data)) throw new Error('OpenRouter model listing has no "data" array')
  const seen = new Set<string>()
  const models: OpenRouterModel[] = []
  for (const raw of data as readonly unknown[]) {
    const model = normalizeOpenRouterModel(raw)
    if (model === undefined || seen.has(model.id)) continue
    seen.add(model.id)
    models.push(model)
  }
  return models
}

/**
 * Read a reply body, refusing one that outgrows the ceiling: a declared
 * length is checked first, and the accumulated byte count is what actually
 * enforces the bound.
 */
async function readBounded(response: Response, maxBytes: number): Promise<string> {
  const oversized = (): Error => new Error(`OpenRouter model listing exceeds ${String(maxBytes)} bytes`)
  const declared = Number(response.headers.get('content-length') ?? Number.NaN)
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => undefined)
    throw oversized()
  }
  if (response.body === null) return ''
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) throw oversized()
      chunks.push(value)
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
  const body = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(body)
}

/** Validate a cache file's parsed content. */
function readCopy(value: unknown): CatalogCopy | undefined {
  const file = record(value)
  if (file?.['version'] !== CACHE_VERSION) return undefined
  const fetchedAt = finite(file['fetchedAt'])
  if (fetchedAt === null || !Array.isArray(file['models'])) return undefined
  const models: OpenRouterModel[] = []
  for (const raw of file['models'] as readonly unknown[]) {
    const model = readCachedModel(raw)
    if (model === undefined) return undefined
    models.push(model)
  }
  return { models, fetchedAt }
}

/** A nullable number field of a cached model, or undefined when malformed. */
function nullableNumber(value: unknown): number | null | undefined {
  if (value === null) return null
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/** Re-validate one model the cache file stored in normalized form. */
function readCachedModel(raw: unknown): OpenRouterModel | undefined {
  const model = record(raw)
  const pricing = record(model?.['pricing'])
  if (model === undefined || pricing === undefined) return undefined
  const { id, name, maker, reasoning } = model
  const input = nullableNumber(pricing['input'])
  const output = nullableNumber(pricing['output'])
  const contextLength = nullableNumber(model['contextLength'])
  const maxOutput = nullableNumber(model['maxOutput'])
  const created = nullableNumber(model['created'])
  if (typeof id !== 'string' || typeof name !== 'string' || typeof maker !== 'string'
    || typeof reasoning !== 'boolean' || !Array.isArray(model['inputModalities'])
    || input === undefined || output === undefined || contextLength === undefined
    || maxOutput === undefined || created === undefined) return undefined
  return {
    id, name, maker, reasoning, contextLength, maxOutput,
    // A copy written before the bound existed may hold an implausible value.
    created: created === null ? null : createdSeconds(created),
    pricing: { input, output },
    inputModalities: strings(model['inputModalities']),
  }
}

/**
 * One Host's OpenRouter catalog cache. Concurrent loads share one request;
 * a failed refresh keeps the previous copy and reports the failure beside it.
 */
export class OpenRouterCatalog {
  private copy: CatalogCopy | undefined
  private error: string | null = null
  private failedAt: number | undefined
  private inflight: Promise<OpenRouterCatalogSnapshot> | undefined
  private diskRead: Promise<void> | undefined
  private readonly fetch: CatalogFetch
  private readonly now: () => number
  private readonly listeners = new Set<() => void>()

  /** @param options - carriers, limits, and the optional cache file. */
  constructor(private readonly options: OpenRouterCatalogOptions = {}) {
    this.fetch = options.fetch ?? ((input, init) => fetch(input, init))
    this.now = options.now ?? Date.now
  }

  /**
   * The served copy without I/O.
   * @returns models, fetch time, staleness, and the latest refresh failure.
   */
  snapshot(): OpenRouterCatalogSnapshot {
    const copy = this.copy
    const ttl = this.options.ttlMs ?? CATALOG_TTL_MS
    return {
      models: copy?.models ?? [],
      fetchedAt: copy?.fetchedAt ?? null,
      stale: copy === undefined || this.error !== null || this.now() - copy.fetchedAt >= ttl,
      error: this.error,
    }
  }

  /**
   * Observe copy replacements (a successful fetch or a cache-file read).
   * @param listener - invoked after the served models change.
   * @returns the disposer removing this listener.
   */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /**
   * Seed memory from the cache file once; later calls share the first read.
   * A missing, unreadable, or malformed file leaves memory empty.
   * @returns after the read settles.
   */
  loadCached(): Promise<void> {
    this.diskRead ??= this.readDisk()
    return this.diskRead
  }

  /**
   * Serve a fresh copy: the cached one while it is younger than the lifetime,
   * otherwise a new fetch. A failed fetch serves the last good copy (possibly
   * none) with `stale` set and the failure in `error`; it never rejects.
   * Within {@link FAILURE_BACKOFF_MS} of a failure an unforced load serves
   * that same result without a request.
   * @param force - fetch even when the cached copy is fresh or a failure is recent.
   * @returns the served snapshot after any fetch settles.
   */
  async load(force = false): Promise<OpenRouterCatalogSnapshot> {
    await this.loadCached()
    const ttl = this.options.ttlMs ?? CATALOG_TTL_MS
    if (!force && this.copy !== undefined && this.error === null && this.now() - this.copy.fetchedAt < ttl) {
      return this.snapshot()
    }
    const backoff = this.options.failureBackoffMs ?? FAILURE_BACKOFF_MS
    if (!force && this.inflight === undefined && this.failedAt !== undefined && this.now() - this.failedAt < backoff) {
      return this.snapshot()
    }
    this.inflight ??= this.refresh().finally(() => { this.inflight = undefined })
    return this.inflight
  }

  private async readDisk(): Promise<void> {
    const file = this.options.cacheFile
    if (file === undefined) return
    let text: string
    try {
      text = await readFile(file, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.options.onCacheError?.(error)
      return
    }
    let copy: CatalogCopy | undefined
    try {
      copy = readCopy(JSON.parse(text))
    } catch (error) {
      this.options.onCacheError?.(error)
      return
    }
    // A fetch that finished first is newer than anything on disk.
    if (copy === undefined || this.copy !== undefined) return
    this.copy = copy
    this.notify()
  }

  private async refresh(): Promise<OpenRouterCatalogSnapshot> {
    const controller = new AbortController()
    const timer = setTimeout(() => { controller.abort(new Error('OpenRouter model listing timed out')) },
      this.options.timeoutMs ?? FETCH_TIMEOUT_MS)
    let models: OpenRouterModel[]
    try {
      const response = await this.fetch(this.options.url ?? OPENROUTER_MODELS_URL, {
        signal: controller.signal,
        headers: { accept: 'application/json' },
      })
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined)
        throw new Error(`OpenRouter model listing answered HTTP ${String(response.status)}`)
      }
      const text = await readBounded(response, this.options.maxBytes ?? MAX_CATALOG_BYTES)
      models = normalizeOpenRouterListing(JSON.parse(text))
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error)
      this.failedAt = this.now()
      return this.snapshot()
    } finally {
      clearTimeout(timer)
    }
    const copy: CatalogCopy = { models, fetchedAt: this.now() }
    this.copy = copy
    this.error = null
    this.failedAt = undefined
    this.notify()
    await this.writeDisk(copy)
    return this.snapshot()
  }

  private async writeDisk(copy: CatalogCopy): Promise<void> {
    const file = this.options.cacheFile
    if (file === undefined) return
    try {
      await writeFileAtomic(file, JSON.stringify({ version: CACHE_VERSION, ...copy }), { mode: 0o600, dirMode: 0o700 })
    } catch (error) {
      this.options.onCacheError?.(error)
    }
  }

  private notify(): void {
    for (const listener of [...this.listeners]) listener()
  }
}
