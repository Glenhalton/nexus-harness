/** The Model Preferences controller: lazy catalog reads, Retry, and optimistic `visible` writes. */

import { describe, expect, it, vi } from 'vitest'
import type { ConfigForm, ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { ModelPreferences, OpenRouterCatalogSnapshot, OpenRouterModel } from '@deepseek-ai/dsh-host-model-preferences/types'
import { DEFAULT_MODEL_PREFERENCES } from '@deepseek-ai/dsh-host-model-preferences/shared'
import { ModelPreferencesController, type CatalogAnswer, type CatalogSource } from '../src/client/model-preferences-controller.ts'

const MODEL: OpenRouterModel = {
  id: 'openai/mini', name: 'Mini', maker: 'OpenAI', pricing: { input: 0.15, output: 0.6 },
  contextLength: 128_000, maxOutput: 16_384, inputModalities: ['text'], reasoning: false, created: null,
}

function snapshot(models: OpenRouterModel[], extra: Partial<OpenRouterCatalogSnapshot> = {}): CatalogAnswer {
  return { ok: true, value: { models, fetchedAt: 1, stale: false, error: null, ...extra } }
}

/** A config form whose writes the spec settles by hand. */
function fakeForm(initial: Partial<ModelPreferences> | null = {}) {
  const listeners = new Set<() => void>()
  let current: ConfigFormSnapshot<ModelPreferences> = {
    status: initial === null ? 'loading' : 'ready',
    value: initial === null ? undefined : { ...DEFAULT_MODEL_PREFERENCES, ...initial },
    base: undefined, user: undefined, revision: 1, writable: true, mode: 'host',
  }
  const writes: { value: unknown; settle: (accepted: boolean) => void; fail: (error: Error) => void }[] = []
  const form: ConfigForm<ModelPreferences> = {
    getSnapshot: () => current,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    mutate: () => Promise.resolve(true),
    unset: () => Promise.resolve(true),
    set: (_field, value) => new Promise<boolean>((resolve, reject) => {
      writes.push({ value, settle: resolve, fail: reject })
    }),
  }
  const publish = (next: Partial<ConfigFormSnapshot<ModelPreferences>>) => {
    current = { ...current, ...next }
    for (const listener of listeners) listener()
  }
  return { form, writes, publish, listeners }
}

function fakeRemote(first: CatalogAnswer | Error = snapshot([MODEL])) {
  const remote = {
    catalog: vi.fn(() => first instanceof Error ? Promise.reject(first) : Promise.resolve(first)),
    refreshCatalog: vi.fn(() => Promise.resolve(snapshot([MODEL]))),
  } satisfies CatalogSource
  return remote
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

describe('ModelPreferencesController', () => {
  it('reads the catalog only once the tab subscribes', async () => {
    const remote = fakeRemote()
    const controller = new ModelPreferencesController(fakeForm().form, remote, vi.fn())
    const face = controller.inject()
    expect(face.hooks.modelPreferences.getSnapshot().catalog.phase).toBe('loading')
    expect(remote.catalog).not.toHaveBeenCalled()

    const off = face.hooks.modelPreferences.subscribe(vi.fn())
    face.hooks.modelPreferences.subscribe(vi.fn())
    await flush()

    expect(remote.catalog).toHaveBeenCalledTimes(1)
    expect(face.hooks.modelPreferences.getSnapshot().catalog).toEqual({
      phase: 'ready', models: [MODEL], stale: false, error: null, refreshing: false,
    })
    off()
  })

  it('re-reads the catalog after a connection reset, dropping the older answer', async () => {
    const remote = fakeRemote()
    let release: ((answer: CatalogAnswer) => void) | undefined
    remote.catalog.mockImplementationOnce(() => new Promise<CatalogAnswer>((resolve) => { release = resolve }))
    const controller = new ModelPreferencesController(fakeForm().form, remote, vi.fn())
    const source = controller.inject().hooks.modelPreferences
    const off = source.subscribe(vi.fn())
    expect(remote.catalog).toHaveBeenCalledTimes(1)

    // The tab is open: the reset reads again at once; the stale answer is dropped.
    controller.reset()
    expect(source.getSnapshot().catalog.phase).toBe('loading')
    expect(remote.catalog).toHaveBeenCalledTimes(2)
    release?.(snapshot([{ ...MODEL, id: 'old/host' }]))
    await flush()
    expect(source.getSnapshot().catalog.models).toEqual([MODEL])

    // Closed tab: the reset defers the read to the next open.
    off()
    controller.reset()
    await flush()
    expect(remote.catalog).toHaveBeenCalledTimes(2)
    source.subscribe(vi.fn())
    expect(remote.catalog).toHaveBeenCalledTimes(3)
  })

  it('falls back to defaults before the namespace is read, then follows the form', () => {
    const { form, publish } = fakeForm(null)
    const controller = new ModelPreferencesController(form, fakeRemote(), vi.fn())
    const source = controller.inject().hooks.modelPreferences
    expect(source.getSnapshot().preferences).toEqual(DEFAULT_MODEL_PREFERENCES)
    expect(source.getSnapshot().formStatus).toBe('loading')

    publish({ status: 'ready', writable: false, value: { ...DEFAULT_MODEL_PREFERENCES, visible: [{ id: 'x/y', name: 'Y' }] } })

    expect(source.getSnapshot()).toMatchObject({ formStatus: 'ready', writable: false, preferences: { visible: [{ id: 'x/y', name: 'Y' }] } })
  })

  it('reports a failed first read as an error with no models, and Retry forces a fetch', async () => {
    const remote = fakeRemote({ ok: false, error: { message: 'offline' } })
    const controller = new ModelPreferencesController(fakeForm().form, remote, vi.fn())
    const face = controller.inject()
    face.hooks.modelPreferences.subscribe(vi.fn())
    await flush()
    expect(face.hooks.modelPreferences.getSnapshot().catalog).toMatchObject({ phase: 'ready', models: [], stale: false, error: 'offline' })

    face.retryCatalog()
    expect(face.hooks.modelPreferences.getSnapshot().catalog.refreshing).toBe(true)
    face.retryCatalog()
    await flush()

    expect(remote.refreshCatalog).toHaveBeenCalledTimes(1)
    expect(face.hooks.modelPreferences.getSnapshot().catalog).toMatchObject({ models: [MODEL], error: null, refreshing: false })
  })

  it('keeps shown models when a later read fails, marking them stale', async () => {
    const remote = fakeRemote()
    remote.refreshCatalog.mockRejectedValueOnce(new Error('socket closed'))
    const onError = vi.fn()
    const controller = new ModelPreferencesController(fakeForm().form, remote, onError)
    const face = controller.inject()
    face.hooks.modelPreferences.subscribe(vi.fn())
    await flush()

    face.retryCatalog()
    await flush()

    expect(onError).toHaveBeenCalledOnce()
    expect(face.hooks.modelPreferences.getSnapshot().catalog).toMatchObject({ models: [MODEL], stale: true, error: 'socket closed' })
  })

  it('reports a non-Error rejection by its text', async () => {
    const remote = fakeRemote()
    // oxlint-disable-next-line typescript/prefer-promise-reject-errors -- the non-Error rejection is the scenario under test
    remote.catalog.mockImplementationOnce(() => Promise.reject('plain'))
    const controller = new ModelPreferencesController(fakeForm().form, remote, vi.fn())
    const source = controller.inject().hooks.modelPreferences
    source.subscribe(vi.fn())
    await flush()
    expect(source.getSnapshot().catalog.error).toBe('plain')
  })

  it('passes a served stale copy and its error straight through', async () => {
    const remote = fakeRemote(snapshot([MODEL], { stale: true, error: 'HTTP 503' }))
    const controller = new ModelPreferencesController(fakeForm().form, remote, vi.fn())
    const source = controller.inject().hooks.modelPreferences
    source.subscribe(vi.fn())
    await flush()
    expect(source.getSnapshot().catalog).toMatchObject({ models: [MODEL], stale: true, error: 'HTTP 503' })
  })

  it('shows a tick at once and writes the whole visible list', async () => {
    const { form, writes, publish } = fakeForm({ visible: [{ id: 'a/1', name: 'One' }] })
    const controller = new ModelPreferencesController(form, fakeRemote(), vi.fn())
    const face = controller.inject()

    face.setPicked({ id: 'openai/mini', name: 'Mini' }, true)

    const expected = [{ id: 'a/1', name: 'One' }, { id: 'openai/mini', name: 'Mini' }]
    expect(face.hooks.modelPreferences.getSnapshot().preferences.visible).toEqual(expected)
    expect(writes.map(write => write.value)).toEqual([expected])

    publish({ value: { ...DEFAULT_MODEL_PREFERENCES, visible: expected } })
    writes[0]!.settle(true)
    await flush()
    expect(face.hooks.modelPreferences.getSnapshot()).toMatchObject({ preferences: { visible: expected }, writeFailures: 0 })
  })

  it('does not write a tick that changes nothing', () => {
    const { form, writes } = fakeForm({ visible: [{ id: 'a/1', name: 'One' }] })
    const controller = new ModelPreferencesController(form, fakeRemote(), vi.fn())
    controller.inject().setPicked({ id: 'a/1', name: 'One' }, true)
    expect(writes).toHaveLength(0)
  })

  it('reverts to the Host value and counts a failure when a write is refused or throws', async () => {
    const { form, writes } = fakeForm({ visible: [] })
    const onError = vi.fn()
    const controller = new ModelPreferencesController(form, fakeRemote(), onError)
    const face = controller.inject()
    const source = face.hooks.modelPreferences

    face.setPicked({ id: 'openai/mini', name: 'Mini' }, true)
    writes[0]!.settle(false)
    await flush()
    expect(source.getSnapshot()).toMatchObject({ preferences: { visible: [] }, writeFailures: 1 })

    face.setPicked({ id: 'openai/mini', name: 'Mini' }, true)
    writes[1]!.fail(new Error('transport'))
    await flush()
    expect(onError).toHaveBeenCalledOnce()
    expect(source.getSnapshot()).toMatchObject({ preferences: { visible: [] }, writeFailures: 2 })
  })

  it('lets only the latest of overlapping writes settle the view', async () => {
    const { form, writes, publish } = fakeForm({ visible: [] })
    const controller = new ModelPreferencesController(form, fakeRemote(), vi.fn())
    const face = controller.inject()
    const source = face.hooks.modelPreferences

    face.setPicked({ id: 'a/1', name: 'One' }, true)
    face.setPicked({ id: 'b/2', name: 'Two' }, true)
    const both = [{ id: 'a/1', name: 'One' }, { id: 'b/2', name: 'Two' }]
    expect(writes[1]!.value).toEqual(both)

    // The first write's refusal is superseded: the view keeps the second tick.
    writes[0]!.settle(false)
    await flush()
    expect(source.getSnapshot()).toMatchObject({ preferences: { visible: both }, writeFailures: 0 })

    publish({ value: { ...DEFAULT_MODEL_PREFERENCES, visible: both } })
    writes[1]!.settle(true)
    await flush()
    expect(source.getSnapshot().preferences.visible).toEqual(both)
  })

  it('stops following the form once disposed', () => {
    const { form, listeners, publish } = fakeForm({ visible: [] })
    const controller = new ModelPreferencesController(form, fakeRemote(), vi.fn())
    const source = controller.inject().hooks.modelPreferences
    controller.dispose()
    expect(listeners.size).toBe(0)
    publish({ writable: false })
    expect(source.getSnapshot().writable).toBe(true)
  })

  it('drops a catalog answer that lands after disposal', async () => {
    const remote = fakeRemote()
    const controller = new ModelPreferencesController(fakeForm().form, remote, vi.fn())
    const source = controller.inject().hooks.modelPreferences
    source.subscribe(vi.fn())
    controller.dispose()
    await flush()
    expect(source.getSnapshot().catalog.phase).toBe('loading')
  })
})
