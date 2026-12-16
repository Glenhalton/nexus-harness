/**
 * Pure picker projection shared by the composer seat and the /model popup:
 * the pinned Auto row, the OpenRouter visibility filter, maker or tier
 * grouping, capability badges, and search. Locale-free — group titles carry
 * the maker's display name, the provider's name, or a tier key the surface
 * translates.
 */
import type {
  ModelBadge, ModelCatalogModel, ModelGroupBy, ModelPreferences, ModelProviderGroup, ModelSelection,
  ModelTier, OpenRouterModel,
} from '@deepseek-ai/dsh-api-remotes/client'
import {
  MODEL_TIERS, OPENROUTER_ROUTE, badges, classifyTier, makerOf, searchModels,
} from '@deepseek-ai/dsh-host-model-preferences/shared'

/** The served `model-preferences` namespace plus the optional OpenRouter listing. */
export interface PickerPreferences {
  /** The namespace's accepted value. */
  readonly preferences: Readonly<ModelPreferences>
  /** OpenRouter listing by model id; `null` when the catalog Remote is absent, failing, or empty. */
  readonly catalog: ReadonlyMap<string, OpenRouterModel> | null
}

/** Inputs of one picker projection. */
export interface PickerInput {
  /** The effective session selection; `null` before the directory resolves. */
  readonly current: ModelSelection | null
  /** The Host default the Auto row selects; `null` before the directory resolves. */
  readonly defaultSelection: ModelSelection | null
  /** Loaded provider groups in Host order. */
  readonly groups: readonly ModelProviderGroup[]
  /** Served preferences; `null` keeps the plain provider-grouped list without Auto. */
  readonly preferences: PickerPreferences | null
  /** User-typed search text; empty keeps every row. */
  readonly query: string
  /** Localized Auto label, which the search also matches. */
  readonly autoLabel: string
}

/** One selectable picker row. */
export interface PickerRow {
  /** Opaque row key: `auto`, or `<provider>/<model>`. */
  readonly key: string
  readonly kind: 'auto' | 'model'
  /** The complete selection the row submits, carrying the model's default effort. */
  readonly selection: ModelSelection
  readonly providerId: string
  readonly providerName: string
  /** The model's display name (for Auto, the default model's name). */
  readonly name: string
  /** The catalog entry behind the row, when the groups list it. */
  readonly model: ModelCatalogModel | undefined
  /** Capability badges from the OpenRouter listing; empty without metadata. */
  readonly badges: readonly ModelBadge[]
  /** An OpenRouter model shown only because the session uses it. */
  readonly notInList: boolean
  /** Whether the row is the value in use; at most one row is checked. */
  readonly checked: boolean
}

/** What a group heading names. */
export type PickerGroupTitle =
  | { readonly kind: 'provider'; readonly name: string }
  | { readonly kind: 'maker'; readonly name: string }
  | { readonly kind: 'tier'; readonly tier: ModelTier }

/** One non-empty heading and its rows. */
export interface PickerGroup {
  readonly key: string
  readonly title: PickerGroupTitle
  readonly rows: readonly PickerRow[]
}

/** The projected picker. */
export interface PickerView {
  /** The pinned Auto row; `null` without served preferences, a resolved default, or a query match. */
  readonly auto: PickerRow | null
  /** Non-empty groups after filtering, in display order. */
  readonly groups: readonly PickerGroup[]
  /** The active grouping; `null` when preferences are not served (no switcher). */
  readonly groupBy: ModelGroupBy | null
  /** Whether nothing is ticked, so the surface points at Settings → Config. */
  readonly addModelsHint: boolean
  /** Whether a non-empty query matched no row. */
  readonly noMatch: boolean
}

/**
 * Stable row key of one provider model; resolved by lookup, never parsed.
 * @param providerId - provider route id.
 * @param modelId - provider-owned model id.
 * @returns the opaque key.
 */
export function rowKey(providerId: string, modelId: string): string {
  return `${providerId}/${modelId}`
}

/** Key of the pinned Auto row; never collides with a `<provider>/<model>` key. */
export const AUTO_ROW_KEY = 'auto'

function sameModel(left: ModelSelection | null, right: ModelSelection | null): boolean {
  return left !== null && right !== null && left.provider === right.provider && left.model === right.model
}

function withEffort(providerId: string, model: ModelCatalogModel, effort?: string): ModelSelection {
  const reasoningEffort = effort ?? model.reasoning?.defaultEffort
  return { provider: providerId, model: model.id, ...reasoningEffort === undefined ? {} : { reasoningEffort } }
}

/**
 * Project the directory into picker rows.
 *
 * Without served preferences the provider groups pass through unchanged (no
 * Auto, no switcher). With them, the OpenRouter route shows only ticked ids the
 * Host lists — and, when the live listing is known, that it still lists — plus
 * the session's own model marked {@link PickerRow.notInList} — even when the
 * route does not list it, named from the stored tick, the listing, or its id
 * (such a row has no {@link PickerRow.model}); its rows are
 * regrouped by maker or tier in place of the route's group. Other routes keep
 * their provider group. Search runs last over name, id, and maker (the provider
 * name outside OpenRouter); Auto matches its label and the default model.
 * @param input - directory facts, preferences, and the query.
 * @returns the rows and headings to render.
 */
export function buildPickerView(input: PickerInput): PickerView {
  const { current, defaultSelection, groups, preferences, query } = input
  const nameOf = (selection: ModelSelection): { name: string; model: ModelCatalogModel | undefined; providerName: string } => {
    const group = groups.find(candidate => candidate.id === selection.provider)
    const model = group?.models.find(candidate => candidate.id === selection.model)
    return { name: model?.name ?? selection.model, model, providerName: group?.name ?? selection.provider }
  }

  let auto: PickerRow | null = null
  if (preferences !== null && defaultSelection !== null) {
    const resolved = nameOf(defaultSelection)
    auto = {
      key: AUTO_ROW_KEY,
      kind: 'auto',
      selection: resolved.model === undefined
        ? { ...defaultSelection }
        : withEffort(defaultSelection.provider, resolved.model, defaultSelection.reasoningEffort),
      providerId: defaultSelection.provider,
      providerName: resolved.providerName,
      name: resolved.name,
      model: resolved.model,
      badges: [],
      notInList: false,
      checked: sameModel(current, defaultSelection),
    }
  }
  const autoChecked = auto?.checked === true

  const rowOf = (group: ModelProviderGroup, model: ModelCatalogModel, notInList: boolean): PickerRow => {
    const listed = preferences?.catalog?.get(model.id)
    return {
      key: rowKey(group.id, model.id),
      kind: 'model',
      selection: withEffort(group.id, model),
      providerId: group.id,
      providerName: group.name,
      name: model.name,
      model,
      badges: group.id === OPENROUTER_ROUTE && listed !== undefined ? badges(listed) : [],
      notInList,
      checked: !autoChecked && sameModel(current, { provider: group.id, model: model.id }),
    }
  }

  const terms = query.trim()
  const matches = (rows: readonly PickerRow[], maker: (row: PickerRow) => string): PickerRow[] => terms === ''
    ? [...rows]
    : searchModels(rows.map(row => ({ id: row.model?.id ?? row.selection.model, name: row.name, maker: maker(row), row })), terms)
      .map(entry => entry.row)

  /**
   * The session's OpenRouter model when the Host groups do not list it (an
   * unticked id the Host stopped serving, or a route whose catalog failed):
   * still rendered, so the selection is never silently hidden or changed.
   */
  const unlistedCurrent = (group: ModelProviderGroup | undefined, ticked: ReadonlySet<string>): PickerRow | undefined => {
    if (preferences === null || current === null || current.provider !== OPENROUTER_ROUTE) return undefined
    if (group?.models.some(model => model.id === current.model) === true) return undefined
    const listed = preferences.catalog?.get(current.model)
    const stored = preferences.preferences.visible.find(entry => entry.id === current.model)
    return {
      key: rowKey(OPENROUTER_ROUTE, current.model),
      kind: 'model',
      selection: { ...current },
      providerId: OPENROUTER_ROUTE,
      providerName: group?.name ?? OPENROUTER_ROUTE,
      name: stored !== undefined && stored.name !== '' ? stored.name : listed?.name ?? current.model,
      model: undefined,
      badges: listed === undefined ? [] : badges(listed),
      notInList: !ticked.has(current.model),
      checked: !autoChecked,
    }
  }

  const built: PickerGroup[] = []
  const openRouterRows = (group: ModelProviderGroup | undefined, prefs: PickerPreferences): void => {
    const ticked = new Set(prefs.preferences.visible.map(entry => entry.id))
    const live = prefs.catalog
    const shown: PickerRow[] = []
    for (const model of group?.models ?? []) {
      const inUse = sameModel(current, { provider: OPENROUTER_ROUTE, model: model.id })
      const listed = ticked.has(model.id) && (live === null || live.has(model.id))
      if (group !== undefined && (listed || inUse)) shown.push(rowOf(group, model, !ticked.has(model.id)))
    }
    const extra = unlistedCurrent(group, ticked)
    if (extra !== undefined) shown.push(extra)
    const rows = matches(shown, row => makerOf(row.selection.model))
    if (prefs.preferences.groupBy === 'tier') {
      for (const tier of MODEL_TIERS) {
        const inTier = rows.filter(row =>
          classifyTier(live?.get(row.selection.model) ?? {}, prefs.preferences.tiers) === tier)
        if (inTier.length > 0) built.push({ key: `tier:${tier}`, title: { kind: 'tier', tier }, rows: inTier })
      }
    } else {
      const makers = [...new Set(rows.map(row => makerOf(row.selection.model)))]
        .sort((left, right) => left.localeCompare(right))
      for (const maker of makers) {
        built.push({
          key: `maker:${maker}`,
          title: { kind: 'maker', name: maker },
          rows: rows.filter(row => makerOf(row.selection.model) === maker),
        })
      }
    }
  }
  let openRouterSeen = false
  for (const group of groups) {
    if (preferences === null || group.id !== OPENROUTER_ROUTE) {
      const rows = matches(group.models.map(model => rowOf(group, model, false)), () => group.name)
      if (rows.length > 0) built.push({ key: `provider:${group.id}`, title: { kind: 'provider', name: group.name }, rows })
      continue
    }
    openRouterSeen = true
    openRouterRows(group, preferences)
  }
  // The route listed nothing this generation (or failed): the session's own
  // OpenRouter model still appears, after the loaded providers.
  if (preferences !== null && !openRouterSeen && current?.provider === OPENROUTER_ROUTE) {
    openRouterRows(undefined, preferences)
  }

  const autoShown = auto !== null && (terms === ''
    || searchModels([{ id: auto.selection.model, name: `${input.autoLabel}\n${AUTO_ROW_KEY}\n${auto.name}`, maker: auto.providerName }], terms).length > 0)
    ? auto
    : null
  return {
    auto: autoShown,
    groups: built,
    groupBy: preferences === null ? null : preferences.preferences.groupBy,
    addModelsHint: preferences !== null && preferences.preferences.visible.length === 0 && terms === '',
    noMatch: terms !== '' && autoShown === null && built.length === 0,
  }
}

/**
 * Every row in display order: Auto first, then each group's rows.
 * @param view - a projected picker.
 * @returns the flat row list.
 */
export function pickerRows(view: PickerView): PickerRow[] {
  return [...view.auto === null ? [] : [view.auto], ...view.groups.flatMap(group => group.rows)]
}
