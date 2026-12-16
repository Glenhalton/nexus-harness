/**
 * Browser-safe constants and pure helpers shared verbatim by the Host service,
 * the Model Preferences settings tab, and the chat model picker, published as
 * the `./shared` subpath. No runtime imports: a Client package bundles a
 * private copy of this module.
 */

import type {
  ModelBadge, ModelGroupBy, ModelPreferences, ModelTier, OpenRouterModel, TierThresholds,
} from './types.ts'

/** Settings namespace (Host entry id) holding {@link ModelPreferences}. */
export const MODEL_PREFERENCES_NAMESPACE = 'model-preferences'

/** Provider route whose models the `visible` list curates. */
export const OPENROUTER_ROUTE = 'openrouter'

/** Default tier boundaries: under $2 is cheap, $2–$15 balanced, above $15 most capable. */
export const DEFAULT_TIER_THRESHOLDS: Readonly<TierThresholds> = Object.freeze({ cheapMax: 2, balancedMax: 15 })

/** Default picker grouping. */
export const DEFAULT_GROUP_BY: ModelGroupBy = 'maker'

/** Values a namespace without a user layer resolves to. */
export const DEFAULT_MODEL_PREFERENCES: Readonly<ModelPreferences> = Object.freeze({
  visible: [],
  groupBy: DEFAULT_GROUP_BY,
  tiers: { ...DEFAULT_TIER_THRESHOLDS },
})

/** Context windows of at least this many tokens earn the `long-context` badge. */
export const LONG_CONTEXT_TOKENS = 200_000

/** Tiers in display order, cheapest first. */
export const MODEL_TIERS: readonly ModelTier[] = ['free', 'cheap', 'balanced', 'capable']

/** Makers whose display spelling is not the capitalized id prefix. */
const MAKER_NAMES: Readonly<Record<string, string>> = {
  'ai21': 'AI21',
  'amazon': 'Amazon',
  'anthropic': 'Anthropic',
  'arcee-ai': 'Arcee AI',
  'baidu': 'Baidu',
  'bytedance': 'ByteDance',
  'cohere': 'Cohere',
  'deepseek': 'DeepSeek',
  'google': 'Google',
  'ibm-granite': 'IBM Granite',
  'inception': 'Inception',
  'meta-llama': 'Meta',
  'microsoft': 'Microsoft',
  'minimax': 'MiniMax',
  'mistralai': 'Mistral',
  'moonshotai': 'Moonshot AI',
  'nousresearch': 'Nous Research',
  'nvidia': 'NVIDIA',
  'openai': 'OpenAI',
  'openrouter': 'OpenRouter',
  'perplexity': 'Perplexity',
  'qwen': 'Qwen',
  'x-ai': 'xAI',
  'z-ai': 'Z.ai',
}

/**
 * Display maker of a model id: the prefix before the first `/`, with known
 * vendors spelled as they brand themselves and any other prefix title-cased
 * (`some-lab` → `Some Lab`). An id without a prefix is its own maker.
 * @param id - provider model id such as `anthropic/claude-sonnet-4.5`.
 * @returns the maker's display name.
 */
export function makerOf(id: string): string {
  const slash = id.indexOf('/')
  const prefix = (slash > 0 ? id.slice(0, slash) : id).trim()
  const known = MAKER_NAMES[prefix.toLowerCase()]
  if (known !== undefined) return known
  const words = prefix.split(/[-_\s]+/).filter(word => word.length > 0)
  if (words.length === 0) return id
  return words.map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
}

/**
 * The one tier a model belongs to, by output price per 1M tokens. A model
 * free on both input and output is `free`; a paid model below `cheapMax` is
 * `cheap`, up to and including `balancedMax` is `balanced`, and above it is
 * `capable`. A model without a fixed output price (a router, or a model the
 * picker knows only by its stored name) is `capable`, so an unknown cost is
 * never presented as cheap. Inverted boundaries (`cheapMax` above
 * `balancedMax`) clamp `cheapMax` down to `balancedMax`.
 * @param model - a model's prices; `null` or absent when unknown.
 * @param thresholds - tier boundaries; defaults to {@link DEFAULT_TIER_THRESHOLDS}.
 * @returns the model's tier.
 */
export function classifyTier(
  model: { readonly pricing?: OpenRouterModel['pricing'] | null },
  thresholds: Readonly<TierThresholds> = DEFAULT_TIER_THRESHOLDS,
): ModelTier {
  const output = model.pricing?.output
  if (output === null || output === undefined) return 'capable'
  if (output === 0 && (model.pricing?.input ?? 0) === 0) return 'free'
  if (output < Math.min(thresholds.cheapMax, thresholds.balancedMax)) return 'cheap'
  if (output <= thresholds.balancedMax) return 'balanced'
  return 'capable'
}

/**
 * Capability badges in a stable order: `vision` for image input, `reasoning`
 * for the reasoning parameter, `long-context` from {@link LONG_CONTEXT_TOKENS}.
 * @param model - the model's capability facts; absent facts earn no badge.
 * @returns the badges that apply.
 */
export function badges(model: {
  readonly inputModalities?: readonly string[]
  readonly reasoning?: boolean
  readonly contextLength?: number | null
}): ModelBadge[] {
  const result: ModelBadge[] = []
  if (model.inputModalities?.includes('image') === true) result.push('vision')
  if (model.reasoning === true) result.push('reasoning')
  if ((model.contextLength ?? 0) >= LONG_CONTEXT_TOKENS) result.push('long-context')
  return result
}

/**
 * Filter models by a free-text query over name, id, and maker,
 * case-insensitively. Whitespace splits the query into terms and every term
 * must match one of the three fields; an empty query keeps every model. The
 * maker is read from the model when present, otherwise derived from its id.
 * @param list - models to search, in display order.
 * @param query - user-typed search text.
 * @returns the matching models in their original order.
 */
export function searchModels<T extends { readonly id: string; readonly name: string; readonly maker?: string }>(
  list: readonly T[],
  query: string,
): T[] {
  const terms = query.toLowerCase().split(/\s+/).filter(term => term.length > 0)
  if (terms.length === 0) return [...list]
  return list.filter((model) => {
    const haystack = `${model.name}\n${model.id}\n${model.maker ?? makerOf(model.id)}`.toLowerCase()
    return terms.every(term => haystack.includes(term))
  })
}
