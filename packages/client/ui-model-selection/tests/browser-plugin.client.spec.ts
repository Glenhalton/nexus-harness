/**
 * ui-model-selection browser half on a real cordis Context with fake command/slots/
 * connection faces and real session scopes: the plugin mounts ModelDirectoryResolver
 * as `models`, the /model contribution and the conversation.input.model
 * seat both register, and BOTH entries resolve the SAME per-session
 * directory through the service — a selection submitted through the seat's
 * inject face is the current the popup's next options pass marks active
 * (and the reverse), the one-shared-state contract of the dual entry.
 * Scope disposal drops the directory (HMR safety).
 */
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import { createScope } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { RemoteError, TestRemote } from '@deepseek-ai/dsh-client-test-runtime'
import type { ModelSelection, ModelSelectionProjection } from '@deepseek-ai/dsh-api-session-controller/types'
import type { CommandContribution, PopupSelectSpec, SelectOption } from '@deepseek-ai/dsh-client-ui-commands/client'
import type { ModelPreferences } from '@deepseek-ai/dsh-api-remotes/client'
import type { ModelSelectInjected } from '../src/client/slots.ts'
import { apply, inject } from '../src/client/index.ts'
import { zh } from '../src/client/locales.ts'

const sid = (k: string): SessionId => k as SessionId

const GROUPS = [{
  id: 'deepseek-official',
  name: 'DeepSeek',
  models: [
    {
      id: 'deepseek-v4-flash',
      name: 'DeepSeek-V4-Flash',
      description: 'Fast, efficient, and economical; suited to focused, routine, or parallel tasks.',
      reasoning: {
        efforts: [
          { id: 'off', name: 'Off' },
          { id: 'high', name: 'High' },
          { id: 'max', name: 'Max' },
        ],
        defaultEffort: 'high',
      },
    },
    {
      id: 'deepseek-v4-pro',
      name: 'DeepSeek-V4-Pro',
      description: 'Stronger agentic coding, knowledge, and difficult reasoning; suited to complex or quality-critical tasks at higher cost.',
      reasoning: {
        efforts: [
          { id: 'off', name: 'Off' },
          { id: 'high', name: 'High' },
          { id: 'max', name: 'Max' },
        ],
        defaultEffort: 'high',
      },
    },
  ],
}, {
  id: 'external',
  name: 'External Provider',
  models: [{
    id: 'deepseek-v4-flash',
    name: 'External Flash',
    description: 'Provider-authored description.',
  }],
}]

const OPENROUTER_GROUP = {
  id: 'openrouter',
  name: 'OpenRouter',
  models: [
    { id: 'anthropic/claude-sonnet-4.5', name: 'Claude Sonnet 4.5' },
    { id: 'openai/gpt-5', name: 'GPT-5' },
  ],
}

/** A served `model-preferences` namespace and its OpenRouter listing, for benches that mount them. */
interface PreferencesBench {
  value: ModelPreferences
  catalog: () => Promise<unknown>
}

/** Boot the plugin over fake faces + a stateful fake host (current moves on selectModel). */
async function bench(locale: 'zh' | 'en' = 'zh', served?: PreferencesBench) {
  const ctx = new Context()
  let defaultSelection: ModelSelection = { provider: 'deepseek-official', model: 'deepseek-v4-flash' }
  let selected = defaultSelection
  const calls = { models: 0, select: 0 }
  const projections = new Map<SessionId, SnapshotStore<ModelSelectionProjection | undefined>>()
  // Whether the Host reports an adapter for the current route; the composer
  // block follows this, never catalog membership.
  let routable = true
  let selectionFailure: RemoteError<'session/writer-held'> | undefined
  const sessionRemote = {
    modelCatalog: () => {
      calls.models += 1
      return Promise.resolve({
        ok: true as const,
        value: {
          default: defaultSelection,
          routableProviders: routable ? ['deepseek-official'] : [],
          groups: served === undefined ? GROUPS : [...GROUPS, OPENROUTER_GROUP],
          failures: [],
        },
      })
    },
    selectModel: (payload: { sessionId: SessionId; provider: string; model: string; reasoningEffort?: string }) => {
      calls.select += 1
      if (selectionFailure !== undefined) return Promise.resolve({ ok: false as const, error: selectionFailure })
      selected = {
        provider: payload.provider,
        model: payload.model,
        ...payload.reasoningEffort === undefined
          ? {}
          : { reasoningEffort: payload.reasoningEffort },
      }
      projections.get(payload.sessionId)?.set({ lastUsed: null, next: selected })
      return Promise.resolve({ ok: true as const, value: { selected } })
    },
  }
  const remote = Object.assign(new TestRemote(ctx), { session: sessionRemote })
  ctx.reflect.provide('remote.session', sessionRemote)
  const groupByWrites: string[] = []
  if (served !== undefined) {
    const preferencesRemote = { catalog: served.catalog }
    Object.assign(remote, { modelPreferences: preferencesRemote })
    ctx.reflect.provide('remote.modelPreferences', preferencesRemote)
    const form = createSnapshotStore({ status: 'ready' as const, value: served.value })
    ctx.provide('configForms', {
      get: (namespace: string) => {
        expect(namespace).toBe('model-preferences')
        return {
          getSnapshot: () => form.getSnapshot(),
          subscribe: (listener: () => void) => form.subscribe(listener),
          set: (field: string, value: string) => {
            groupByWrites.push(`${field}=${value}`)
            form.set({ status: 'ready', value: { ...form.getSnapshot().value, groupBy: value as 'maker' | 'tier' } })
            return Promise.resolve(true)
          },
        }
      },
    })
  }
  const blocks = new Map<SessionId, { reason: string } | undefined>()
  ctx.provide('conversation', {
    blocks: {
      set: (id: SessionId, block: { reason: string } | undefined) => { blocks.set(id, block) },
    },
  })
  let contribution: CommandContribution | undefined
  ctx.provide('commandUi', {
    register(c: CommandContribution) {
      contribution = c
      return () => { contribution = undefined }
    },
  })
  const seats = new Map<string, {
    inject: ((sessionId: SessionId) => ModelSelectInjected) | undefined
    locale: string | undefined
  }>()
  ctx.provide('slots', {
    inject(_name: string, callback: () => () => void) { return callback() },
    register(options: { name: string; locale?: string; inject?: (sessionId: SessionId) => ModelSelectInjected }) {
      seats.set(options.name, { inject: options.inject, locale: options.locale })
      return () => { seats.delete(options.name) }
    },
  })
  const localeRuntime = new LocaleRuntime(ctx)
  // There is no jsdom `window` in this lane, so browser-language detection
  // never runs. Each bench states the locale its assertions require.
  localeRuntime.setLocale(locale)
  ctx.provide('locale', localeRuntime)
  const scopes = new Map<SessionId, Context>()
  const bindings = new Map<SessionId, {
    sessionId: SessionId
    session: { sessionId: SessionId; projections: { faceOf: () => SnapshotStore<ModelSelectionProjection | undefined> } }
    ctx: Context
  }>()
  const addressed = new Set<SessionId>()
  ctx.provide('sessions', {
    scope: (id: SessionId) => scopes.get(id),
    binding: (id: SessionId) => bindings.get(id),
    subagentAddress: (id: SessionId) => addressed.has(id)
      ? { parentSessionId: sid('parent'), childSessionId: id, mode: 'continuable' as const }
      : undefined,
  })
  const fiber = ctx.plugin({ inject: [...inject], apply })
  await fiber.await()
  await ctx.plugin(function probe() {}).await()
  const mint = (key: string) => {
    const id = sid(key)
    const handle = createScope(ctx, id)
    scopes.set(id, handle.ctx)
    const projection = createSnapshotStore<ModelSelectionProjection | undefined>({
      lastUsed: null,
      next: null,
    })
    projections.set(id, projection)
    const binding = {
      sessionId: id,
      session: { sessionId: id, projections: { faceOf: () => projection } },
      ctx: handle.ctx,
    }
    bindings.set(id, binding)
    handle.ctx.effect(() => () => {
      if (bindings.get(id) === binding) bindings.delete(id)
    })
    return { ...handle, projection }
  }
  return {
    ctx, fiber, mint, calls, remote, groupByWrites,
    contribution: () => contribution!,
    popup: (): PopupSelectSpec => {
      const ui = contribution!.ui
      if (ui.kind !== 'popupSelect') throw new Error('expected the popupSelect kind')
      return ui
    },
    seat: () => seats.get('conversation.input.model')!,
    hostCurrent: () => selected,
    rejectSelection: () => {
      selectionFailure = new RemoteError('session/writer-held', 'writer held', { sessionId: sid('owned') })
    },
    setHostCurrent: (selection: ModelSelection) => { defaultSelection = selection },
    setProjected: (id: SessionId, value: ModelSelectionProjection) => { projections.get(id)?.set(value) },
    address: (id: SessionId) => { addressed.add(id) },
    setRoutable: (next: boolean) => { routable = next },
    blockOf: (key: string) => blocks.get(sid(key)),
  }
}

const projection = (id: string) => ({ sessionId: sid(id) })

describe('ui-model-selection dual entry', () => {
  it('carries writer contention to the model seat and localizes the command failure', async () => {
    const b = await bench()
    b.mint('owned')
    const input = projection('owned')
    const options = await b.popup().options(input, new AbortController().signal)
    b.rejectSelection()
    await expect(b.popup().onSelect(options[0]!, input)).rejects.toThrow(zh['error.sessionInUse'])
    expect(b.ctx.modelDirectories.directoryFor(sid('owned')).store.getSnapshot()).toMatchObject({
      status: 'error', error: 'session/writer-held: writer held',
    })
  })

  it('registers the /model contribution and the composer model seat', async () => {
    const b = await bench()
    expect(b.contribution().name).toBe('model')
    expect(b.contribution().ui.kind).toBe('popupSelect')
    expect(b.seat().inject).toBeTypeOf('function')
    // Copy rides the standard locale seat.
    expect(b.seat().locale).toBe('model')
  })

  it('localizes built-in descriptions and preserves external provider descriptions', async () => {
    const b = await bench()
    b.mint('s1')
    const options = await b.popup().options(projection('s1'), new AbortController().signal)
    expect(options.map((o: SelectOption) => o.label)).toEqual([
      'DeepSeek-V4-Flash', 'DeepSeek-V4-Pro', 'External Flash',
    ])
    expect(options[0]).toMatchObject({
      active: true,
      detail: 'DeepSeek · 快速、高效且经济；适合目标明确、常规或并行任务。',
    })
    expect(options[1]?.detail)
      .toBe('DeepSeek · 更强的自主编码、知识与复杂推理能力；适合复杂或质量优先的任务，但成本更高。')
    expect(options[2]?.detail).toBe('External Provider · Provider-authored description.')
    expect(options[1]?.active).toBeUndefined()
  })

  it('keeps built-in descriptions unchanged in English', async () => {
    const b = await bench('en')
    b.mint('s1')
    const options = await b.popup().options(projection('s1'), new AbortController().signal)
    expect(options[0]?.detail)
      .toBe('DeepSeek · Fast, efficient, and economical; suited to focused, routine, or parallel tasks.')
    expect(options[1]?.detail)
      .toBe('DeepSeek · Stronger agentic coding, knowledge, and difficult reasoning; suited to complex or quality-critical tasks at higher cost.')
  })

  it('a seat selection is the current the popup marks active next — one shared state', async () => {
    const b = await bench()
    b.mint('s1')
    const seatFace = b.seat().inject!(sid('s1'))
    // Switch through the SEAT entry.
    expect(await seatFace.select({
      provider: 'deepseek-official',
      model: 'deepseek-v4-pro',
      reasoningEffort: 'max',
    })).toEqual({ ok: true, value: undefined })
    expect(b.hostCurrent()).toEqual({
      provider: 'deepseek-official',
      model: 'deepseek-v4-pro',
      reasoningEffort: 'max',
    })
    expect(seatFace.directory.getSnapshot().current).toEqual({
      provider: 'deepseek-official',
      model: 'deepseek-v4-pro',
      reasoningEffort: 'max',
    })
    // The POPUP's next options pass reflects it without a seat-side reload.
    const options = await b.popup().options(projection('s1'), new AbortController().signal)
    expect(options.find((o: SelectOption) => o.label === 'DeepSeek-V4-Pro')).toMatchObject({ active: true })
  })

  it('a popup selection lands on the seat store — the reverse direction of the same state', async () => {
    const b = await bench()
    b.mint('s1')
    const seatFace = b.seat().inject!(sid('s1'))
    const options = await b.popup().options(projection('s1'), new AbortController().signal)
    const pro = options.find((o: SelectOption) => o.label === 'DeepSeek-V4-Pro')!
    await b.popup().onSelect(pro, projection('s1'))
    expect(seatFace.directory.getSnapshot().current).toEqual({
      provider: 'deepseek-official',
      model: 'deepseek-v4-pro',
      reasoningEffort: 'high',
    })
  })

  it('both entries share one directory instance per session, isolated across sessions', async () => {
    const b = await bench()
    b.mint('a')
    b.mint('b')
    const faceA = b.seat().inject!(sid('a'))
    const faceA2 = b.seat().inject!(sid('a'))
    const faceB = b.seat().inject!(sid('b'))
    expect(faceA.directory).toBe(faceA2.directory)
    expect(faceA.directory).not.toBe(faceB.directory)
    // The service face resolves the same instance the seat inject handed out.
    expect(b.ctx.modelDirectories.directoryFor(sid('a')).store).toBe(faceA.directory)
    await Promise.all([
      b.popup().options(projection('a'), new AbortController().signal),
      b.popup().options(projection('b'), new AbortController().signal),
    ])
    expect(b.calls.models).toBe(1)
  })

  it('keeps the durable projected selection while the eager catalog reconnects', async () => {
    const b = await bench()
    b.mint('s1')
    const face = b.seat().inject!(sid('s1'))
    await face.select({ provider: 'deepseek-official', model: 'deepseek-v4-pro' })
    b.setHostCurrent({ provider: 'deepseek-official', model: 'deepseek-v4-flash' })

    b.ctx.emit('connection/reset')
    expect(face.directory.getSnapshot()).toMatchObject({
      current: { provider: 'deepseek-official', model: 'deepseek-v4-pro' },
      status: 'ready',
    })
    face.load()
    expect(face.directory.getSnapshot()).toMatchObject({
      current: { provider: 'deepseek-official', model: 'deepseek-v4-pro' },
      status: 'ready',
    })
  })

  it('keeps the last complete view while a refreshed catalog catches up with projection', async () => {
    const b = await bench()
    b.mint('s1')
    const face = b.seat().inject!(sid('s1'))
    face.load()
    expect(face.directory.getSnapshot().current?.model).toBe('deepseek-v4-flash')

    b.remote.emit('settings/document-updated', ['llm-deepseek', 1])
    b.setProjected(sid('s1'), {
      lastUsed: { provider: 'deepseek-official', model: 'deepseek-v4-flash' },
      next: { provider: 'deepseek-official', model: 'deepseek-v4-pro' },
    })
    expect(face.directory.getSnapshot()).toMatchObject({
      current: { provider: 'deepseek-official', model: 'deepseek-v4-flash' },
      status: 'ready',
    })

    await vi.waitFor(() => {
      expect(face.directory.getSnapshot()).toMatchObject({
        current: { provider: 'deepseek-official', model: 'deepseek-v4-pro' },
        status: 'ready',
      })
    })
  })

  it('scope disposal drops the directory; a reborn scope gets a fresh one', async () => {
    const b = await bench()
    const first = b.mint('s1')
    const face1 = b.seat().inject!(sid('s1'))
    await first.fiber.dispose()
    b.mint('s1')
    const face2 = b.seat().inject!(sid('s1'))
    expect(face2.directory).not.toBe(face1.directory)
  })

  it('keeps the replacement directory block when the previous scope finishes cleanup', async () => {
    const b = await bench()
    const first = b.mint('s1')
    const oldDirectory = b.ctx.modelDirectories.directoryFor(sid('s1'))
    await oldDirectory.load()
    const replacement = b.mint('s1')
    replacement.projection.set({ lastUsed: null, next: { provider: 'missing', model: 'unserved' } })
    const directory = b.ctx.modelDirectories.directoryFor(sid('s1'))
    try {
      expect(directory).not.toBe(oldDirectory)
      expect(directory.store.getSnapshot().routable).toBe(false)
      expect(b.blockOf('s1')?.reason).toBe(zh['blocked.composer'])
      await first.fiber.dispose()
      expect(b.blockOf('s1')?.reason).toBe(zh['blocked.composer'])
      await replacement.fiber.dispose()
      expect(b.blockOf('s1')).toBeUndefined()
    } finally {
      await Promise.all([first.fiber.dispose(), replacement.fiber.dispose()])
      await b.ctx.fiber.dispose()
    }
  })

  it.each([false, true])('ignores late old projection publication while the replacement is routable=%s', async (routable) => {
    const b = await bench()
    const first = b.mint('s1')
    const oldDirectory = b.ctx.modelDirectories.directoryFor(sid('s1'))
    await oldDirectory.load()
    const replacement = b.mint('s1')
    replacement.projection.set({ lastUsed: null,
      next: { provider: routable ? 'deepseek-official' : 'missing', model: 'replacement' } })
    const directory = b.ctx.modelDirectories.directoryFor(sid('s1'))
    try {
      expect(directory.store.getSnapshot().routable).toBe(routable)
      const expected = b.blockOf('s1')
      await Promise.resolve().then(() => {
        first.projection.set({ lastUsed: null,
          next: { provider: routable ? 'missing' : 'deepseek-official', model: 'late-old' } })
      })
      expect(oldDirectory.store.getSnapshot().routable).toBe(!routable)
      expect(b.blockOf('s1')).toBe(expected)
    } finally {
      await Promise.all([first.fiber.dispose(), replacement.fiber.dispose()])
      await b.ctx.fiber.dispose()
    }
  })

  it('clears an obsolete block when the new binding has no model directory', async () => {
    const b = await bench()
    const first = b.mint('s1')
    first.projection.set({ lastUsed: null, next: { provider: 'missing', model: 'unserved' } })
    await b.ctx.modelDirectories.directoryFor(sid('s1')).load()
    const replacement = b.mint('s1')
    try {
      expect(b.blockOf('s1')).toBeDefined()
      await first.fiber.dispose()
      expect(b.blockOf('s1')).toBeUndefined()
    } finally {
      await Promise.all([first.fiber.dispose(), replacement.fiber.dispose()])
      await b.ctx.fiber.dispose()
    }
  })

  it('blocks the composer only once the Host reports the route unservable', async () => {
    const b = await bench()
    b.mint('s1')
    const face = b.seat().inject!(sid('s1'))

    // Before the first load nothing is known. `null` is not `false`: a slow
    // or unreachable Host must never lock a working composer.
    expect(b.blockOf('s1')).toBeUndefined()
    face.load()
    await Promise.resolve()
    await Promise.resolve()
    expect(b.blockOf('s1')).toBeUndefined()
    expect(b.calls.models).toBe(1)

    b.setRoutable(false)
    b.remote.emit('settings/document-updated', ['llm-deepseek', 1])
    await Promise.resolve()
    await Promise.resolve()
    expect(b.blockOf('s1')?.reason).toBe(zh['blocked.composer'])
    expect(b.calls.models).toBe(2)

    // Recovering clears it without a reload of the surface.
    b.setRoutable(true)
    b.remote.emit('llm/adapters-updated', [])
    await Promise.resolve()
    await Promise.resolve()
    expect(b.blockOf('s1')).toBeUndefined()
    expect(b.calls.models).toBe(3)
  })

  it('never blocks on catalog membership alone', async () => {
    const b = await bench()
    b.mint('s1')
    const face = b.seat().inject!(sid('s1'))
    // A model the route serves but no longer advertises: the seat prompts for
    // a selection, the composer stays usable. Blocking here would break a
    // supported configuration (a narrowed `models` list over a live route).
    b.setHostCurrent({ provider: 'deepseek-official', model: 'unlisted' })
    face.load()
    await Promise.resolve()
    await Promise.resolve()
    const snapshot = face.directory.getSnapshot()
    expect(snapshot.groups.flatMap(group => group.models.map(model => model.id))).not.toContain('unlisted')
    expect(b.blockOf('s1')).toBeUndefined()
  })

  it('clears its block when the session scope goes', async () => {
    const b = await bench()
    const scope = b.mint('s1')
    b.setRoutable(false)
    const face = b.seat().inject!(sid('s1'))
    face.load()
    b.remote.emit('llm/adapters-updated', [])
    await vi.waitFor(() => { expect(b.blockOf('s1')).toBeDefined() })

    await scope.fiber.dispose()
    expect(b.blockOf('s1')).toBeUndefined()
  })

  it('an unknown session fails loud at the seat inject', async () => {
    const b = await bench()
    expect(() => b.seat().inject!(sid('ghost'))).toThrow(/resolved no scope/)
  })

  it('withholds both model entries from addressed subagent sessions without Agent-bound RPCs', async () => {
    const b = await bench()
    b.mint('child')
    b.address(sid('child'))

    expect(b.contribution().available(projection('child'))).toBe(false)
    await expect(b.popup().options(
      projection('child'),
      new AbortController().signal,
    )).rejects.toThrow(/unavailable for addressed subagent/)

    const face = b.seat().inject!(sid('child'))
    expect(face.available).toBe(false)
    face.load()
    await expect(face.select({ provider: 'deepseek', model: 'deepseek-v4-pro' })).resolves.toBeUndefined()
    await expect(b.ctx.modelDirectories.directoryFor(sid('child')).load())
      .rejects.toThrow(/unavailable for addressed subagent/)
    await expect(b.ctx.modelDirectories.directoryFor(sid('child')).select({
      provider: 'deepseek',
      model: 'deepseek-v4-pro',
    })).rejects.toThrow(/unavailable for addressed subagent/)
    b.ctx.emit('connection/reset')
    await Promise.resolve()
    expect(b.calls).toEqual({ models: 2, select: 0 })
  })
})

describe('ui-model-selection model preferences', () => {
  const preferences: ModelPreferences = {
    visible: [{ id: 'openai/gpt-5', name: 'GPT-5' }],
    groupBy: 'maker',
    tiers: { cheapMax: 2, balancedMax: 15 },
  }
  const listing = {
    ok: true as const,
    value: {
      models: [{
        id: 'openai/gpt-5', name: 'GPT-5', maker: 'OpenAI', pricing: { input: 1, output: 10 },
        contextLength: 400_000, maxOutput: null, inputModalities: ['text', 'image'], reasoning: true, created: null,
      }],
      fetchedAt: 1,
      stale: false,
      error: null,
    },
  }

  it('pins Auto, filters OpenRouter to the ticked list, and badges rows in the /model popup', async () => {
    const catalog = vi.fn().mockResolvedValue(listing)
    const b = await bench('en', { value: preferences, catalog })
    b.mint('s1')
    const seatFace = b.seat().inject!(sid('s1'))
    await vi.waitFor(() => { expect(seatFace.preferences?.getSnapshot().catalog).not.toBeNull() })
    const options = await b.popup().options(projection('s1'), new AbortController().signal)
    expect(options.map(option => option.label)).toEqual([
      'Auto', 'DeepSeek-V4-Flash', 'DeepSeek-V4-Pro', 'External Flash', 'GPT-5',
    ])
    expect(options[0]).toMatchObject({ id: 'auto', active: true, detail: 'Default model: DeepSeek-V4-Flash' })
    expect(options[1]?.active).toBeUndefined()
    expect(options[4]?.detail).toBe('OpenAI · Vision · Reasoning · Long context')
    expect(catalog).toHaveBeenCalledTimes(1)

    // Auto submits the Host default with its default effort.
    await b.popup().onSelect(options[4]!, projection('s1'))
    expect(b.hostCurrent()).toEqual({ provider: 'openrouter', model: 'openai/gpt-5' })
    await b.popup().onSelect(options[0]!, projection('s1'))
    expect(b.hostCurrent()).toEqual({ provider: 'deepseek-official', model: 'deepseek-v4-flash', reasoningEffort: 'high' })
  })

  it('persists the grouping through the namespace form and regroups by tier', async () => {
    const b = await bench('en', { value: preferences, catalog: vi.fn().mockResolvedValue(listing) })
    b.mint('s1')
    const seatFace = b.seat().inject!(sid('s1'))
    seatFace.setGroupBy?.('tier')
    expect(b.groupByWrites).toEqual(['groupBy=tier'])
    expect(seatFace.preferences?.getSnapshot().preferences.groupBy).toBe('tier')
    await vi.waitFor(() => { expect(seatFace.preferences?.getSnapshot().catalog).not.toBeNull() })
    const options = await b.popup().options(projection('s1'), new AbortController().signal)
    expect(options.find(option => option.id === 'openrouter/openai/gpt-5')?.detail).toMatch(/^Balanced · /)
  })

  it('falls back to Most capable without badges when the catalog Remote fails', async () => {
    const b = await bench('en', {
      value: { ...preferences, groupBy: 'tier' },
      catalog: vi.fn().mockRejectedValue(new Error('offline')),
    })
    b.mint('s1')
    const options = await b.popup().options(projection('s1'), new AbortController().signal)
    expect(options.find(option => option.id === 'openrouter/openai/gpt-5')?.detail).toBe('Most capable')
  })

  it('settles a failed catalog read: form syncs never re-read, a menu open or a reset does', async () => {
    const catalog = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({
      ok: true as const, value: { ...listing.value, models: [] },
    }).mockResolvedValue(listing)
    const b = await bench('en', { value: preferences, catalog })
    b.mint('s1')
    const seatFace = b.seat().inject!(sid('s1'))
    await vi.waitFor(() => { expect(catalog).toHaveBeenCalledTimes(1) })
    await Promise.resolve()
    // Every form sync (here, grouping writes) leaves the failed read settled.
    for (const groupBy of ['tier', 'maker', 'tier'] as const) seatFace.setGroupBy?.(groupBy)
    await Promise.resolve()
    expect(catalog).toHaveBeenCalledTimes(1)
    // A menu open reads once more; an empty copy settles too.
    await b.popup().options(projection('s1'), new AbortController().signal)
    await vi.waitFor(() => { expect(catalog).toHaveBeenCalledTimes(2) })
    await Promise.resolve()
    seatFace.setGroupBy?.('maker')
    expect(catalog).toHaveBeenCalledTimes(2)
    // A connection reset reads again, and a good copy sticks.
    b.ctx.emit('connection/reset')
    await vi.waitFor(() => { expect(seatFace.preferences?.getSnapshot().catalog).not.toBeNull() })
    await b.popup().options(projection('s1'), new AbortController().signal)
    expect(catalog).toHaveBeenCalledTimes(3)
  })

  it('renders an unticked OpenRouter selection the route no longer lists, marked not in the list', async () => {
    const b = await bench('en', { value: { ...preferences, visible: [] }, catalog: vi.fn().mockResolvedValue(listing) })
    b.mint('s1')
    // The session selects an id the Host route does not list (the selection survived an untick).
    b.setProjected(sid('s1'), { lastUsed: null, next: { provider: 'openrouter', model: 'newlab/model-x' } })
    const options = await b.popup().options(projection('s1'), new AbortController().signal)
    const row = options.find(option => option.id === 'openrouter/newlab/model-x')
    expect(row).toMatchObject({ label: 'newlab/model-x', active: true, detail: 'Newlab · Not in your list' })
  })

  it('unbinds the namespace form when the plugin is disposed (HMR safety)', async () => {
    const b = await bench('en', { value: preferences, catalog: vi.fn().mockResolvedValue(listing) })
    b.mint('s1')
    const seatFace = b.seat().inject!(sid('s1'))
    expect(seatFace.preferences?.getSnapshot().served).toBe(true)
    await b.fiber.dispose()
    expect(seatFace.preferences?.getSnapshot().served).toBe(false)
  })
})
