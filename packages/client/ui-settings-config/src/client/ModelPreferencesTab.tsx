/**
 * The Model Preferences tab: the user's picked models over a filterable,
 * sortable comparison table of the live OpenRouter catalog. Ticking a row
 * shows that model in the chat picker; Auto is always there.
 */

import { useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import {
  Button, Checkbox, IconSearchOutlineRegular, Input, Pill, StateDot, Tag, Toast,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ModelBadge, ModelTier } from '@deepseek-ai/dsh-host-model-preferences/types'
import { MODEL_TIERS } from '@deepseek-ai/dsh-host-model-preferences/shared'
import type { ModelPreferencesFace, ModelPreferencesState } from './model-preferences-controller.ts'
import {
  DEFAULT_SORT, NO_FILTERS, buildRows, filterRows, formatModalities, formatPrice, formatReleased, formatTokens,
  makersOf, nextSort, sortRows, unavailableIds,
  type CapabilityFilter, type ModelFilters, type ModelRow, type ModelSort, type ModelSortKey,
} from './model-preferences-view.ts'
import type { ConfigSettingsLocaleKey } from './locales.ts'
import css from './ModelPreferencesTab.module.css'

/** Props the renderer binds for the tab. */
export type ModelPreferencesTabProps =
  PropsRuntime<'settings.config.tab'>
  & PropsLocale<'settings.config'>
  & InjectFace<ModelPreferencesFace>

type T = (key: ConfigSettingsLocaleKey, params?: Record<string, unknown>) => string

/** Capability toggles in display order. */
const CAPABILITIES: readonly CapabilityFilter[] = ['vision', 'reasoning', 'long-context']

/** Sortable columns after the tick column, with their header copy. */
const COLUMNS: readonly { key: ModelSortKey; label: ConfigSettingsLocaleKey; numeric?: true }[] = [
  { key: 'name', label: 'mp.col.name' },
  { key: 'maker', label: 'mp.col.maker' },
  { key: 'tier', label: 'mp.col.tier' },
  { key: 'input', label: 'mp.col.input', numeric: true },
  { key: 'output', label: 'mp.col.output', numeric: true },
  { key: 'context', label: 'mp.col.context', numeric: true },
  { key: 'maxOutput', label: 'mp.col.maxOutput', numeric: true },
]

/** Columns after the sortable block; `inputs` is a list and does not sort. */
const TRAILING: readonly { key: ModelSortKey | 'inputs'; label: ConfigSettingsLocaleKey }[] = [
  { key: 'inputs', label: 'mp.col.inputs' },
  { key: 'reasoning', label: 'mp.col.reasoning' },
  { key: 'released', label: 'mp.col.released' },
]

const tierKey = (tier: ModelTier): ConfigSettingsLocaleKey => `mp.tier.${tier}`
const badgeKey = (badge: ModelBadge): ConfigSettingsLocaleKey => `mp.badge.${badge}`

/**
 * Render the tab's header description, or the whole tab.
 * @param props - the requested view, copy, the tab snapshot, and its actions.
 * @returns the one-line description, or the tab body.
 */
export function ModelPreferencesTab(props: ModelPreferencesTabProps) {
  if (props.view === 'summary') return props.t('mp.description')
  return <ModelPreferencesPage {...props} />
}

function ModelPreferencesPage({ t, useModelPreferences, setPicked, retryCatalog }: ModelPreferencesTabProps) {
  const state = useModelPreferences(snapshot => snapshot)
  const yoursId = useId()
  const catalogHeadingId = useId()
  const [catalogOpen, setCatalogOpen] = useState(false)
  const [seenFailures, setSeenFailures] = useState(state.writeFailures)
  const filtersRef = useRef<HTMLDivElement>(null)
  const focusSearch = useRef(false)
  const { catalog, preferences } = state
  const canWrite = state.writable && state.formStatus === 'ready'
  const missing = useMemo(
    () => unavailableIds(preferences.visible, catalog.models),
    [preferences.visible, catalog.models],
  )

  useEffect(() => {
    if (!focusSearch.current || !catalogOpen) return
    // The search box is the first field of the filter row, once it renders.
    const input = filtersRef.current?.querySelector('input')
    if (input === null || input === undefined) return
    focusSearch.current = false
    input.focus()
  })

  const count = catalog.models.length
  return (
    <div className={css.tab}>
      <div className={css.lead}>
        <p className={css.headline}>{count > 0 ? t('mp.headline', { count }) : t('mp.headlineUnknown')}</p>
        <p className={css.muted}>{t('mp.auto')}</p>
      </div>
      {!state.writable && state.formStatus === 'ready' ? <p className={css.notice}>{t('mp.readOnly')}</p> : null}

      <section className={css.block} aria-labelledby={yoursId}>
        <h4 id={yoursId} className={css.blockTitle}>{t('mp.yours')}</h4>
        {preferences.visible.length === 0 ? <p className={css.muted}>{t('mp.yoursEmpty')}</p> : (
          <ul className={css.picks}>
            {preferences.visible.map(entry => (
              <li key={entry.id} className={css.pick}>
                <span className={css.pickText}>
                  <span className={css.pickName}>
                    {entry.name}
                    {missing.has(entry.id) ? <Tag tone="warning">{t('mp.unavailable')}</Tag> : null}
                  </span>
                  <span className={css.modelId}>{entry.id}</span>
                  {missing.has(entry.id) ? <span className={css.muted}>{t('mp.unavailableHint')}</span> : null}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!canWrite}
                  aria-label={t('mp.removeNamed', { name: entry.name })}
                  onClick={() => { setPicked(entry, false) }}
                >
                  {t('mp.remove')}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div>
          <Button
            size="sm"
            variant="outline"
            aria-expanded={catalogOpen}
            onClick={() => {
              focusSearch.current = !catalogOpen
              setCatalogOpen(!catalogOpen)
            }}
          >
            {catalogOpen ? t('mp.hideCatalog') : t('mp.add')}
          </Button>
        </div>
      </section>

      {catalogOpen ? (
        <section className={css.block} aria-labelledby={catalogHeadingId}>
          <h4 id={catalogHeadingId} className={css.blockTitle}>{t('mp.catalog')}</h4>
          <CatalogRegion
            t={t}
            state={state}
            canWrite={canWrite}
            filtersRef={filtersRef}
            onPick={setPicked}
            onRetry={retryCatalog}
          />
        </section>
      ) : null}

      {state.writeFailures > seenFailures ? (
        <Toast
          key={state.writeFailures}
          text={t('mp.saveFailed')}
          holdMs={4000}
          onDone={() => { setSeenFailures(state.writeFailures) }}
        />
      ) : null}
    </div>
  )
}

function CatalogRegion({ t, state, canWrite, filtersRef, onPick, onRetry }: {
  t: T
  state: ModelPreferencesState
  canWrite: boolean
  filtersRef: RefObject<HTMLDivElement>
  onPick: ModelPreferencesFace['setPicked']
  onRetry: () => void
}) {
  const { catalog, preferences } = state
  const [filters, setFilters] = useState<ModelFilters>(NO_FILTERS)
  const [sort, setSort] = useState<ModelSort>(DEFAULT_SORT)
  const rows = useMemo(
    () => buildRows(catalog.models, preferences.visible, preferences.tiers),
    [catalog.models, preferences.visible, preferences.tiers],
  )
  const makers = useMemo(() => makersOf(catalog.models), [catalog.models])
  const shown = useMemo(() => sortRows(filterRows(rows, filters), sort), [rows, filters, sort])

  if (catalog.phase === 'loading') {
    return (
      <div className={css.center} role="status" aria-label={t('mp.loading')}>
        <StateDot state="ongoing" />
      </div>
    )
  }

  const retry = (
    <Button size="sm" variant="outline" disabled={catalog.refreshing} onClick={onRetry}>
      {catalog.refreshing ? t('mp.retrying') : t('mp.retry')}
    </Button>
  )
  if (catalog.models.length === 0) {
    return (
      <div className={css.center} role="alert">
        <p className={css.muted}>{t('mp.loadFailed')}</p>
        {retry}
      </div>
    )
  }

  const patch = (change: Partial<ModelFilters>): void => { setFilters(previous => ({ ...previous, ...change })) }
  return (
    <div className={css.catalog}>
      {catalog.stale && catalog.error !== null ? (
        <div className={css.staleRow} role="status">
          <span className={css.notice}>{t('mp.stale')}</span>
          {retry}
        </div>
      ) : null}
      <div className={css.filters} ref={filtersRef}>
        <Input
          type="search"
          icon={<IconSearchOutlineRegular size={16} />}
          placeholder={t('mp.search')}
          aria-label={t('mp.search')}
          value={filters.query}
          onChange={(event) => { patch({ query: event.target.value }) }}
        />
        <select
          className={css.select}
          aria-label={t('mp.maker')}
          value={filters.maker}
          onChange={(event) => { patch({ maker: event.target.value }) }}
        >
          <option value="">{t('mp.allMakers')}</option>
          {makers.map(maker => <option key={maker} value={maker}>{maker}</option>)}
        </select>
        <select
          className={css.select}
          aria-label={t('mp.tier')}
          value={filters.tier}
          onChange={(event) => { patch({ tier: event.target.value as ModelTier | '' }) }}
        >
          <option value="">{t('mp.allTiers')}</option>
          {MODEL_TIERS.map(tier => <option key={tier} value={tier}>{t(tierKey(tier))}</option>)}
        </select>
      </div>
      <div className={css.filters}>
        <div className={css.chips} role="group" aria-label={t('mp.capabilities')}>
          {CAPABILITIES.map((capability) => {
            const active = filters.capabilities.includes(capability)
            return (
              <Pill
                key={capability}
                active={active}
                aria-pressed={active}
                onClick={() => {
                  patch({
                    capabilities: active
                      ? filters.capabilities.filter(entry => entry !== capability)
                      : [...filters.capabilities, capability],
                  })
                }}
              >
                {t(badgeKey(capability))}
              </Pill>
            )
          })}
        </div>
        <Checkbox
          checked={filters.selectedOnly}
          label={t('mp.selectedOnly')}
          onChange={(selectedOnly) => { patch({ selectedOnly }) }}
        />
        <span className={css.count} aria-live="polite">{t('mp.count', { shown: shown.length, total: rows.length })}</span>
      </div>
      <div className={css.tableWrap}>
        <table className={css.table}>
          <thead>
            <tr>
              <th scope="col" className={css.pickCell}><span className={css.visuallyHidden}>{t('mp.col.pick')}</span></th>
              {COLUMNS.map(column => (
                <SortHeader key={column.key} t={t} column={column} sort={sort} onSort={setSort} />
              ))}
              {TRAILING.map(column => column.key === 'inputs'
                ? <th key={column.key} scope="col">{t(column.label)}</th>
                : <SortHeader key={column.key} t={t} column={{ key: column.key, label: column.label }} sort={sort} onSort={setSort} />)}
            </tr>
          </thead>
          <tbody>
            {shown.map(row => <CatalogRow key={row.model.id} t={t} row={row} canWrite={canWrite} onPick={onPick} />)}
          </tbody>
        </table>
        {shown.length === 0 ? <p className={`${css.muted} ${css.noMatch}`}>{t('mp.noMatch')}</p> : null}
      </div>
    </div>
  )
}

function SortHeader({ t, column, sort, onSort }: {
  t: T
  column: { key: ModelSortKey; label: ConfigSettingsLocaleKey; numeric?: true }
  sort: ModelSort
  onSort: (next: ModelSort) => void
}) {
  const active = sort.key === column.key
  const ariaSort = active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'
  return (
    <th scope="col" aria-sort={ariaSort} className={column.numeric === true ? css.numeric : undefined}>
      <button type="button" className={css.sortButton} onClick={() => { onSort(nextSort(sort, column.key)) }}>
        {t(column.label)}
        <span className={css.sortMark} aria-hidden="true">{active ? (sort.direction === 'asc' ? '↑' : '↓') : ''}</span>
      </button>
    </th>
  )
}

function CatalogRow({ t, row, canWrite, onPick }: {
  t: T
  row: ModelRow
  canWrite: boolean
  onPick: ModelPreferencesFace['setPicked']
}) {
  const { model } = row
  return (
    <tr data-selected={row.selected ? 'true' : undefined}>
      <td className={css.pickCell}>
        <input
          type="checkbox"
          checked={row.selected}
          disabled={!canWrite}
          aria-label={t('mp.pickNamed', { name: model.name })}
          onChange={(event) => { onPick({ id: model.id, name: model.name }, event.target.checked) }}
        />
      </td>
      <td className={css.nameCell}>
        <span className={css.pickName}>{model.name}</span>
        <span className={css.modelId}>{model.id}</span>
        {row.badges.length > 0 ? (
          <span className={css.badges}>
            {row.badges.map(badge => <Tag key={badge} tone="info">{t(badgeKey(badge))}</Tag>)}
          </span>
        ) : null}
      </td>
      <td>{model.maker}</td>
      <td><Tag tone="neutral">{t(tierKey(row.tier))}</Tag></td>
      <td className={css.numeric}>{formatPrice(model.pricing.input, t('mp.free'))}</td>
      <td className={css.numeric}>{formatPrice(model.pricing.output, t('mp.free'))}</td>
      <td className={css.numeric}>{formatTokens(model.contextLength)}</td>
      <td className={css.numeric}>{formatTokens(model.maxOutput)}</td>
      <td>{formatModalities(model.inputModalities)}</td>
      <td>{model.reasoning ? t('mp.yes') : t('mp.no')}</td>
      <td className={css.date}>{formatReleased(model.created)}</td>
    </tr>
  )
}
