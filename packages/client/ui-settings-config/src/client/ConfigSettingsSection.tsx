/** Config settings section: an accordion of feature-owned collapsible tabs. */

import { useId, useState } from 'react'
import type {
  HostObservable, InjectFace, PropsLocale, PropsRenderSlots, PropsRuntime,
} from '@deepseek-ai/dsh-client-ui-slots'
import { IconChevronDownOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ConfigSettingsLocaleKey } from './locales.ts'
import css from './ConfigSettingsSection.module.css'

/** One tab projected from a `settings.config.tab` contribution. */
export interface ConfigSettingsTabEntry {
  id: string
  order: number
  label: string
}

/** Registration-side business face for the section. */
export interface ConfigSettingsSectionInjected {
  hooks: {
    /** Ordered, locale-aware projection of the Config tab ledger. */
    configTabs: HostObservable<readonly ConfigSettingsTabEntry[]>
  }
}

/** Props the renderer binds for the section. */
export type ConfigSettingsSectionProps =
  PropsRuntime<'settings.section'>
  & PropsLocale<'settings.config'>
  & PropsRenderSlots<'settings.config.tab'>
  & InjectFace<ConfigSettingsSectionInjected>

/**
 * Render the Config page: each contributed tab is a header button (title and
 * one-line description) over a region holding the tab's page. The first tab
 * starts open; a tab's page mounts on first opening and stays mounted while
 * collapsed so its local state survives.
 */
export function ConfigSettingsSection({ t, renderSlot, useConfigTabs }: ConfigSettingsSectionProps) {
  const baseId = useId()
  const rows = useConfigTabs(value => value)
  // `undefined` until the user toggles anything: the first tab is open by default.
  const [openIds, setOpenIds] = useState<ReadonlySet<string>>()
  const [visitedIds, setVisitedIds] = useState<ReadonlySet<string>>(() => new Set())
  const firstId = rows[0]?.id
  const open = openIds ?? new Set(firstId === undefined ? [] : [firstId])

  const toggle = (id: string): void => {
    const next = new Set(open)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setOpenIds(next)
  }

  return (
    <div className={css.section}>
      <h2 className={css.heading}>{t('title')}</h2>
      <p className={css.intro}>{t('intro')}</p>
      {rows.length === 0 ? <p className={css.empty}>{t('empty')}</p> : (
        <div className={css.tabs}>
          {rows.map((row) => {
            const expanded = open.has(row.id)
            const mounted = expanded || visitedIds.has(row.id)
            const headerId = `${baseId}-header-${row.id}`
            const panelId = `${baseId}-panel-${row.id}`
            return (
              <section key={row.id} className={css.tab} data-open={expanded ? 'true' : undefined}>
                <h3 className={css.tabHeading}>
                  <button
                    id={headerId}
                    type="button"
                    className={css.tabButton}
                    aria-expanded={expanded}
                    aria-controls={panelId}
                    onClick={() => {
                      setVisitedIds(previous => previous.has(row.id) ? previous : new Set([...previous, row.id]))
                      toggle(row.id)
                    }}
                  >
                    <span className={css.tabText}>
                      <span className={css.tabTitle}>{row.label}</span>
                      <span className={css.tabDescription}>
                        {renderSlot('settings.config.tab', { view: 'summary' }, { only: row.id })}
                      </span>
                    </span>
                    <span className={css.chevron} aria-hidden="true"><IconChevronDownOutlineRegular size={16} /></span>
                  </button>
                </h3>
                <div id={panelId} role="region" aria-labelledby={headerId} className={css.panel} hidden={!expanded}>
                  {mounted ? renderSlot('settings.config.tab', { view: 'page' }, { only: row.id }) : null}
                </div>
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Config section and Model Preferences tab copy. */
    'settings.config': ConfigSettingsLocaleKey
  }
}
