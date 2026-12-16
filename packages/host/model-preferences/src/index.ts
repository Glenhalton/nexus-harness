/**
 * Host owner of model preferences: the `model-preferences` settings namespace
 * (which OpenRouter models the chat picker shows, how it groups them, and the
 * price-tier boundaries) and the `modelPreferences` Remote serving the live
 * OpenRouter catalog the Model Preferences tab compares models from.
 *
 * Mounting this service also supplements the `openrouter` llm-pi-ai route
 * with every ticked id, so a model newer than pi-ai's installed catalog is
 * still served instead of failing with `UNKNOWN_MODEL`.
 *
 * ```yaml
 * - id: model-preferences
 *   name: '@deepseek-ai/dsh-host-model-preferences'
 * ```
 *
 * @module @deepseek-ai/dsh-host-model-preferences
 */

import { join } from 'node:path'
import type { Context, Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-app-boot'
import type {} from '@deepseek-ai/dsh-settings'
import type {
  PiAiModelSupplement, PiAiModelSupplements, PiAiModelSupplementsServiceName,
} from '@deepseek-ai/dsh-llm-pi-ai'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
// Typert-generated ./typert and ./remote artifacts import Zod at runtime.
import type {} from 'zod'
import { OpenRouterCatalog } from './catalog.ts'
import { RetainedModels } from './retained.ts'
import { ModelPreferencesFields } from './settings.ts'
import { OPENROUTER_ROUTE } from './shared.ts'
import type {
  ModelGroupBy, OpenRouterCatalogSnapshot, OpenRouterModel, TierThresholds, VisibleModel,
} from './types.ts'

export type * from './types.ts'

/**
 * Service name of the llm-pi-ai supplement seam, spelled here so this package
 * needs no runtime import of the adapter; the type pins it to the adapter's.
 */
const SUPPLEMENTS_SERVICE: PiAiModelSupplementsServiceName = 'llmPiAiModelSupplements'

/** Cache file name under `<dsh home>/cache/`. */
const CACHE_FILE_NAME = 'openrouter-models.json'

/** Retained-model file name under `<dsh home>/`, beside `settings.yaml`. */
const RETAINED_FILE_NAME = 'model-preferences-retained.json'

/** One pi-ai request modality. */
type PiAiModality = NonNullable<PiAiModelSupplement['input']>[number]

/** Whether an OpenRouter input modality is one pi-ai can declare. */
function isPiAiModality(modality: string): modality is PiAiModality {
  return modality === 'text' || modality === 'image'
}

/** Host configuration; the volatile fields are the settings form. */
export interface Config {
  /** OpenRouter models shown in the chat picker. */
  visible: Volatile<VisibleModel[]>
  /** Picker grouping. */
  groupBy: Volatile<ModelGroupBy>
  /** Tier boundaries in USD per 1M output tokens. */
  tiers: Volatile<TierThresholds>
}

/**
 * The listing facts a supplement carries for one ticked model.
 * @param visible - the ticked model.
 * @param model - its catalog entry, when the catalog has one.
 * @returns the supplement entry for the `openrouter` route.
 */
export function supplementOf(visible: VisibleModel, model: OpenRouterModel | undefined): PiAiModelSupplement {
  const input = model?.inputModalities.filter(isPiAiModality)
  return {
    id: visible.id,
    name: visible.name === '' ? model?.name ?? visible.id : visible.name,
    ...model?.contextLength == null ? {} : { contextWindow: model.contextLength },
    ...model?.maxOutput == null ? {} : { maxTokens: model.maxOutput },
    ...input === undefined || input.length === 0 ? {} : { input },
  }
}

/** Settings owner and `modelPreferences` Remote. */
export default class ModelPreferencesService extends TypertRemoteService {
  static Config = z.object({
    visible: ModelPreferencesFields.visible.volatile(),
    groupBy: ModelPreferencesFields.groupBy.volatile(),
    tiers: ModelPreferencesFields.tiers.volatile(),
  })

  /** The OpenRouter listing cache this Host serves. */
  readonly openRouter: OpenRouterCatalog
  /** Ids kept on the route after they are unticked, so a chat selecting one keeps working. */
  readonly retained: RetainedModels
  private supplementKey = ''
  private supplementSnapshot: ReadonlyMap<string, readonly PiAiModelSupplement[]> = new Map()
  private supplementInputs: readonly [unknown, unknown, number] | undefined

  constructor(ctx: Context, private readonly config: Config) {
    super(ctx, 'modelPreferences')
    ctx.inject(['settings'], (child) => { child.effect(() => child.settings.configure({ auto: false }, ctx.fiber)) })
    // A profile-launched Host keeps the copy beside its other caches; a bare
    // composition (tests, embedders) keeps it in memory only.
    const home = ctx.get('profileContext')?.home
    const cacheFile = home === undefined ? undefined : join(home, 'cache', CACHE_FILE_NAME)
    this.openRouter = new OpenRouterCatalog({
      ...cacheFile === undefined ? {} : { cacheFile },
      onCacheError: (error) => { ctx.logger.warn('model-preferences: OpenRouter catalog cache: %s', error) },
    })
    // Durable state, not a cache: losing it would strand chats on unticked ids.
    this.retained = new RetainedModels({
      ...home === undefined ? {} : { file: join(home, RETAINED_FILE_NAME) },
      onError: (error) => { ctx.logger.warn('model-preferences: retained models: %s', error) },
    })
    // Retain each tick the moment the Host sees it, not at the next request:
    // a chat can select a model and the user untick it before any turn runs.
    this.retained.retain(config.visible.get())
    ctx.on('loader/volatile-update', () => { this.retained.retain(this.config.visible.get()) })
    ctx.effect(() => this.openRouter.subscribe(() => { this.pruneRetained() }), 'model-preferences retained prune')
    const supplements: PiAiModelSupplements = { snapshot: () => this.supplements() }
    ctx.provide(SUPPLEMENTS_SERVICE, supplements)
    // Disk only: a Host start never reaches the network on its own.
    void this.retained.load()
    void this.openRouter.loadCached()
  }

  /**
   * Serve the OpenRouter catalog: the cached copy while it is younger than a
   * day, otherwise a fresh fetch of the public listing. When the fetch fails
   * the last good copy is served with `stale` set and the failure in `error`;
   * with no copy at all, `models` is empty.
   * @returns the served catalog snapshot.
   */
  @Remote
  catalog(): Promise<OpenRouterCatalogSnapshot> {
    return this.openRouter.load()
  }

  /**
   * Fetch the OpenRouter listing now, regardless of the cached copy's age
   * (the tab's Retry). Failure semantics match {@link catalog}.
   * @returns the served catalog snapshot.
   */
  @Remote
  refreshCatalog(): Promise<OpenRouterCatalogSnapshot> {
    return this.openRouter.load(true)
  }

  /**
   * The `openrouter` route supplements: every current tick, then every
   * retained id that is no longer ticked (see the README's "Unticked models
   * stay served"). One map identity is kept until the derived entries change.
   * @returns supplements keyed by provider route.
   */
  supplements(): ReadonlyMap<string, readonly PiAiModelSupplement[]> {
    const visible = this.config.visible.get()
    const models = this.openRouter.snapshot().models
    const inputs = [visible, models.length === 0 ? undefined : models, this.retained.revision] as const
    const last = this.supplementInputs
    if (last !== undefined && last[0] === inputs[0] && last[1] === inputs[1] && last[2] === inputs[2]) {
      return this.supplementSnapshot
    }
    this.supplementInputs = inputs
    // A tick read before its volatile-update listener ran is still retained.
    if (this.retained.retain(visible)) this.supplementInputs = [visible, inputs[1], this.retained.revision]
    const byId = new Map(models.map(model => [model.id, model]))
    const ticked = new Set(visible.map(model => model.id))
    const served = [...visible, ...this.retained.list().filter(model => !ticked.has(model.id))]
    const entries = served.map(model => supplementOf(model, byId.get(model.id)))
    const key = JSON.stringify(entries)
    if (key !== this.supplementKey) {
      this.supplementKey = key
      this.supplementSnapshot = entries.length === 0 ? new Map() : new Map([[OPENROUTER_ROUTE, entries]])
    }
    return this.supplementSnapshot
  }

  /** Forget unticked ids a fresh, successful listing no longer publishes. */
  private pruneRetained(): void {
    const snapshot = this.openRouter.snapshot()
    if (snapshot.stale || snapshot.models.length === 0) return
    this.retained.prune(new Set(snapshot.models.map(model => model.id)), this.config.visible.get())
  }
}
