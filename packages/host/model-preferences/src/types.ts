/** Client-safe payload and preference types shared by the Host service and browser consumers. */

/** Price per one million tokens in US dollars; `null` when OpenRouter publishes no fixed price. */
export interface OpenRouterModelPricing {
  /** Prompt (input) price per 1M tokens. */
  readonly input: number | null
  /** Completion (output) price per 1M tokens. */
  readonly output: number | null
}

/** One normalized entry of the public OpenRouter model listing. */
export interface OpenRouterModel {
  /** OpenRouter model id (`anthropic/claude-sonnet-4.5`), the id requests send. */
  readonly id: string
  /** Display name as OpenRouter publishes it; the id when absent. */
  readonly name: string
  /** Display maker derived from the id prefix (`anthropic/…` → `Anthropic`). */
  readonly maker: string
  /** Input and output prices per 1M tokens. */
  readonly pricing: OpenRouterModelPricing
  /** Context window in tokens, when published. */
  readonly contextLength: number | null
  /** Maximum completion tokens of the top provider, when published. */
  readonly maxOutput: number | null
  /** Accepted input modalities as OpenRouter names them (`text`, `image`, `file`, `audio`, …). */
  readonly inputModalities: readonly string[]
  /** Whether the model accepts the `reasoning` request parameter. */
  readonly reasoning: boolean
  /** Release time in epoch seconds, when published. */
  readonly created: number | null
}

/** The catalog copy a Host serves, with its freshness. */
export interface OpenRouterCatalogSnapshot {
  /** Normalized models in listing order; empty when no copy was ever fetched. */
  readonly models: readonly OpenRouterModel[]
  /** When the served copy was fetched (epoch milliseconds); `null` when there is no copy. */
  readonly fetchedAt: number | null
  /** Whether the served copy is older than the cache lifetime or its refresh failed. */
  readonly stale: boolean
  /** Why the latest refresh failed; `null` when the served copy is the latest successful fetch. */
  readonly error: string | null
}

/** One OpenRouter model the user ticked; the name is stored so the picker works offline. */
export interface VisibleModel {
  /** OpenRouter model id. */
  id: string
  /** Display name captured when the model was ticked. */
  name: string
}

/** How the chat picker groups OpenRouter models. */
export type ModelGroupBy = 'maker' | 'tier'

/** One capability tier, decided by output price per 1M tokens. */
export type ModelTier = 'free' | 'cheap' | 'balanced' | 'capable'

/** A capability marker shown beside a model; never a group. */
export type ModelBadge = 'vision' | 'reasoning' | 'long-context'

/** Output-price boundaries (USD per 1M output tokens) between tiers. */
export interface TierThresholds {
  /** Below this output price a paid model is `cheap`. */
  cheapMax: number
  /** Up to and including this output price a model is `balanced`; above it, `capable`. */
  balancedMax: number
}

/** The `model-preferences` settings section. */
export interface ModelPreferences {
  /** OpenRouter models shown in the chat picker, in the order they were ticked. */
  visible: VisibleModel[]
  /** Picker grouping. */
  groupBy: ModelGroupBy
  /** Tier boundaries used by tier grouping and the comparison table. */
  tiers: TierThresholds
}
