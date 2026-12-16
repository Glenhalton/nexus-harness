// @vitest-environment jsdom
/** The Model Preferences tab as a user sees it: picks, the catalog table, filters, sorting, and failure states. */

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { OpenRouterModel } from '@deepseek-ai/dsh-host-model-preferences/types'
import { DEFAULT_MODEL_PREFERENCES } from '@deepseek-ai/dsh-host-model-preferences/shared'
import { ModelPreferencesTab, type ModelPreferencesTabProps } from '../src/client/ModelPreferencesTab.tsx'
import type { ModelPreferencesState } from '../src/client/model-preferences-controller.ts'
import { en } from '../src/client/locales.ts'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const t = (key: keyof typeof en, params?: Record<string, unknown>) =>
  en[key].replace(/\{(\w+)\}/g, (_match, name: string) => String(params?.[name]))

function model(id: string, name: string, overrides: Partial<OpenRouterModel> = {}): OpenRouterModel {
  return {
    id, name, maker: 'Maker', pricing: { input: 1, output: 4 }, contextLength: 128_000, maxOutput: 8_192,
    inputModalities: ['text'], reasoning: false, created: 1_700_000_000, ...overrides,
  }
}

const CATALOG = [
  model('anthropic/claude', 'Claude', { maker: 'Anthropic', pricing: { input: 3, output: 15 }, contextLength: 200_000, inputModalities: ['text', 'image'], reasoning: true }),
  model('openai/mini', 'Mini', { maker: 'OpenAI', pricing: { input: 0.15, output: 0.6 } }),
  model('meta-llama/free', 'Llama Free', { maker: 'Meta', pricing: { input: 0, output: 0 } }),
]

function state(overrides: Partial<ModelPreferencesState> = {}): ModelPreferencesState {
  return {
    catalog: { phase: 'ready', models: CATALOG, stale: false, error: null, refreshing: false },
    preferences: { ...DEFAULT_MODEL_PREFERENCES, visible: [] },
    formStatus: 'ready',
    writable: true,
    writeFailures: 0,
    ...overrides,
  }
}

function renderTab(initial: ModelPreferencesState, view: 'summary' | 'page' = 'page') {
  const setPicked = vi.fn()
  const retryCatalog = vi.fn()
  let current = initial
  const props = (): ModelPreferencesTabProps => ({
    view,
    t,
    useModelPreferences: (selector: (value: ModelPreferencesState) => unknown) => selector(current),
    setPicked,
    retryCatalog,
  }) as Partial<ModelPreferencesTabProps> as ModelPreferencesTabProps
  const result = render(<ModelPreferencesTab {...props()} />)
  const update = (next: ModelPreferencesState) => {
    current = next
    result.rerender(<ModelPreferencesTab {...props()} />)
  }
  return { setPicked, retryCatalog, update, container: result.container }
}

const openCatalog = () => { fireEvent.click(screen.getByRole('button', { name: en['mp.add'] })) }
const bodyRows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1)
const rowNames = () => bodyRows().map(row => row.querySelectorAll('td')[1]!.firstChild!.textContent)

describe('ModelPreferencesTab', () => {
  it('renders only its description for the accordion header', () => {
    const { container } = renderTab(state(), 'summary')
    expect(container.textContent).toBe(en['mp.description'])
  })

  it('leads with the live model count and the Auto promise, and explains an empty list', () => {
    renderTab(state())
    expect(screen.getByText('Choose from 3 models available through Nexus.')).toBeTruthy()
    expect(screen.getByText(en['mp.auto'])).toBeTruthy()
    expect(screen.getByText(en['mp.yoursEmpty'])).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('lists picks with Remove, marking picks the catalog no longer has as unavailable', () => {
    const { setPicked } = renderTab(state({
      preferences: { ...DEFAULT_MODEL_PREFERENCES, visible: [{ id: 'openai/mini', name: 'Mini' }, { id: 'gone/old', name: 'Old Model' }] },
    }))

    const list = screen.getByRole('list')
    expect(within(list).getAllByRole('listitem')).toHaveLength(2)
    expect(within(list).getAllByText(en['mp.unavailable'])).toHaveLength(1)
    expect(within(list).getByText(en['mp.unavailableHint'])).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Remove Old Model' }))
    expect(setPicked).toHaveBeenCalledWith({ id: 'gone/old', name: 'Old Model' }, false)
  })

  it('opens the catalog from Add models, focusing the search, and closes it again', () => {
    renderTab(state())
    openCatalog()

    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: en['mp.search'] }))
    expect(rowNames()).toEqual(['Claude', 'Llama Free', 'Mini'])
    expect(screen.getByText('3 of 3 models')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: en['mp.hideCatalog'] }))
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('formats each row and writes a tick through setPicked', () => {
    const { setPicked } = renderTab(state())
    openCatalog()

    const claude = bodyRows()[0]!
    const cells = [...claude.querySelectorAll('td')].map(cell => cell.textContent)
    expect(cells.slice(2)).toEqual(['Anthropic', 'Balanced', '$3.00', '$15.00', '200K', '8K', 'text, image', 'Yes', '2023-11-14'])
    expect(within(claude).getByText('Vision')).toBeTruthy()
    expect(within(claude).getByText('Long context')).toBeTruthy()
    expect(bodyRows()[1]!.textContent).toContain('Free')

    fireEvent.click(screen.getByRole('checkbox', { name: 'Show Mini in the picker' }))
    expect(setPicked).toHaveBeenCalledWith({ id: 'openai/mini', name: 'Mini' }, true)
  })

  it('sorts by a column header and flips on a second press', () => {
    renderTab(state())
    openCatalog()
    const header = screen.getByRole('columnheader', { name: /Output \$\/1M/ })
    expect(header.getAttribute('aria-sort')).toBe('none')
    expect(screen.getByRole('columnheader', { name: /Name/ }).getAttribute('aria-sort')).toBe('ascending')

    fireEvent.click(within(header).getByRole('button'))
    expect(header.getAttribute('aria-sort')).toBe('descending')
    expect(rowNames()).toEqual(['Claude', 'Mini', 'Llama Free'])

    fireEvent.click(within(header).getByRole('button'))
    expect(header.getAttribute('aria-sort')).toBe('ascending')
    expect(rowNames()).toEqual(['Llama Free', 'Mini', 'Claude'])

    fireEvent.click(within(screen.getByRole('columnheader', { name: /Released/ })).getByRole('button'))
    expect(screen.getByRole('columnheader', { name: /Released/ }).getAttribute('aria-sort')).toBe('descending')
  })

  it('filters by text, maker, tier, capability, and selection', () => {
    renderTab(state({ preferences: { ...DEFAULT_MODEL_PREFERENCES, visible: [{ id: 'openai/mini', name: 'Mini' }] } }))
    openCatalog()

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'llama' } })
    expect(rowNames()).toEqual(['Llama Free'])
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } })

    fireEvent.change(screen.getByRole('combobox', { name: en['mp.maker'] }), { target: { value: 'Anthropic' } })
    expect(rowNames()).toEqual(['Claude'])
    fireEvent.change(screen.getByRole('combobox', { name: en['mp.maker'] }), { target: { value: '' } })

    fireEvent.change(screen.getByRole('combobox', { name: en['mp.tier'] }), { target: { value: 'free' } })
    expect(rowNames()).toEqual(['Llama Free'])
    fireEvent.change(screen.getByRole('combobox', { name: en['mp.tier'] }), { target: { value: '' } })

    const chips = within(screen.getByRole('group', { name: en['mp.capabilities'] }))
    const vision = chips.getByRole('button', { name: 'Vision' })
    fireEvent.click(vision)
    expect(vision.getAttribute('aria-pressed')).toBe('true')
    expect(rowNames()).toEqual(['Claude'])
    fireEvent.click(chips.getByRole('button', { name: 'Reasoning' }))
    expect(rowNames()).toEqual(['Claude'])
    fireEvent.click(vision)
    fireEvent.click(chips.getByRole('button', { name: 'Reasoning' }))
    expect(rowNames()).toHaveLength(3)

    fireEvent.click(screen.getByRole('checkbox', { name: en['mp.selectedOnly'] }))
    expect(rowNames()).toEqual(['Mini'])

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'nothing-matches' } })
    expect(screen.getByText(en['mp.noMatch'])).toBeTruthy()
    expect(screen.getByText('0 of 3 models')).toBeTruthy()
  })

  it('shows a loading status, then a load error with Retry when no copy exists', () => {
    const { retryCatalog, update } = renderTab(state({
      catalog: { phase: 'loading', models: [], stale: false, error: null, refreshing: false },
    }))
    expect(screen.getByText(en['mp.headlineUnknown'])).toBeTruthy()
    openCatalog()
    expect(screen.getByRole('status', { name: en['mp.loading'] })).toBeTruthy()

    update(state({ catalog: { phase: 'ready', models: [], stale: false, error: 'offline', refreshing: false } }))
    expect(screen.getByRole('alert').textContent).toContain(en['mp.loadFailed'])
    fireEvent.click(screen.getByRole('button', { name: en['mp.retry'] }))
    expect(retryCatalog).toHaveBeenCalledOnce()

    update(state({ catalog: { phase: 'ready', models: [], stale: false, error: 'offline', refreshing: true } }))
    expect(screen.getByRole('button', { name: en['mp.retrying'] })).toHaveProperty('disabled', true)
  })

  it('keeps a stale copy on screen with a compact notice and Retry', () => {
    const { retryCatalog } = renderTab(state({
      catalog: { phase: 'ready', models: CATALOG, stale: true, error: 'HTTP 503', refreshing: false },
    }))
    openCatalog()
    expect(screen.getByText(en['mp.stale'])).toBeTruthy()
    expect(rowNames()).toHaveLength(3)
    fireEvent.click(screen.getByRole('button', { name: en['mp.retry'] }))
    expect(retryCatalog).toHaveBeenCalledOnce()
  })

  it('disables every write control on a read-only deployment', () => {
    renderTab(state({ writable: false, preferences: { ...DEFAULT_MODEL_PREFERENCES, visible: [{ id: 'openai/mini', name: 'Mini' }] } }))
    expect(screen.getByText(en['mp.readOnly'])).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Remove Mini' })).toHaveProperty('disabled', true)
    openCatalog()
    expect(screen.getByRole('checkbox', { name: 'Show Mini in the picker' })).toHaveProperty('disabled', true)
  })

  it('announces each failed write once, then lets the toast go', () => {
    vi.useFakeTimers()
    const { update } = renderTab(state())
    expect(screen.queryByText(en['mp.saveFailed'])).toBeNull()

    update(state({ writeFailures: 1 }))
    expect(screen.getByText(en['mp.saveFailed'])).toBeTruthy()

    act(() => { vi.advanceTimersByTime(6000) })
    expect(screen.queryByText(en['mp.saveFailed'])).toBeNull()
  })
})
