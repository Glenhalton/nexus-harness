/**
 * OpenRouter ids the Host keeps serving after they are unticked. A chat may
 * still select a model the user removed from the picker list; dropping its
 * route supplement would turn that chat's next turn into `UNKNOWN_MODEL`.
 * Every ticked id is therefore retained the moment the Host observes the
 * tick, persisted beside the settings document, and served until a fresh
 * OpenRouter listing no longer publishes it (at which point no request for
 * it can succeed anyway).
 *
 * @module dsh-host-model-preferences/retained
 */

import { readFile } from 'node:fs/promises'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import type { VisibleModel } from './types.ts'

/** On-disk format version; a mismatching file is ignored. */
const RETAINED_VERSION = 1

/** Construction options. */
export interface RetainedModelsOptions {
  /** Absolute file path; absent keeps the list in memory only. */
  file?: string
  /** Receives non-fatal file failures. */
  onError?: (error: unknown) => void
}

/** Parse a retained-list file; malformed entries are skipped, a malformed file is empty. */
function parseRetained(value: unknown): VisibleModel[] {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return []
  const file = value as Record<string, unknown>
  if (file['version'] !== RETAINED_VERSION || !Array.isArray(file['models'])) return []
  const models: VisibleModel[] = []
  for (const raw of file['models'] as readonly unknown[]) {
    if (raw === null || typeof raw !== 'object') continue
    const { id, name } = raw as Record<string, unknown>
    if (typeof id === 'string' && id !== '' && typeof name === 'string') models.push({ id, name })
  }
  return models
}

/** The sticky set of OpenRouter ids the `openrouter` route keeps serving. */
export class RetainedModels {
  private readonly models = new Map<string, string>()
  private diskRead: Promise<void> | undefined
  private writing: Promise<void> = Promise.resolve()
  /** Bumped on every membership or name change; a memo key for derived snapshots. */
  revision = 0

  /** @param options - the optional backing file and error sink. */
  constructor(private readonly options: RetainedModelsOptions = {}) {}

  /**
   * Merge the backing file into memory once; later calls share the first read.
   * @returns after the read settles.
   */
  load(): Promise<void> {
    this.diskRead ??= this.readDisk()
    return this.diskRead
  }

  /** Retained models in insertion order. */
  list(): VisibleModel[] {
    return [...this.models].map(([id, name]) => ({ id, name }))
  }

  /**
   * Retain every ticked model, refreshing a stored name that changed.
   * @param visible - the current ticks.
   * @returns whether the retained set changed (and was persisted).
   */
  retain(visible: readonly VisibleModel[]): boolean {
    let changed = false
    for (const { id, name } of visible) {
      if (this.models.get(id) === name) continue
      this.models.set(id, name)
      changed = true
    }
    if (changed) this.commit()
    return changed
  }

  /**
   * Forget retained ids a fresh listing no longer publishes, except current ticks.
   * @param listed - ids of a fresh, successful OpenRouter listing.
   * @param visible - current ticks, never pruned.
   * @returns whether anything was pruned.
   */
  prune(listed: ReadonlySet<string>, visible: readonly VisibleModel[]): boolean {
    const ticked = new Set(visible.map(model => model.id))
    let changed = false
    for (const id of [...this.models.keys()]) {
      if (listed.has(id) || ticked.has(id)) continue
      this.models.delete(id)
      changed = true
    }
    if (changed) this.commit()
    return changed
  }

  /**
   * Resolve after every write queued so far settles (tests, disposal).
   * @returns the write queue's tail.
   */
  flushed(): Promise<void> {
    return this.writing
  }

  private commit(): void {
    this.revision += 1
    const file = this.options.file
    if (file === undefined) return
    // Serialized so an older snapshot never lands after a newer one.
    this.writing = this.writing.then(async () => {
      // Never overwrite entries the file holds but memory has not merged yet.
      await this.load()
      const content = JSON.stringify({ version: RETAINED_VERSION, models: this.list() })
      await writeFileAtomic(file, content, { mode: 0o600, dirMode: 0o700 })
    }).catch((error: unknown) => { this.options.onError?.(error) })
  }

  private async readDisk(): Promise<void> {
    const file = this.options.file
    if (file === undefined) return
    let parsed: VisibleModel[]
    try {
      parsed = parseRetained(JSON.parse(await readFile(file, 'utf8')))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.options.onError?.(error)
      return
    }
    let changed = false
    // Memory wins on names: it reflects a newer tick than the file.
    for (const { id, name } of parsed) {
      if (this.models.has(id)) continue
      this.models.set(id, name)
      changed = true
    }
    if (changed) this.revision += 1
  }
}
