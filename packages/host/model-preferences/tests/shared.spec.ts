import { describe, expect, it } from 'vitest'
import {
  badges, classifyTier, DEFAULT_MODEL_PREFERENCES, DEFAULT_TIER_THRESHOLDS, LONG_CONTEXT_TOKENS, makerOf,
  MODEL_PREFERENCES_NAMESPACE, MODEL_TIERS, searchModels,
} from '../src/shared.ts'
import { ModelPreferencesSchema } from '../src/settings.ts'
import type { ModelPreferences } from '../src/types.ts'

/** Resolve a raw stored section, as the settings document holds it. */
const resolveSection = (raw: object): ModelPreferences => ModelPreferencesSchema(raw as ModelPreferences)

describe('makerOf', () => {
  it('spells known vendors as they brand themselves', () => {
    expect(makerOf('anthropic/claude-sonnet-4.5')).toBe('Anthropic')
    expect(makerOf('openai/gpt-5')).toBe('OpenAI')
    expect(makerOf('x-ai/grok-4')).toBe('xAI')
    expect(makerOf('meta-llama/llama-3.3-70b-instruct:free')).toBe('Meta')
    expect(makerOf('MistralAI/mistral-large')).toBe('Mistral')
  })

  it('title-cases an unknown prefix and keeps a bare id', () => {
    expect(makerOf('some-new_lab/model')).toBe('Some New Lab')
    expect(makerOf('solo')).toBe('Solo')
    expect(makerOf('/odd')).toBe('/odd')
  })
})

describe('classifyTier', () => {
  const priced = (output: number | null, input: number | null = 0) => ({ pricing: { input, output } })

  it('assigns one tier by output price per 1M tokens at the default boundaries', () => {
    expect(classifyTier(priced(0))).toBe('free')
    expect(classifyTier(priced(0, 0.1))).toBe('cheap')
    expect(classifyTier(priced(1.99))).toBe('cheap')
    expect(classifyTier(priced(2))).toBe('balanced')
    expect(classifyTier(priced(15))).toBe('balanced')
    expect(classifyTier(priced(15.01))).toBe('capable')
  })

  it('never presents an unknown price as cheap', () => {
    expect(classifyTier(priced(null))).toBe('capable')
    expect(classifyTier({ pricing: null })).toBe('capable')
    expect(classifyTier({})).toBe('capable')
  })

  it('honours configured thresholds', () => {
    const thresholds = { cheapMax: 1, balancedMax: 5 }
    expect(classifyTier(priced(1), thresholds)).toBe('balanced')
    expect(classifyTier(priced(6), thresholds)).toBe('capable')
  })

  it('clamps an inverted cheap boundary down to the balanced one', () => {
    const inverted = { cheapMax: 20, balancedMax: 5 }
    expect(classifyTier(priced(4), inverted)).toBe('cheap')
    expect(classifyTier(priced(5), inverted)).toBe('balanced')
    expect(classifyTier(priced(6), inverted)).toBe('capable')
  })

  it('lists tiers cheapest first', () => {
    expect(MODEL_TIERS).toEqual(['free', 'cheap', 'balanced', 'capable'])
  })
})

describe('badges', () => {
  it('marks vision, reasoning, and long context in a stable order', () => {
    expect(badges({ inputModalities: ['text', 'image'], reasoning: true, contextLength: LONG_CONTEXT_TOKENS }))
      .toEqual(['vision', 'reasoning', 'long-context'])
    expect(badges({ inputModalities: ['text'], reasoning: false, contextLength: LONG_CONTEXT_TOKENS - 1 })).toEqual([])
    expect(badges({ contextLength: null })).toEqual([])
    expect(badges({})).toEqual([])
  })
})

describe('searchModels', () => {
  const models = [
    { id: 'anthropic/claude-sonnet-4.5', name: 'Claude Sonnet 4.5' },
    { id: 'openai/gpt-5', name: 'GPT-5' },
    { id: 'x-ai/grok-4', name: 'Grok 4', maker: 'xAI' },
  ]

  it('matches name, id, and maker case-insensitively', () => {
    expect(searchModels(models, 'SONNET').map(model => model.id)).toEqual(['anthropic/claude-sonnet-4.5'])
    expect(searchModels(models, 'gpt-5').map(model => model.id)).toEqual(['openai/gpt-5'])
    expect(searchModels(models, 'openai').map(model => model.id)).toEqual(['openai/gpt-5'])
    expect(searchModels(models, 'xai').map(model => model.id)).toEqual(['x-ai/grok-4'])
  })

  it('requires every term and keeps everything for an empty query', () => {
    expect(searchModels(models, 'anthropic 4.5').map(model => model.id)).toEqual(['anthropic/claude-sonnet-4.5'])
    expect(searchModels(models, 'anthropic grok')).toEqual([])
    expect(searchModels(models, '   ')).toEqual(models)
  })
})

describe('model-preferences schema', () => {
  it('resolves an empty section to the shared defaults', () => {
    expect(MODEL_PREFERENCES_NAMESPACE).toBe('model-preferences')
    expect(resolveSection({})).toEqual({
      visible: [],
      groupBy: 'maker',
      tiers: { cheapMax: 2, balancedMax: 15 },
    })
    expect(resolveSection({})).toEqual(DEFAULT_MODEL_PREFERENCES)
    expect(DEFAULT_TIER_THRESHOLDS).toEqual({ cheapMax: 2, balancedMax: 15 })
  })

  it('fills partial tiers and keeps ticked models', () => {
    expect(resolveSection({
      visible: [{ id: 'openai/gpt-5', name: 'GPT-5' }],
      groupBy: 'tier',
      tiers: { cheapMax: 1 },
    })).toEqual({
      visible: [{ id: 'openai/gpt-5', name: 'GPT-5' }],
      groupBy: 'tier',
      tiers: { cheapMax: 1, balancedMax: 15 },
    })
  })

  it('rejects an unknown grouping, a negative threshold, and a model without an id', () => {
    expect(() => resolveSection({ groupBy: 'price' })).toThrow()
    expect(() => resolveSection({ tiers: { cheapMax: -1 } })).toThrow()
    expect(() => resolveSection({ visible: [{ name: 'x' }] })).toThrow()
  })
})
