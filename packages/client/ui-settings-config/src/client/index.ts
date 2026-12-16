/**
 * Config settings section, browser half: a Settings navigation entry whose
 * page is an accordion of collapsible tabs registered into
 * `settings.config.tab`, plus the one tab this package ships — Model
 * Preferences, registered while the Host serves the `model-preferences`
 * namespace.
 */

// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
// Type-only: the settings domain's SlotMap merge ('settings.section',
// 'settings.config.tab') and the ctx.configForms Context merge.
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
// Type-only: the ctx.remote Context merge (remote.modelPreferences).
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import { resolveSlotLabel } from '@deepseek-ai/dsh-client-ui-slots'
import type { ModelPreferences } from '@deepseek-ai/dsh-host-model-preferences/types'
import { MODEL_PREFERENCES_NAMESPACE } from '@deepseek-ai/dsh-host-model-preferences/shared'
import { ConfigSettingsSection } from './ConfigSettingsSection.tsx'
import type { ConfigSettingsSectionInjected, ConfigSettingsTabEntry } from './ConfigSettingsSection.tsx'
import { ModelPreferencesTab } from './ModelPreferencesTab.tsx'
import { ModelPreferencesController } from './model-preferences-controller.ts'
import { en, zh } from './locales.ts'

export type { ConfigSettingsSectionInjected, ConfigSettingsSectionProps } from './ConfigSettingsSection.tsx'
export type { ModelPreferencesTabProps } from './ModelPreferencesTab.tsx'
export type { ModelPreferencesFace, ModelPreferencesState } from './model-preferences-controller.ts'
export type { ConfigSettingsLocaleKey } from './locales.ts'

/** Dictionary namespace owned by this plugin. */
const NS = 'settings.config'

/** Required services (cordis fiber inject). */
export const inject = ['slots', 'locale', 'remote', 'remote.modelPreferences', 'configForms']

/**
 * Mount the Config section and, while its namespace is served, the Model Preferences tab.
 * @param ctx - the browser plugin context.
 */
export function apply(ctx: ClientContext): void {
  const t = ctx.locale.bind(NS)
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-settings-config: dictionaries')

  let tabsVersion = -1
  let tabsRevision = -1
  let tabs: readonly ConfigSettingsTabEntry[] = []
  const sectionInjected = (): ConfigSettingsSectionInjected => ({
    hooks: {
      configTabs: {
        getSnapshot: () => {
          const version = ctx.slots.getVersion('settings.config.tab')
          const revision = ctx.locale.getSnapshot().revision
          if (version !== tabsVersion || revision !== tabsRevision) {
            tabsVersion = version
            tabsRevision = revision
            tabs = ctx.slots.entries('settings.config.tab')
              .map(entry => ({
                /* v8 ignore next -- list-slot registration requires id */
                id: entry.options.id ?? '',
                order: entry.options.order ?? 0,
                label: resolveSlotLabel(entry.options.label) ?? '',
              }))
              .sort((a, b) => a.order - b.order)
          }
          return tabs
        },
        subscribe: (listener) => {
          const offLedger = ctx.slots.subscribe('settings.config.tab', listener)
          const offLocale = ctx.locale.subscribe(listener)
          return () => {
            offLedger()
            offLocale()
          }
        },
      },
    },
  })

  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'config',
    order: 12,
    label: () => t('nav'),
    locale: NS,
    inject: sectionInjected,
    children: { 'settings.config.tab': { kind: 'list', scope: 'root' } },
  }, ConfigSettingsSection))

  ctx.effect(() => ctx.configForms.whileServed([MODEL_PREFERENCES_NAMESPACE], () => {
    const remote = ctx.remote.modelPreferences
    const controller = new ModelPreferencesController(
      ctx.configForms.get<ModelPreferences>(MODEL_PREFERENCES_NAMESPACE),
      { catalog: () => remote.catalog(), refreshCatalog: () => remote.refreshCatalog() },
      (error) => { ctx.logger.error(error) },
    )
    const off = ctx.slots.inject('settings.config.tab', () => ctx.slots.register({
      name: 'settings.config.tab',
      id: 'model-preferences',
      order: 10,
      label: () => t('mp.tab'),
      locale: NS,
      inject: () => controller.inject(),
    }, ModelPreferencesTab))
    // A reconnect may reach a new Host generation: re-read the catalog then.
    const offReset = ctx.on('connection/reset', () => { controller.reset() })
    return () => {
      offReset()
      off()
      controller.dispose()
    }
  }), 'ui-settings-config: model preferences tab')
}
