/**
 * Model selection plugin, browser half — TWO entries over ONE per-session
 * directory owned by ModelDirectoryResolver (`ctx.modelDirectories`). The /model popupSelect
 * contribution and the composer's named `conversation.input.model` seat share
 * one Host-generation `session/modelCatalog` catalog, combine it with the Session's
 * durable model-selection projection, and submit through `session.selectModel`.
 * A switch made in either entry is what the other shows next. Failures
 * ride each entry's own retry surface (popup shell error/retry; seat menu
 * inline error) without forking the state. Addressed subagent sessions expose
 * neither entry because those Agent-bound RPCs would activate persisted
 * history outside the direct-parent continuation path.
 */
// Type-only: the carrier types, the forwarded Host-event face and the ctx.remote merge.
import type { ModelSelection } from '@deepseek-ai/dsh-api-session-controller/types'
import type { ModelPreferences } from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { CommandUiContract, SelectOption } from '@deepseek-ai/dsh-client-ui-commands/client'
// Type-only: pulls the ui-conversation SlotMap merge (the input.model seat).
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
// Type-only: the optional ctx.configForms Context merge (the model-preferences read).
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { MODEL_PREFERENCES_NAMESPACE } from '@deepseek-ai/dsh-host-model-preferences/shared'
import { IconDataOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ModelDirectoryState } from './directory.ts'
import { ModelDirectoryResolver } from './service.ts'
import type { ModelSelectInjected } from './slots.ts'
import { ModelSelect } from './ModelSelect.tsx'
import { en, zh, type ModelKey } from './locales.ts'
import { ModelPreferencesSource, pickerPreferencesOf, type ModelPreferencesState } from './preferences.ts'
import { buildPickerView, pickerRows, rowKey, type PickerGroupTitle, type PickerRow } from './view-model.ts'

export { ModelDirectory } from './directory.ts'
export type { ModelDirectoryState } from './directory.ts'
export { ModelDirectoryResolver } from './service.ts'
export type { ModelSelectInjected } from './slots.ts'
export type { ModelKey } from './locales.ts'
export type { ModelPreferencesState } from './preferences.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The model selection surfaces' copy (/model popup + composer seat). */
    model: ModelKey
  }
}

const BUILTIN_DESCRIPTION_KEYS: Readonly<Record<string, ModelKey>> = {
  'deepseek-official/deepseek-v4-flash': 'option.deepseekV4Flash.description',
  'deepseek-official/deepseek-v4-pro': 'option.deepseekV4Pro.description',
}

function descriptionOf(
  providerId: string,
  model: ModelDirectoryState['groups'][number]['models'][number],
  t: TranslateNS<'model'>,
): string | undefined {
  const key = BUILTIN_DESCRIPTION_KEYS[rowKey(providerId, model.id)]
  return key !== undefined && model.description === en[key] ? t(key) : model.description
}

/** The picker projection the popup renders: the shell owns search, so the query stays empty. */
function popupView(directory: ModelDirectoryState, preferences: ModelPreferencesState, t: TranslateNS<'model'>) {
  return buildPickerView({
    current: directory.current,
    defaultSelection: directory.defaultSelection,
    groups: directory.groups,
    preferences: pickerPreferencesOf(preferences),
    query: '',
    autoLabel: t('auto.label'),
  })
}

function titleOf(title: PickerGroupTitle, t: TranslateNS<'model'>): string {
  return title.kind === 'tier' ? t(`tier.${title.tier}`) : title.name
}

/**
 * Flatten the picker into popup rows; failure rows are listed for visibility
 * but never selectable. The detail names the row's heading (provider, maker,
 * or tier) so the shell's search over label and detail finds makers too.
 */
function optionsOf(directory: ModelDirectoryState, preferences: ModelPreferencesState, t: TranslateNS<'model'>): SelectOption[] {
  const view = popupView(directory, preferences, t)
  const rows: SelectOption[] = []
  const push = (row: PickerRow, heading: string): void => {
    const description = row.model === undefined ? undefined : descriptionOf(row.providerId, row.model, t)
    const markers = [
      ...row.badges.map(badge => t(`badge.${badge}`)),
      ...row.notInList ? [t('row.notInList')] : [],
    ]
    const detail = [heading, ...description === undefined ? [] : [description], ...markers].join(' · ')
    rows.push({
      id: row.key,
      label: row.kind === 'auto' ? t('auto.label') : row.name,
      detail: row.kind === 'auto' ? t('auto.detail', { model: row.name }) : detail,
      ...row.checked ? { active: true } : {},
    })
  }
  if (view.auto !== null) push(view.auto, '')
  for (const group of view.groups) {
    const heading = titleOf(group.title, t)
    for (const row of group.rows) push(row, heading)
  }
  for (const failure of directory.failures) {
    rows.push({
      id: `failure/${failure.id}`,
      label: failure.name,
      detail: t('option.loadError', { message: failure.message }),
    })
  }
  return rows
}

/**
 * Resolve a picked row back to its model selection by matching against the
 * projected rows (the same data the rows were built from — ids stay opaque).
 * Auto submits the Host default with its effort; a model row applies the
 * model's default effort unless it is the route already in use.
 * @param state - the session's directory snapshot.
 * @param preferences - the preference snapshot the rows were built from.
 * @param id - the picked row id.
 * @param t - the bound translator (Auto's label).
 * @returns the row's model selection, or undefined for failure rows / stale ids.
 */
function selectionOf(
  state: ModelDirectoryState, preferences: ModelPreferencesState, id: string, t: TranslateNS<'model'>,
): ModelSelection | undefined {
  const row = pickerRows(popupView(state, preferences, t)).find(candidate => candidate.key === id)
  if (row === undefined) return undefined
  if (row.kind === 'auto') return row.selection
  const sameRoute = state.current?.provider === row.providerId && state.current.model === row.selection.model
  const reasoningEffort = sameRoute
    ? state.current?.reasoningEffort ?? row.model?.reasoning?.defaultEffort
    : row.model?.reasoning?.defaultEffort
  return {
    provider: row.providerId,
    model: row.selection.model,
    ...reasoningEffort === undefined ? {} : { reasoningEffort },
  }
}

/** Dictionary namespace owned by this plugin. */
const NS = 'model'

/** Required services: the contribution registry, the seat's slot registry, locale, and the service's own faces. */
export const inject = ['commandUi', 'locale', 'sessions', 'slots', 'remote', 'remote.session']

/**
 * Client plugin body: mount ModelDirectoryResolver, register the `model` dictionaries,
 * then register the /model popup contribution and the composer model seat
 * over the service.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-model-selection: dictionaries')

  // Non-slot faces (the command description, the popup option builder) read
  // through the bound translate; the seat component reads the standard seat.
  const t = ctx.locale.bind(NS)

  // The composer-block reason is this plugin's own copy, read at raise time so
  // a locale change reaches the next publish.
  ctx.plugin(ModelDirectoryResolver, { blockReason: () => t('blocked.composer') })

  // The model-preferences read: optional on both ends. Without the settings
  // provider, or on a Host that does not serve the namespace, the source stays
  // unserved and both entries keep the plain provider-grouped list.
  const preferences = new ModelPreferencesSource()
  ctx.inject(['configForms'], (scope: ClientContext) => {
    scope.effect(
      () => preferences.bindForm(scope.configForms.get<ModelPreferences>(MODEL_PREFERENCES_NAMESPACE)),
      'ui-model-selection: model preferences',
    )
  })
  ctx.inject(['remote', 'remote.modelPreferences'], (scope: ClientContext) => {
    scope.effect(
      () => preferences.bindCatalog(() => scope.remote.modelPreferences.catalog()),
      'ui-model-selection: OpenRouter catalog',
    )
    scope.on('connection/reset', () => { preferences.resetCatalog() })
  })

  // Entry 1: the /model popupSelect over the shared directory.
  ctx.inject(['commandUi', 'modelDirectories'], (scope: ClientContext) => {
    const command = scope.get('commandUi') as CommandUiContract
    const models = scope.modelDirectories
    const sessions = scope.sessions
    scope.effect(() => command.register({
      name: 'model',
      label: () => t('command.label'),
      description: () => t('command.description'),
      icon: IconDataOutlineRegular,
      available: session => sessions.subagentAddress(session.sessionId) === undefined,
      ui: {
        kind: 'popupSelect',
        options: async (session) => {
          if (sessions.subagentAddress(session.sessionId) !== undefined) {
            throw new Error('model selection is unavailable for addressed subagent sessions')
          }
          preferences.ensureCatalog(true)
          return optionsOf(await models.directoryFor(session.sessionId).load(), preferences.snapshot.getSnapshot(), t)
        },
        onSelect: async (option, session) => {
          if (sessions.subagentAddress(session.sessionId) !== undefined) {
            throw new Error('model selection is unavailable for addressed subagent sessions')
          }
          const directory = models.directoryFor(session.sessionId)
          const selection = selectionOf(directory.store.getSnapshot(), preferences.snapshot.getSnapshot(), option.id, t)
          if (selection === undefined) {
            throw new Error('this provider\'s catalog failed to load — pick a model from a loaded group')
          }
          const result = await directory.select(selection)
          if (!result.ok) {
            if (result.error.code === 'session/writer-held') throw new Error(t('error.sessionInUse'))
            throw result.error
          }
        },
      },
    }), 'ui-model-selection: /model contribution')
  })

  // Entry 2: the composer's named model seat over the SAME directory.
  ctx.inject(['slots', 'modelDirectories'], (scope: ClientContext) => {
    const models = scope.modelDirectories
    const sessions = scope.sessions
    scope.slots.inject('conversation.input.model', () => scope.slots.register({
      name: 'conversation.input.model',
      locale: NS,
      inject: (sessionId): ModelSelectInjected => {
        const directory = models.directoryFor(sessionId)
        const available = sessions.subagentAddress(sessionId) === undefined
        return {
          available,
          directory: directory.store,
          load: () => {
            if (!available) return
            preferences.ensureCatalog(true)
            directory.load().catch(() => { /* surfaced on the store */ })
          },
          select: (selection: ModelSelection) => available
            ? directory.select(selection)
            : Promise.resolve(undefined),
          preferences: preferences.snapshot,
          setGroupBy: (groupBy) => { preferences.setGroupBy(groupBy) },
        }
      },
    }, ModelSelect))
  })
}
