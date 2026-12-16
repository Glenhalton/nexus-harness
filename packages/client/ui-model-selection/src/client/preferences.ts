/**
 * The picker's read of the Host `model-preferences` namespace and the optional
 * OpenRouter listing behind tier grouping and badges. Both inputs are optional
 * services: until the namespace is served the source reports `served: false`
 * and the picker keeps its plain provider-grouped list.
 */
import type { ModelGroupBy, ModelPreferences, OpenRouterCatalogSnapshot, OpenRouterModel } from '@deepseek-ai/dsh-api-remotes/client'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import { createSnapshotStore, type ObservableSnapshot, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client'
import { DEFAULT_MODEL_PREFERENCES } from '@deepseek-ai/dsh-host-model-preferences/shared'
import type { PickerPreferences } from './view-model.ts'

/** Observable preference input of both picker surfaces. */
export interface ModelPreferencesState {
  /** Whether the Host serves the namespace; `false` keeps today's picker. */
  readonly served: boolean
  /** The accepted namespace value, or the defaults while unserved. */
  readonly preferences: Readonly<ModelPreferences>
  /** OpenRouter listing; `null` while absent, failing, or empty. */
  readonly catalog: readonly OpenRouterModel[] | null
}

/** Id index per listing copy, so every render of one copy shares one map. */
const indexes = new WeakMap<readonly OpenRouterModel[], ReadonlyMap<string, OpenRouterModel>>()

function indexOf(models: readonly OpenRouterModel[]): ReadonlyMap<string, OpenRouterModel> {
  let index = indexes.get(models)
  if (index === undefined) {
    index = new Map(models.map(model => [model.id, model]))
    indexes.set(models, index)
  }
  return index
}

/**
 * The view-model input of one preference snapshot.
 * @param state - a preference snapshot.
 * @returns the served preferences, or `null` while unserved.
 */
export function pickerPreferencesOf(state: ModelPreferencesState | undefined): PickerPreferences | null {
  if (state?.served !== true) return null
  return { preferences: state.preferences, catalog: state.catalog === null ? null : indexOf(state.catalog) }
}

/** Owns the preference snapshot; bound to the form and catalog while their services exist. */
export class ModelPreferencesSource {
  private readonly store: SnapshotStore<ModelPreferencesState> = createSnapshotStore<ModelPreferencesState>({
    served: false, preferences: DEFAULT_MODEL_PREFERENCES, catalog: null,
  })

  private form: ConfigForm<ModelPreferences> | undefined
  private fetchCatalog: (() => Promise<RemoteResult<OpenRouterCatalogSnapshot>>) | undefined
  /** `failed`: the last read had no usable copy; only a menu open or a reset reads again. */
  private catalogState: 'idle' | 'loading' | 'ready' | 'failed' = 'idle'
  private catalogGeneration = 0

  /** Read face both surfaces subscribe to. */
  get snapshot(): ObservableSnapshot<ModelPreferencesState> {
    return this.store
  }

  /**
   * Follow one namespace form while its service is live.
   * @param form - the `model-preferences` form.
   * @returns the disposer returning the source to unserved.
   */
  bindForm(form: ConfigForm<ModelPreferences>): () => void {
    this.form = form
    const sync = (): void => {
      const snapshot = form.getSnapshot()
      const value = snapshot.status === 'ready' ? snapshot.value : undefined
      this.patch({ served: value !== undefined, preferences: value ?? DEFAULT_MODEL_PREFERENCES })
      if (value !== undefined) this.ensureCatalog()
    }
    const stop = form.subscribe(sync)
    sync()
    return () => {
      stop()
      if (this.form === form) this.form = undefined
      this.patch({ served: false, preferences: DEFAULT_MODEL_PREFERENCES })
    }
  }

  /**
   * Use one catalog reader while the `modelPreferences` Remote is mounted.
   * @param fetch - reads the Host's OpenRouter catalog snapshot.
   * @returns the disposer dropping the reader and its listing.
   */
  bindCatalog(fetch: () => Promise<RemoteResult<OpenRouterCatalogSnapshot>>): () => void {
    this.fetchCatalog = fetch
    this.catalogState = 'idle'
    this.ensureCatalog()
    return () => {
      if (this.fetchCatalog === fetch) this.fetchCatalog = undefined
      this.resetCatalog()
    }
  }

  /**
   * Load the listing once per generation while the namespace is served. A
   * failed or empty read is settled: form syncs never re-read it, and only an
   * explicit retry (a menu open) or a connection reset does — and the Host
   * holds unforced reads back for a minute after a failed fetch, so repeated
   * opens while offline do not reach the network either.
   * @param retryFailed - read again after a failed read (a menu open).
   */
  ensureCatalog(retryFailed = false): void {
    const fetch = this.fetchCatalog
    if (retryFailed && this.catalogState === 'failed') this.catalogState = 'idle'
    if (fetch === undefined || this.catalogState !== 'idle' || !this.store.getSnapshot().served) return
    const generation = this.catalogGeneration
    this.catalogState = 'loading'
    const settle = (models: readonly OpenRouterModel[] | undefined): void => {
      if (generation !== this.catalogGeneration) return
      // No usable copy (a failure, or a Host that never fetched one) settles
      // until the next menu open or connection reset.
      if (models === undefined || models.length === 0) {
        this.catalogState = 'failed'
        return
      }
      this.catalogState = 'ready'
      this.patch({ catalog: [...models] })
    }
    void fetch().then((result) => { settle(result.ok ? result.value.models : undefined) }, () => { settle(undefined) })
  }

  /** Forget the listing (a Host generation change); the next served read reloads it. */
  resetCatalog(): void {
    this.catalogGeneration += 1
    this.catalogState = 'idle'
    this.patch({ catalog: null })
    this.ensureCatalog()
  }

  private patch(next: Partial<ModelPreferencesState>): void {
    this.store.set({ ...this.store.getSnapshot(), ...next })
  }

  /**
   * Persist the picker grouping; a refused or failed write leaves the shown value.
   * @param groupBy - the grouping to store.
   */
  setGroupBy(groupBy: ModelGroupBy): void {
    void this.form?.set('groupBy', groupBy).catch(() => { /* the mirror keeps the accepted value */ })
  }
}
