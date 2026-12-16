/** The Model Preferences view model: rows, filters, sorting, formatting, and the visible-list writes. */

import { describe, expect, it } from 'vitest'
import type { OpenRouterModel } from '@deepseek-ai/dsh-host-model-preferences/types'
import { DEFAULT_TIER_THRESHOLDS } from '@deepseek-ai/dsh-host-model-preferences/shared'
import {
  DEFAULT_SORT, NO_FILTERS, buildRows, filterRows, formatModalities, formatPrice, formatReleased, formatTokens,
  makersOf, nextSort, nextVisible, sortRows, unavailableIds,
} from '../src/client/model-preferences-view.ts'

function model(id: string, overrides: Partial<OpenRouterModel> = {}): OpenRouterModel {
  return {
    id,
    name: id.split('/')[1] ?? id,
    maker: 'Maker',
    pricing: { input: 1, output: 4 },
    contextLength: 128_000,
    maxOutput: 8_192,
    inputModalities: ['text'],
    reasoning: false,
    created: 1_700_000_000,
    ...overrides,
  }
}

const CATALOG: OpenRouterModel[] = [
  model('anthropic/claude', { name: 'Claude', maker: 'Anthropic', pricing: { input: 3, output: 15 }, contextLength: 200_000, inputModalities: ['text', 'image'], reasoning: true, created: 1_750_000_000 }),
  model('openai/mini', { name: 'Mini', maker: 'OpenAI', pricing: { input: 0.15, output: 0.6 }, created: 1_720_000_000 }),
  model('meta-llama/free', { name: 'Llama Free', maker: 'Meta', pricing: { input: 0, output: 0 }, contextLength: null, created: null }),
  model('openrouter/auto', { name: 'Router', maker: 'OpenRouter', pricing: { input: null, output: null }, maxOutput: null }),
]

const ids = (rows: { model: OpenRouterModel }[]) => rows.map(row => row.model.id)

describe('buildRows', () => {
  it('derives tier, badges, and selection from the saved picks and thresholds', () => {
    const rows = buildRows(CATALOG, [{ id: 'openai/mini', name: 'Mini' }], DEFAULT_TIER_THRESHOLDS)
    expect(rows.map(row => [row.model.id, row.tier, row.badges, row.selected])).toEqual([
      ['anthropic/claude', 'balanced', ['vision', 'reasoning', 'long-context'], false],
      ['openai/mini', 'cheap', [], true],
      ['meta-llama/free', 'free', [], false],
      ['openrouter/auto', 'capable', [], false],
    ])
  })

  it('classifies with the saved thresholds, not the defaults', () => {
    const rows = buildRows(CATALOG, [], { cheapMax: 0.5, balancedMax: 10 })
    expect(rows.map(row => row.tier)).toEqual(['capable', 'balanced', 'free', 'capable'])
  })
})

describe('filterRows', () => {
  const rows = buildRows(CATALOG, [{ id: 'meta-llama/free', name: 'Llama Free' }], DEFAULT_TIER_THRESHOLDS)

  it('keeps everything with no filter', () => {
    expect(filterRows(rows, NO_FILTERS)).toHaveLength(4)
  })

  it('searches name, id, and maker', () => {
    expect(ids(filterRows(rows, { ...NO_FILTERS, query: 'anthropic' }))).toEqual(['anthropic/claude'])
    expect(ids(filterRows(rows, { ...NO_FILTERS, query: 'MINI' }))).toEqual(['openai/mini'])
    expect(ids(filterRows(rows, { ...NO_FILTERS, query: 'meta free' }))).toEqual(['meta-llama/free'])
  })

  it('narrows by maker, tier, capabilities, and selection, all at once', () => {
    expect(ids(filterRows(rows, { ...NO_FILTERS, maker: 'OpenAI' }))).toEqual(['openai/mini'])
    expect(ids(filterRows(rows, { ...NO_FILTERS, tier: 'capable' }))).toEqual(['openrouter/auto'])
    expect(ids(filterRows(rows, { ...NO_FILTERS, capabilities: ['vision', 'reasoning'] }))).toEqual(['anthropic/claude'])
    expect(ids(filterRows(rows, { ...NO_FILTERS, capabilities: ['long-context'] }))).toEqual(['anthropic/claude'])
    expect(ids(filterRows(rows, { ...NO_FILTERS, selectedOnly: true }))).toEqual(['meta-llama/free'])
    expect(filterRows(rows, { ...NO_FILTERS, maker: 'OpenAI', tier: 'free' })).toEqual([])
  })
})

describe('sortRows', () => {
  const rows = buildRows(CATALOG, [], DEFAULT_TIER_THRESHOLDS)

  it('sorts by name by default without mutating its input', () => {
    const before = ids(rows)
    expect(ids(sortRows(rows, DEFAULT_SORT))).toEqual(['anthropic/claude', 'meta-llama/free', 'openai/mini', 'openrouter/auto'])
    expect(ids(rows)).toEqual(before)
  })

  it('keeps unknown values last in both directions', () => {
    expect(ids(sortRows(rows, { key: 'output', direction: 'asc' }))).toEqual(['meta-llama/free', 'openai/mini', 'anthropic/claude', 'openrouter/auto'])
    expect(ids(sortRows(rows, { key: 'output', direction: 'desc' }))).toEqual(['anthropic/claude', 'openai/mini', 'meta-llama/free', 'openrouter/auto'])
    expect(ids(sortRows(rows, { key: 'released', direction: 'desc' }))).toEqual(['anthropic/claude', 'openai/mini', 'openrouter/auto', 'meta-llama/free'])
    expect(ids(sortRows(rows, { key: 'context', direction: 'asc' })).at(-1)).toBe('meta-llama/free')
    expect(ids(sortRows(rows, { key: 'maxOutput', direction: 'asc' })).at(-1)).toBe('openrouter/auto')
  })

  it('sorts every other column, breaking ties by name', () => {
    expect(ids(sortRows(rows, { key: 'maker', direction: 'asc' }))).toEqual(['anthropic/claude', 'meta-llama/free', 'openai/mini', 'openrouter/auto'])
    expect(ids(sortRows(rows, { key: 'input', direction: 'asc' }))).toEqual(['meta-llama/free', 'openai/mini', 'anthropic/claude', 'openrouter/auto'])
    expect(ids(sortRows(rows, { key: 'tier', direction: 'asc' }))).toEqual(['meta-llama/free', 'openai/mini', 'anthropic/claude', 'openrouter/auto'])
    // Only Claude reasons; the rest tie and fall back to name order.
    expect(ids(sortRows(rows, { key: 'reasoning', direction: 'desc' }))).toEqual(['anthropic/claude', 'meta-llama/free', 'openai/mini', 'openrouter/auto'])
  })

  it('orders rows that both lack a value by name', () => {
    const unknown = buildRows([model('b/x', { name: 'Beta', contextLength: null }), model('a/x', { name: 'Alpha', contextLength: null })], [], DEFAULT_TIER_THRESHOLDS)
    expect(ids(sortRows(unknown, { key: 'context', direction: 'desc' }))).toEqual(['a/x', 'b/x'])
  })

  it('breaks a full name tie by id', () => {
    const twins = buildRows([model('b/x', { name: 'Same' }), model('a/x', { name: 'Same' })], [], DEFAULT_TIER_THRESHOLDS)
    expect(ids(sortRows(twins, DEFAULT_SORT))).toEqual(['a/x', 'b/x'])
  })
})

describe('nextSort', () => {
  it('flips the active column and starts a new one in its natural direction', () => {
    expect(nextSort(DEFAULT_SORT, 'name')).toEqual({ key: 'name', direction: 'desc' })
    expect(nextSort({ key: 'name', direction: 'desc' }, 'name')).toEqual({ key: 'name', direction: 'asc' })
    expect(nextSort(DEFAULT_SORT, 'maker')).toEqual({ key: 'maker', direction: 'asc' })
    expect(nextSort(DEFAULT_SORT, 'tier')).toEqual({ key: 'tier', direction: 'asc' })
    expect(nextSort(DEFAULT_SORT, 'context')).toEqual({ key: 'context', direction: 'desc' })
  })
})

describe('makersOf and unavailableIds', () => {
  it('lists distinct makers alphabetically', () => {
    expect(makersOf([...CATALOG, model('openai/other', { maker: 'OpenAI' })])).toEqual(['Anthropic', 'Meta', 'OpenAI', 'OpenRouter'])
  })

  it('reports saved picks the catalog no longer lists, and nothing before a catalog exists', () => {
    const visible = [{ id: 'openai/mini', name: 'Mini' }, { id: 'gone/model', name: 'Gone' }]
    expect([...unavailableIds(visible, CATALOG)]).toEqual(['gone/model'])
    expect(unavailableIds(visible, []).size).toBe(0)
  })
})

describe('nextVisible', () => {
  const visible = [{ id: 'a/1', name: 'One' }]

  it('appends a ticked model with its display name, keeping pick order', () => {
    expect(nextVisible(visible, { id: 'b/2', name: 'Two' }, true)).toEqual([{ id: 'a/1', name: 'One' }, { id: 'b/2', name: 'Two' }])
  })

  it('removes an unticked model', () => {
    expect(nextVisible(visible, { id: 'a/1', name: 'One' }, false)).toEqual([])
  })

  it('returns the same list when nothing changes', () => {
    expect(nextVisible(visible, { id: 'a/1', name: 'One' }, true)).toBe(visible)
    expect(nextVisible(visible, { id: 'z/9', name: 'Nine' }, false)).toBe(visible)
  })
})

describe('formatting', () => {
  it('formats prices per 1M tokens', () => {
    expect(formatPrice(null, 'Free')).toBe('—')
    expect(formatPrice(0, 'Free')).toBe('Free')
    expect(formatPrice(0.15, 'Free')).toBe('$0.15')
    expect(formatPrice(0.075, 'Free')).toBe('$0.075')
    expect(formatPrice(0.0004, 'Free')).toBe('$0.0004')
    expect(formatPrice(15, 'Free')).toBe('$15.00')
    expect(formatPrice(1234.5, 'Free')).toBe('$1,234.50')
  })

  it('formats token counts compactly', () => {
    expect(formatTokens(null)).toBe('—')
    expect(formatTokens(0)).toBe('—')
    expect(formatTokens(512)).toBe('512')
    expect(formatTokens(128_000)).toBe('128K')
    expect(formatTokens(131_072)).toBe('131K')
    expect(formatTokens(1_000_000)).toBe('1M')
    expect(formatTokens(1_048_576)).toBe('1M')
    expect(formatTokens(1_500_000)).toBe('1.5M')
  })

  it('formats release dates and modalities', () => {
    expect(formatReleased(null)).toBe('—')
    expect(formatReleased(1_700_000_000)).toBe('2023-11-14')
    // Outside the Date range (milliseconds, or garbage): a dash, never a throw.
    expect(formatReleased(8.64e12 + 1)).toBe('—')
    expect(formatReleased(Number.MAX_VALUE)).toBe('—')
    expect(formatModalities([])).toBe('—')
    expect(formatModalities(['text', 'image'])).toBe('text, image')
  })
})
