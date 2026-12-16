/**
 * Pure view model of the Model Preferences tab: filtering, sorting, value
 * formatting, unavailable-pick detection, and the `visible` list a tick
 * writes. React-free and ctx-free, so the tab and its specs share one source.
 */

import type {
  ModelBadge, ModelTier, OpenRouterModel, TierThresholds, VisibleModel,
} from '@deepseek-ai/dsh-host-model-preferences/types'
import { badges, classifyTier, searchModels } from '@deepseek-ai/dsh-host-model-preferences/shared'

/** Sortable table columns. */
export type ModelSortKey =
  | 'name' | 'maker' | 'input' | 'output' | 'context' | 'maxOutput' | 'reasoning' | 'released' | 'tier'

/** Sort direction. */
export type SortDirection = 'asc' | 'desc'

/** The table's current sort. */
export interface ModelSort {
  key: ModelSortKey
  direction: SortDirection
}

/** Capability toggles; each one that is on narrows the table. */
export type CapabilityFilter = ModelBadge

/** Every filter the table offers. Empty strings mean "any". */
export interface ModelFilters {
  query: string
  maker: string
  tier: ModelTier | ''
  capabilities: readonly CapabilityFilter[]
  selectedOnly: boolean
}

/** One table row: the model plus the facts derived from it. */
export interface ModelRow {
  model: OpenRouterModel
  tier: ModelTier
  badges: readonly ModelBadge[]
  selected: boolean
}

/** Filters that keep every model. */
export const NO_FILTERS: Readonly<ModelFilters> = Object.freeze({
  query: '', maker: '', tier: '', capabilities: [], selectedOnly: false,
})

/** The table's opening sort: alphabetical by name. */
export const DEFAULT_SORT: Readonly<ModelSort> = Object.freeze({ key: 'name', direction: 'asc' })

/** Tier rank used for sorting, cheapest first. */
const TIER_RANK: Readonly<Record<ModelTier, number>> = { free: 0, cheap: 1, balanced: 2, capable: 3 }

/**
 * Derive the rows of every model.
 * @param models - the catalog in listing order.
 * @param visible - the saved picks.
 * @param thresholds - the saved tier boundaries.
 * @returns one row per model.
 */
export function buildRows(
  models: readonly OpenRouterModel[],
  visible: readonly VisibleModel[],
  thresholds: Readonly<TierThresholds>,
): ModelRow[] {
  const picked = new Set(visible.map(entry => entry.id))
  return models.map(model => ({
    model,
    tier: classifyTier(model, thresholds),
    badges: badges(model),
    selected: picked.has(model.id),
  }))
}

/**
 * Keep the rows every active filter admits.
 * @param rows - rows to filter.
 * @param filters - the active filters.
 * @returns matching rows in their original order.
 */
export function filterRows(rows: readonly ModelRow[], filters: Readonly<ModelFilters>): ModelRow[] {
  const byQuery = new Set(searchModels(rows.map(row => row.model), filters.query).map(model => model.id))
  return rows.filter(row =>
    byQuery.has(row.model.id)
    && (filters.maker === '' || row.model.maker === filters.maker)
    && (filters.tier === '' || row.tier === filters.tier)
    && filters.capabilities.every(capability => row.badges.includes(capability))
    && (!filters.selectedOnly || row.selected))
}

/**
 * The comparable value of one column; `null` sorts last in either direction.
 * @param row - the row to read.
 * @param key - the column.
 * @returns a number or string, or `null` when the fact is unknown.
 */
function sortValue(row: ModelRow, key: ModelSortKey): number | string | null {
  const { model } = row
  switch (key) {
    case 'name': return model.name.toLowerCase()
    case 'maker': return model.maker.toLowerCase()
    case 'input': return model.pricing.input
    case 'output': return model.pricing.output
    case 'context': return model.contextLength
    case 'maxOutput': return model.maxOutput
    case 'reasoning': return model.reasoning ? 1 : 0
    case 'released': return model.created
    case 'tier': return TIER_RANK[row.tier]
  }
}

/**
 * Sort rows by one column. Unknown values sit last whichever way the column
 * runs, and ties fall back to the name so the order is stable.
 * @param rows - rows to sort; not mutated.
 * @param sort - the column and direction.
 * @returns a new sorted array.
 */
export function sortRows(rows: readonly ModelRow[], sort: Readonly<ModelSort>): ModelRow[] {
  const sign = sort.direction === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => {
    const left = sortValue(a, sort.key)
    const right = sortValue(b, sort.key)
    if (left === null || right === null) {
      if (left !== right) return left === null ? 1 : -1
    } else if (left !== right) {
      return (left < right ? -1 : 1) * sign
    }
    return a.model.name.localeCompare(b.model.name) || a.model.id.localeCompare(b.model.id)
  })
}

/**
 * The next sort after a header press: the same column flips direction; a new
 * column starts ascending for text and descending for numbers, where the
 * largest value is usually the interesting one.
 * @param current - the active sort.
 * @param key - the pressed column.
 * @returns the sort to apply.
 */
export function nextSort(current: Readonly<ModelSort>, key: ModelSortKey): ModelSort {
  if (current.key === key) return { key, direction: current.direction === 'asc' ? 'desc' : 'asc' }
  return { key, direction: key === 'name' || key === 'maker' || key === 'tier' ? 'asc' : 'desc' }
}

/**
 * The makers present in the catalog, alphabetically.
 * @param models - the catalog.
 * @returns distinct maker names.
 */
export function makersOf(models: readonly OpenRouterModel[]): string[] {
  return [...new Set(models.map(model => model.maker))].sort((a, b) => a.localeCompare(b))
}

/**
 * Saved picks the catalog no longer lists. Only meaningful once a catalog has
 * loaded: with no models at all nothing is reported missing.
 * @param visible - the saved picks.
 * @param models - the live catalog.
 * @returns the ids of picks absent from the catalog.
 */
export function unavailableIds(visible: readonly VisibleModel[], models: readonly OpenRouterModel[]): Set<string> {
  if (models.length === 0) return new Set()
  const listed = new Set(models.map(model => model.id))
  return new Set(visible.filter(entry => !listed.has(entry.id)).map(entry => entry.id))
}

/**
 * The `visible` list after ticking or unticking one model. Ticking appends
 * (pick order is kept) and is a no-op for an id already present; unticking
 * drops every entry with that id.
 * @param visible - the current picks.
 * @param model - the model's id and display name.
 * @param ticked - whether the model should be shown.
 * @returns the new list, or the same array when nothing changes.
 */
export function nextVisible(
  visible: readonly VisibleModel[],
  model: { readonly id: string; readonly name: string },
  ticked: boolean,
): readonly VisibleModel[] {
  const present = visible.some(entry => entry.id === model.id)
  if (ticked) return present ? visible : [...visible, { id: model.id, name: model.name }]
  return present ? visible.filter(entry => entry.id !== model.id) : visible
}

/**
 * Format a price per 1M tokens: an em dash when unpublished, the localized
 * "Free" for zero, else dollars with two to four decimals as the size needs.
 * @param value - USD per 1M tokens, or `null`.
 * @param freeLabel - localized text for a zero price.
 * @returns display text.
 */
export function formatPrice(value: number | null, freeLabel: string): string {
  if (value === null) return '—'
  if (value === 0) return freeLabel
  const maximumFractionDigits = value < 0.01 ? 4 : value < 1 ? 3 : 2
  return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits })}`
}

/**
 * Format a token count compactly: 128K, 1M, 1.5M; an em dash when unknown.
 * @param value - tokens, or `null`.
 * @returns display text.
 */
export function formatTokens(value: number | null): string {
  if (value === null || value <= 0) return '—'
  if (value >= 1_000_000) return `${trimDecimal(value / 1_000_000)}M`
  if (value >= 1_000) return `${Math.round(value / 1_000)}K`
  return String(value)
}

/**
 * One decimal place, dropped when it is zero.
 * @param value - the number to round.
 * @returns `1`, `1.5`, …
 */
function trimDecimal(value: number): string {
  const fixed = value.toFixed(1)
  return fixed.endsWith('.0') ? fixed.slice(0, -2) : fixed
}

/**
 * Format a release time as an ISO date (locale-neutral); an em dash when
 * unknown or outside the representable date range.
 * @param created - epoch seconds, or `null`.
 * @returns `YYYY-MM-DD` or `—`.
 */
export function formatReleased(created: number | null): string {
  if (created === null) return '—'
  const date = new Date(created * 1000)
  // An implausible value (a Host predating its own bound) must not throw in render.
  return Number.isNaN(date.getTime()) ? '—' : date.toISOString().slice(0, 10)
}

/**
 * The input modalities as OpenRouter names them, joined for display.
 * @param modalities - wire modality names.
 * @returns comma-separated names, or `—` when none are listed.
 */
export function formatModalities(modalities: readonly string[]): string {
  return modalities.length === 0 ? '—' : modalities.join(', ')
}
