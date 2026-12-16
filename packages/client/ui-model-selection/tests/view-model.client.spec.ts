import { describe, expect, it } from 'vitest'
import type {
  ModelPreferences, ModelProviderGroup, ModelSelection, OpenRouterModel,
} from '@deepseek-ai/dsh-api-remotes/client'
import { buildPickerView, pickerRows, type PickerInput, type PickerView } from '../src/client/view-model.ts'

const DEEPSEEK: ModelProviderGroup = {
  id: 'deepseek-official',
  name: 'DeepSeek',
  models: [
    { id: 'deepseek-v4-flash', name: 'DeepSeek-V4-Flash', reasoning: { efforts: [{ id: 'high', name: 'High' }], defaultEffort: 'high' } },
    { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro' },
  ],
}

const OPENROUTER: ModelProviderGroup = {
  id: 'openrouter',
  name: 'OpenRouter',
  models: [
    { id: 'anthropic/claude-sonnet-4.5', name: 'Claude Sonnet 4.5' },
    { id: 'openai/gpt-5', name: 'GPT-5' },
    { id: 'meta-llama/llama-4-scout:free', name: 'Llama 4 Scout (free)' },
    { id: 'google/gemini-2.5-flash', name: 'Gemini 2.5 Flash' },
    { id: 'x-ai/grok-4', name: 'Grok 4' },
  ],
}

function listed(id: string, output: number | null, extra: Partial<OpenRouterModel> = {}): OpenRouterModel {
  return {
    id,
    name: id,
    maker: id,
    pricing: { input: output === 0 ? 0 : 1, output },
    contextLength: null,
    maxOutput: null,
    inputModalities: ['text'],
    reasoning: false,
    created: null,
    ...extra,
  }
}

const CATALOG = new Map<string, OpenRouterModel>([
  ['anthropic/claude-sonnet-4.5', listed('anthropic/claude-sonnet-4.5', 15, { inputModalities: ['text', 'image'], reasoning: true, contextLength: 1_000_000 })],
  ['openai/gpt-5', listed('openai/gpt-5', 10)],
  ['meta-llama/llama-4-scout:free', listed('meta-llama/llama-4-scout:free', 0)],
  ['google/gemini-2.5-flash', listed('google/gemini-2.5-flash', 1.5)],
  ['x-ai/grok-4', listed('x-ai/grok-4', 30)],
])

const ALL_TICKED = OPENROUTER.models.map(model => ({ id: model.id, name: model.name }))

function preferences(overrides: Partial<ModelPreferences> = {}): ModelPreferences {
  return { visible: ALL_TICKED, groupBy: 'maker', tiers: { cheapMax: 2, balancedMax: 15 }, ...overrides }
}

const DEFAULT: ModelSelection = { provider: 'deepseek-official', model: 'deepseek-v4-flash' }

function view(overrides: Partial<PickerInput> = {}): PickerView {
  return buildPickerView({
    current: DEFAULT,
    defaultSelection: DEFAULT,
    groups: [DEEPSEEK, OPENROUTER],
    preferences: { preferences: preferences(), catalog: CATALOG },
    query: '',
    autoLabel: 'Auto',
    ...overrides,
  })
}

const headings = (picker: PickerView): string[] => picker.groups.map(group =>
  group.title.kind === 'tier' ? `tier:${group.title.tier}` : group.title.name)

describe('buildPickerView', () => {
  it('pins Auto first on the Host default, with its effort, checked instead of the concrete row', () => {
    const picker = view()
    expect(picker.auto).toMatchObject({
      key: 'auto',
      kind: 'auto',
      name: 'DeepSeek-V4-Flash',
      selection: { provider: 'deepseek-official', model: 'deepseek-v4-flash', reasoningEffort: 'high' },
      checked: true,
    })
    expect(pickerRows(picker)[0]?.key).toBe('auto')
    // One checked row: Auto stands for the default model.
    expect(pickerRows(picker).filter(row => row.checked).map(row => row.key)).toEqual(['auto'])

    const moved = view({ current: { provider: 'deepseek-official', model: 'deepseek-v4-pro' } })
    expect(moved.auto?.checked).toBe(false)
    expect(pickerRows(moved).filter(row => row.checked).map(row => row.key)).toEqual(['deepseek-official/deepseek-v4-pro'])
  })

  it('keeps the plain provider-grouped list without Auto or a switcher when preferences are not served', () => {
    const picker = view({ preferences: null })
    expect(picker.auto).toBeNull()
    expect(picker.groupBy).toBeNull()
    expect(picker.addModelsHint).toBe(false)
    expect(headings(picker)).toEqual(['DeepSeek', 'OpenRouter'])
    expect(picker.groups[1]?.rows).toHaveLength(OPENROUTER.models.length)
    expect(pickerRows(picker).filter(row => row.checked).map(row => row.key)).toEqual(['deepseek-official/deepseek-v4-flash'])
  })

  it('shows only ticked OpenRouter models and leaves other providers unfiltered', () => {
    const picker = view({
      preferences: {
        preferences: preferences({ visible: [{ id: 'openai/gpt-5', name: 'GPT-5' }] }),
        catalog: CATALOG,
      },
    })
    expect(headings(picker)).toEqual(['DeepSeek', 'OpenAI'])
    expect(picker.groups[0]?.rows.map(row => row.name)).toEqual(['DeepSeek-V4-Flash', 'DeepSeek-V4-Pro'])
    expect(picker.groups[1]?.rows.map(row => row.name)).toEqual(['GPT-5'])
  })

  it('groups OpenRouter models by maker, alphabetically, in place of the route group', () => {
    expect(headings(view())).toEqual(['DeepSeek', 'Anthropic', 'Google', 'Meta', 'OpenAI', 'xAI'])
  })

  it('groups OpenRouter models by tier in tier order, with saved thresholds', () => {
    const picker = view({ preferences: { preferences: preferences({ groupBy: 'tier' }), catalog: CATALOG } })
    expect(picker.groupBy).toBe('tier')
    expect(headings(picker)).toEqual(['DeepSeek', 'tier:free', 'tier:cheap', 'tier:balanced', 'tier:capable'])
    expect(picker.groups.find(group => group.key === 'tier:balanced')?.rows.map(row => row.name))
      .toEqual(['Claude Sonnet 4.5', 'GPT-5'])

    const tight = view({
      preferences: { preferences: preferences({ groupBy: 'tier', tiers: { cheapMax: 2, balancedMax: 12 } }), catalog: CATALOG },
    })
    expect(tight.groups.find(group => group.key === 'tier:capable')?.rows.map(row => row.name))
      .toEqual(['Claude Sonnet 4.5', 'Grok 4'])
  })

  it('falls back to Most capable for every OpenRouter model and drops badges without the listing', () => {
    const picker = view({ preferences: { preferences: preferences({ groupBy: 'tier' }), catalog: null } })
    expect(headings(picker)).toEqual(['DeepSeek', 'tier:capable'])
    expect(pickerRows(picker).every(row => row.badges.length === 0)).toBe(true)
  })

  it('badges OpenRouter rows from the listing', () => {
    const sonnet = pickerRows(view()).find(row => row.key === 'openrouter/anthropic/claude-sonnet-4.5')
    expect(sonnet?.badges).toEqual(['vision', 'reasoning', 'long-context'])
  })

  it('hides ticked ids the live listing no longer carries', () => {
    const catalog = new Map(CATALOG)
    catalog.delete('x-ai/grok-4')
    const picker = view({ preferences: { preferences: preferences(), catalog } })
    expect(pickerRows(picker).some(row => row.selection.model === 'x-ai/grok-4')).toBe(false)
  })

  it('keeps the session model in its group, marked not in the list, so the selection never changes silently', () => {
    const current = { provider: 'openrouter', model: 'x-ai/grok-4' }
    const picker = view({
      current,
      preferences: { preferences: preferences({ visible: [{ id: 'openai/gpt-5', name: 'GPT-5' }] }), catalog: CATALOG },
    })
    const grok = picker.groups.find(group => group.key === 'maker:xAI')?.rows[0]
    expect(grok).toMatchObject({ notInList: true, checked: true })
    expect(picker.groups.find(group => group.key === 'maker:OpenAI')?.rows[0]?.notInList).toBe(false)
  })

  it('renders an unticked session model the route does not list, named from the listing, in its maker group', () => {
    const current = { provider: 'openrouter', model: 'newlab/model-x', reasoningEffort: 'high' }
    const catalog = new Map(CATALOG).set('newlab/model-x', listed('newlab/model-x', 1, { name: 'NewLab: Model X', reasoning: true }))
    const picker = view({
      current,
      preferences: { preferences: preferences({ visible: [{ id: 'openai/gpt-5', name: 'GPT-5' }] }), catalog },
    })
    const row = picker.groups.find(group => group.key === 'maker:Newlab')?.rows[0]
    expect(row).toMatchObject({
      key: 'openrouter/newlab/model-x',
      name: 'NewLab: Model X',
      selection: current,
      model: undefined,
      badges: ['reasoning'],
      notInList: true,
      checked: true,
    })
    // Tier grouping places it by its listed price.
    const tiers = view({
      current,
      preferences: { preferences: preferences({ visible: [], groupBy: 'tier' }), catalog },
    })
    expect(tiers.groups.find(group => group.key === 'tier:cheap')?.rows.map(entry => entry.key)).toEqual(['openrouter/newlab/model-x'])
    // Search still finds it.
    expect(pickerRows(view({ current, query: 'model-x', preferences: { preferences: preferences(), catalog } })).map(entry => entry.name))
      .toEqual(['NewLab: Model X'])
  })

  it('falls back to the id, and keeps the row when the openrouter route listed nothing', () => {
    const current = { provider: 'openrouter', model: 'newlab/model-x' }
    const picker = view({ current, groups: [DEEPSEEK], preferences: { preferences: preferences({ visible: [] }), catalog: null } })
    expect(headings(picker)).toEqual(['DeepSeek', 'Newlab'])
    expect(pickerRows(picker).filter(row => row.checked)).toMatchObject([
      { key: 'openrouter/newlab/model-x', name: 'newlab/model-x', notInList: true, providerName: 'openrouter' },
    ])
    // Still ticked but not served (a Host without supplements): not marked "not in your list".
    const ticked = view({
      current,
      preferences: { preferences: preferences({ visible: [{ id: 'newlab/model-x', name: 'Model X' }] }), catalog: null },
    })
    expect(pickerRows(ticked).find(row => row.checked)).toMatchObject({ name: 'Model X', notInList: false })
  })

  it('shows Auto, the other providers, and the Settings hint when nothing is ticked', () => {
    const picker = view({ preferences: { preferences: preferences({ visible: [] }), catalog: CATALOG } })
    expect(picker.auto).not.toBeNull()
    expect(headings(picker)).toEqual(['DeepSeek'])
    expect(picker.addModelsHint).toBe(true)
  })

  it('searches name, id, and maker across groups, hides empty groups, and reports no match', () => {
    expect(pickerRows(view({ query: 'anthropic' })).map(row => row.name)).toEqual(['Claude Sonnet 4.5'])
    expect(pickerRows(view({ query: 'gpt' })).map(row => row.name)).toEqual(['GPT-5'])
    expect(headings(view({ query: 'flash' }))).toEqual(['DeepSeek', 'Google'])
    // Auto matches its label, and the default model it stands for.
    expect(view({ query: 'auto' }).auto).not.toBeNull()
    expect(view({ query: 'auto' }).groups).toEqual([])
    expect(view({ query: 'v4-flash' }).auto).not.toBeNull()
    expect(view({ query: 'sonnet' }).auto).toBeNull()
    const none = view({ query: 'no-such-model' })
    expect(none.noMatch).toBe(true)
    expect(pickerRows(none)).toEqual([])
    // Search also works without preferences.
    expect(pickerRows(view({ preferences: null, query: 'pro' })).map(row => row.name)).toEqual(['DeepSeek-V4-Pro'])
  })
})
