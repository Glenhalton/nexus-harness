/** What the browser half registers, when, and that it all leaves with the fiber. */

import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import { resolveSlotLabel } from '@deepseek-ai/dsh-client-ui-slots'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { RemoteError, TestRemote } from '@deepseek-ai/dsh-client-test-runtime'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { apply as settingsApply, inject as settingsInject } from '@deepseek-ai/dsh-client-ui-settings/client'
import { apply, inject } from '../src/client/index.ts'
import type { ConfigSettingsSectionInjected, ModelPreferencesFace } from '../src/client/index.ts'
import { apply as hostApply } from '../src/index.ts'

/** One Host view of a served namespace. */
function view(ns: string) {
  return { ns, schema: {}, value: {}, applies: 'live', secrets: [], revision: 0 }
}

/** @param served - namespaces the Host describes. */
async function bench(served: string[]) {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  const locale = new LocaleRuntime(ctx)
  locale.setLocale('zh')
  ctx.provide('locale', locale)
  const describeSettings = vi.fn(() => Promise.resolve({
    ok: true, value: { writable: true, hasDocument: true, namespaces: served.map(ns => view(ns)) },
  }))
  const catalog = vi.fn(() => Promise.resolve({
    ok: false, error: new RemoteError('gateway/internal', 'offline', {}),
  }))
  new TestRemote(ctx, {
    settings: { describe: describeSettings },
    modelPreferences: { catalog, refreshCatalog: catalog },
  })
  await ctx.plugin({ inject: [...settingsInject], apply: settingsApply }).await()
  return { ctx, slots: ctx.get('slots') as SlotRegistry, describeSettings, catalog }
}

/** A stored entry's inject factory, called. */
const tabFace = (entry: { inject?: unknown }) => (entry.inject as () => ModelPreferencesFace)()
const sectionFace = (entry: { inject?: unknown }) => (entry.inject as () => ConfigSettingsSectionInjected)()

/** The Settings shell's section slot, as its owner declares it. */
function declareRoot(slots: SlotRegistry): () => void {
  return slots.register({
    name: 'root',
    children: { 'settings.section': { kind: 'list', scope: 'root' } },
  } as never, () => null)
}

describe('ui-settings-config apply', () => {
  it('keeps the host Loader entry inert', () => {
    expect(hostApply).not.toThrow()
  })

  it('declares the services it uses', () => {
    expect(inject).toEqual(['slots', 'locale', 'remote', 'remote.modelPreferences', 'configForms'])
  })

  it('registers the Config section and its tab slot, and the Model Preferences tab while the namespace is served', async () => {
    const { ctx, slots } = await bench(['model-preferences'])
    declareRoot(slots)

    await ctx.plugin({ inject: [...inject], apply }).await()

    const section = slots.entries('settings.section')[0]!
    expect(section.options).toMatchObject({ id: 'config', order: 12 })
    expect(resolveSlotLabel(section.options.label)).toBe('配置')
    expect(slots.spec('settings.config.tab')).toMatchObject({ kind: 'list', scope: 'root' })

    await vi.waitFor(() => { expect(slots.entries('settings.config.tab')).toHaveLength(1) })
    const tab = slots.entries('settings.config.tab')[0]!
    expect(tab.options).toMatchObject({ id: 'model-preferences', order: 10 })
    expect(resolveSlotLabel(tab.options.label)).toBe('模型偏好')
    const face = tabFace(tab)
    expect(Object.keys(face.hooks)).toEqual(['modelPreferences'])
  })

  it('projects the tab ledger in order, following the locale', async () => {
    const { ctx, slots } = await bench(['model-preferences'])
    declareRoot(slots)
    await ctx.plugin({ inject: [...inject], apply }).await()
    await vi.waitFor(() => { expect(slots.entries('settings.config.tab')).toHaveLength(1) })

    const section = slots.entries('settings.section')[0]!
    const face = sectionFace(section)
    const listener = vi.fn()
    const unsubscribe = face.hooks.configTabs.subscribe(listener)
    const first = face.hooks.configTabs.getSnapshot()
    expect(first).toEqual([{ id: 'model-preferences', order: 10, label: '模型偏好' }])
    expect(face.hooks.configTabs.getSnapshot()).toBe(first)

    slots.register({ name: 'settings.config.tab', id: 'early', order: 1 } as never, () => null)
    slots.register({ name: 'settings.config.tab', id: 'plain' } as never, () => null)
    expect(face.hooks.configTabs.getSnapshot().map(row => row.id)).toEqual(['plain', 'early', 'model-preferences'])

    ;(ctx.get('locale') as LocaleRuntime).setLocale('en')
    expect(listener).toHaveBeenCalled()
    expect(face.hooks.configTabs.getSnapshot().at(-1)?.label).toBe('Model Preferences')
    unsubscribe()
  })

  it('shows the section without the tab while the namespace is not served', async () => {
    const { ctx, slots, describeSettings } = await bench(['shell'])
    declareRoot(slots)
    await ctx.plugin({ inject: [...inject], apply }).await()
    await vi.waitFor(() => { expect(describeSettings).toHaveBeenCalled() })

    expect(slots.entries('settings.section')).toHaveLength(1)
    expect(slots.entries('settings.config.tab')).toHaveLength(0)
  })

  it('fetches the catalog only once the tab subscribes', async () => {
    const { ctx, slots, catalog } = await bench(['model-preferences'])
    declareRoot(slots)
    await ctx.plugin({ inject: [...inject], apply }).await()
    await vi.waitFor(() => { expect(slots.entries('settings.config.tab')).toHaveLength(1) })
    expect(catalog).not.toHaveBeenCalled()

    const face = tabFace(slots.entries('settings.config.tab')[0]!)
    face.hooks.modelPreferences.subscribe(vi.fn())

    await vi.waitFor(() => {
      expect(face.hooks.modelPreferences.getSnapshot().catalog).toMatchObject({ phase: 'ready', error: 'offline' })
    })
    expect(catalog).toHaveBeenCalledOnce()

    // Retry bypasses the cache; a rejected call is logged and shown as an error.
    const logged = vi.spyOn(ctx.logger, 'error').mockImplementation(() => {})
    catalog.mockImplementationOnce(() => Promise.reject(new Error('socket closed')))
    face.retryCatalog()
    await vi.waitFor(() => {
      expect(face.hooks.modelPreferences.getSnapshot().catalog).toMatchObject({ refreshing: false, error: 'socket closed' })
    })
    expect(catalog).toHaveBeenCalledTimes(2)
    expect(logged).toHaveBeenCalledOnce()
  })

  it('collapses the section and the tab on teardown', async () => {
    const { ctx, slots } = await bench(['model-preferences'])
    declareRoot(slots)
    const fiber = ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    await vi.waitFor(() => { expect(slots.entries('settings.config.tab')).toHaveLength(1) })

    await fiber.dispose()

    expect(slots.entries('settings.section')).toHaveLength(0)
    expect(slots.entries('settings.config.tab')).toHaveLength(0)
  })
})
