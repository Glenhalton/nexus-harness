/** The `model-preferences` settings schema stored in the Host settings document. */

import z from '@deepseek-ai/schemastery'
import { DEFAULT_GROUP_BY, DEFAULT_TIER_THRESHOLDS } from './shared.ts'
import type { ModelPreferences, TierThresholds, VisibleModel } from './types.ts'

/** One ticked OpenRouter model. */
export const VisibleModelSchema: z<VisibleModel> = z.object({
  id: z.string().min(1).required(),
  name: z.string().required(),
})

/** Tier boundaries in USD per 1M output tokens. */
export const TierThresholdsSchema: z<TierThresholds> = z.object({
  cheapMax: z.number().min(0).default(DEFAULT_TIER_THRESHOLDS.cheapMax),
  balancedMax: z.number().min(0).default(DEFAULT_TIER_THRESHOLDS.balancedMax),
})

/** Field schemas; the Host Config marks each volatile so edits apply without a reload. */
export const ModelPreferencesFields = {
  visible: z.array(VisibleModelSchema).default([]),
  groupBy: z.union(['maker', 'tier']).default(DEFAULT_GROUP_BY),
  tiers: TierThresholdsSchema.default({ ...DEFAULT_TIER_THRESHOLDS }),
}

/** Whole-section schema; the wire envelope browser forms validate against. */
export const ModelPreferencesSchema: z<ModelPreferences> = z.object(ModelPreferencesFields)
