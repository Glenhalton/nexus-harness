/**
 * The Model Preferences tab's state over two sources: the `model-preferences`
 * settings namespace (through its shared config form) and the Host's
 * OpenRouter catalog Remote. Ticks write `visible` optimistically; the Host's
 * answer (or its refusal, after which the form reloads Host state) decides
 * what stays.
 */

import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client'
import type {
  ModelPreferences, OpenRouterCatalogSnapshot, OpenRouterModel, VisibleModel,
} from '@deepseek-ai/dsh-host-model-preferences/types'
import { DEFAULT_MODEL_PREFERENCES } from '@deepseek-ai/dsh-host-model-preferences/shared'
import { nextVisible } from './model-preferences-view.ts'

/** The slice of a Remote answer this controller reads. */
export type CatalogAnswer =
  | { readonly ok: true; readonly value: OpenRouterCatalogSnapshot }
  | { readonly ok: false; readonly error: { readonly message: string } }

/** The catalog calls the tab needs from `ctx.remote.modelPreferences`. */
export interface CatalogSource {
  /** Serve the cached catalog, fetching when the cache is cold or expired. */
  catalog(): Promise<CatalogAnswer>
  /** Fetch now, whatever the cache holds. */
  refreshCatalog(): Promise<CatalogAnswer>
}

/** What the catalog region shows. */
export interface CatalogView {
  /** `loading` until the first answer; `ready` afterwards, even when that answer failed. */
  phase: 'loading' | 'ready'
  /** Models in listing order; empty when no copy was ever fetched. */
  models: readonly OpenRouterModel[]
  /** Whether the shown copy is older than the cache lifetime or its refresh failed. */
  stale: boolean
  /** Why the latest fetch failed; `null` when it succeeded. */
  error: string | null
  /** A Retry is in flight. */
  refreshing: boolean
}

/** What the tab renders. */
export interface ModelPreferencesState {
  catalog: CatalogView
  /** Saved preferences with any in-flight tick applied. */
  preferences: ModelPreferences
  /** Sync state of the settings namespace. */
  formStatus: 'loading' | 'ready' | 'unavailable'
  /** Whether the Host document accepts writes. */
  writable: boolean
  /** Bumps each time a write fails, so the tab can show one notice per failure. */
  writeFailures: number
}

/** The registration-side face the Model Preferences tab entry injects. */
export interface ModelPreferencesFace {
  /**
   * Show or hide one model in the picker.
   * @param model - the model's id and display name.
   * @param ticked - whether it should be shown.
   */
  setPicked(model: VisibleModel, ticked: boolean): void
  /** Fetch the catalog again, bypassing the Host cache. */
  retryCatalog(): void
  hooks: {
    /** Tab snapshot bound by the renderer as useModelPreferences. */
    modelPreferences: ObservableSnapshot<ModelPreferencesState>
  }
}

/** Bridges the `model-preferences` form and the catalog Remote onto the tab. */
export class ModelPreferencesController {
  private readonly store: SnapshotStore<ModelPreferencesState>
  private readonly source: ObservableSnapshot<ModelPreferencesState>
  private readonly unsubscribe: () => void
  private catalog: CatalogView = { phase: 'loading', models: [], stale: false, error: null, refreshing: false }
  private optimistic: readonly VisibleModel[] | undefined
  private writeSeq = 0
  private writeFailures = 0
  private loadStarted = false
  /** Bumped by {@link reset}; an answer from an older generation is dropped. */
  private generation = 0
  private subscribers = 0
  private disposed = false

  /**
   * @param form - the shared form of the `model-preferences` namespace.
   * @param remote - the catalog Remote.
   * @param onError - reports an unexpected failure (a rejected Remote call).
   */
  constructor(
    private readonly form: ConfigForm<ModelPreferences>,
    private readonly remote: CatalogSource,
    private readonly onError: (error: unknown) => void,
  ) {
    this.store = createSnapshotStore(this.projection(), { flush: 'sync' })
    this.unsubscribe = form.subscribe(() => { this.publish() })
    // The catalog is fetched when the tab first subscribes, not at plugin
    // start: most sessions never open Settings.
    this.source = {
      getSnapshot: () => this.store.getSnapshot(),
      subscribe: (listener) => {
        this.ensureLoaded()
        this.subscribers += 1
        const stop = this.store.subscribe(listener)
        let active = true
        return () => {
          if (!active) return
          active = false
          this.subscribers -= 1
          stop()
        }
      },
    }
  }

  private projection(): ModelPreferencesState {
    const snapshot = this.form.getSnapshot()
    const saved = snapshot.value ?? DEFAULT_MODEL_PREFERENCES
    const preferences: ModelPreferences = {
      visible: [...(this.optimistic ?? saved.visible)],
      groupBy: saved.groupBy,
      tiers: { ...saved.tiers },
    }
    return {
      catalog: this.catalog,
      preferences,
      formStatus: snapshot.status,
      writable: snapshot.writable,
      writeFailures: this.writeFailures,
    }
  }

  private publish(): void {
    if (!this.disposed) this.store.set(this.projection())
  }

  /** Start the first catalog read once. */
  private ensureLoaded(): void {
    if (this.loadStarted) return
    this.loadStarted = true
    void this.load(() => this.remote.catalog())
  }

  /**
   * Read the catalog and fold the answer in. A failed answer keeps any models
   * already shown; only the error and staleness move.
   * @param read - the Remote call to make.
   */
  private async load(read: () => Promise<CatalogAnswer>): Promise<void> {
    const generation = this.generation
    let answer: CatalogAnswer
    try {
      answer = await read()
    } catch (error) {
      if (generation !== this.generation) return
      this.onError(error)
      answer = { ok: false, error: { message: error instanceof Error ? error.message : String(error) } }
    }
    if (generation !== this.generation) return
    if (answer.ok) {
      const { models, stale, error } = answer.value
      this.catalog = { phase: 'ready', models, stale, error, refreshing: false }
    } else {
      this.catalog = {
        phase: 'ready',
        models: this.catalog.models,
        stale: this.catalog.models.length > 0,
        error: answer.error.message,
        refreshing: false,
      }
    }
    this.publish()
  }

  /**
   * Build the face the tab's slot registration injects.
   * @returns the tab's snapshot source and its actions.
   */
  inject(): ModelPreferencesFace {
    return {
      setPicked: (model, ticked) => { void this.setPicked(model, ticked) },
      retryCatalog: () => { this.retryCatalog() },
      hooks: { modelPreferences: this.source },
    }
  }

  /** Fetch the catalog again, bypassing the Host cache. */
  retryCatalog(): void {
    if (this.catalog.refreshing) return
    this.loadStarted = true
    this.catalog = { ...this.catalog, refreshing: true }
    this.publish()
    void this.load(() => this.remote.refreshCatalog())
  }

  /**
   * Write `visible` with one model shown or hidden. The change shows at once;
   * only the latest of overlapping writes settles the view, and a refused or
   * failed write drops the optimistic list so the reloaded Host value shows.
   * @param model - the model's id and display name.
   * @param ticked - whether it should be shown.
   */
  async setPicked(model: VisibleModel, ticked: boolean): Promise<void> {
    const current = this.store.getSnapshot().preferences.visible
    const next = nextVisible(current, model, ticked)
    if (next === current) return
    const seq = ++this.writeSeq
    this.optimistic = next
    this.publish()
    let accepted: boolean
    try {
      accepted = await this.form.set('visible', next)
    } catch (error) {
      this.onError(error)
      accepted = false
    }
    if (seq !== this.writeSeq) return
    this.optimistic = undefined
    if (!accepted) this.writeFailures += 1
    this.publish()
  }

  /**
   * Forget the catalog after a connection reset (possibly a different Host
   * generation): an in-flight answer is dropped, the tab shows loading, and
   * the catalog is read again now if the tab is open, otherwise on next open.
   */
  reset(): void {
    if (this.disposed) return
    this.generation += 1
    this.loadStarted = false
    this.catalog = { phase: 'loading', models: [], stale: false, error: null, refreshing: false }
    this.publish()
    if (this.subscribers > 0) this.ensureLoaded()
  }

  /** Release the form subscription. */
  dispose(): void {
    this.disposed = true
    this.unsubscribe()
  }
}
