/** Locale bundles for the Config settings section and its Model Preferences tab. */

/** Locale keys the section and the Model Preferences tab render. */
export type ConfigSettingsLocaleKey =
  // Section chrome.
  | 'nav' | 'title' | 'intro' | 'empty'
  // Model Preferences tab: header and summary.
  | 'mp.tab' | 'mp.description' | 'mp.headline' | 'mp.headlineUnknown' | 'mp.auto'
  // Your models.
  | 'mp.yours' | 'mp.yoursEmpty' | 'mp.remove' | 'mp.removeNamed' | 'mp.unavailable' | 'mp.unavailableHint'
  | 'mp.add' | 'mp.hideCatalog'
  // Catalog states.
  | 'mp.loading' | 'mp.loadFailed' | 'mp.retry' | 'mp.retrying' | 'mp.stale' | 'mp.readOnly' | 'mp.saveFailed'
  // Filters.
  | 'mp.catalog' | 'mp.search' | 'mp.maker' | 'mp.allMakers' | 'mp.tier' | 'mp.allTiers' | 'mp.capabilities'
  | 'mp.selectedOnly' | 'mp.count' | 'mp.noMatch'
  // Columns.
  | 'mp.col.pick' | 'mp.col.name' | 'mp.col.maker' | 'mp.col.input' | 'mp.col.output' | 'mp.col.context'
  | 'mp.col.maxOutput' | 'mp.col.inputs' | 'mp.col.reasoning' | 'mp.col.released' | 'mp.col.tier'
  | 'mp.pickNamed'
  // Values.
  | 'mp.free' | 'mp.yes' | 'mp.no'
  | 'mp.tier.free' | 'mp.tier.cheap' | 'mp.tier.balanced' | 'mp.tier.capable'
  | 'mp.badge.vision' | 'mp.badge.reasoning' | 'mp.badge.long-context'

/** English copy. */
export const en: Record<ConfigSettingsLocaleKey, string> = {
  'nav': 'Config',
  'title': 'Config',
  'intro': 'Tune how Nexus works for you.',
  'empty': 'This deployment has nothing to configure here.',

  'mp.tab': 'Model Preferences',
  'mp.description': 'Choose which models appear in the chat model picker.',
  'mp.headline': 'Choose from {count} models available through Nexus.',
  'mp.headlineUnknown': 'Choose from the models available through Nexus.',
  'mp.auto': 'Auto (your default model) is always available.',

  'mp.yours': 'Your models',
  'mp.yoursEmpty': 'No models picked yet, so the picker shows only Auto. Add models to compare and switch between them.',
  'mp.remove': 'Remove',
  'mp.removeNamed': 'Remove {name}',
  'mp.unavailable': 'Unavailable',
  'mp.unavailableHint': 'This model is no longer offered, so the picker hides it.',
  'mp.add': 'Add models',
  'mp.hideCatalog': 'Hide model list',

  'mp.loading': 'Loading models',
  'mp.loadFailed': 'Couldn’t load the model list.',
  'mp.retry': 'Retry',
  'mp.retrying': 'Retrying…',
  'mp.stale': 'Showing saved data; the latest list couldn’t be loaded.',
  'mp.readOnly': 'This deployment stores settings read-only.',
  'mp.saveFailed': 'Couldn’t save your model list. Your last change was undone.',

  'mp.catalog': 'All models',
  'mp.search': 'Search by name, ID, or maker',
  'mp.maker': 'Maker',
  'mp.allMakers': 'All makers',
  'mp.tier': 'Tier',
  'mp.allTiers': 'All tiers',
  'mp.capabilities': 'Capabilities',
  'mp.selectedOnly': 'Show selected only',
  'mp.count': '{shown} of {total} models',
  'mp.noMatch': 'No models match these filters.',

  'mp.col.pick': 'Show in picker',
  'mp.col.name': 'Name',
  'mp.col.maker': 'Maker',
  'mp.col.input': 'Input $/1M',
  'mp.col.output': 'Output $/1M',
  'mp.col.context': 'Context',
  'mp.col.maxOutput': 'Max output',
  'mp.col.inputs': 'Inputs',
  'mp.col.reasoning': 'Reasoning',
  'mp.col.released': 'Released',
  'mp.col.tier': 'Tier',
  'mp.pickNamed': 'Show {name} in the picker',

  'mp.free': 'Free',
  'mp.yes': 'Yes',
  'mp.no': 'No',
  'mp.tier.free': 'Free',
  'mp.tier.cheap': 'Fast & cheap',
  'mp.tier.balanced': 'Balanced',
  'mp.tier.capable': 'Most capable',
  'mp.badge.vision': 'Vision',
  'mp.badge.reasoning': 'Reasoning',
  'mp.badge.long-context': 'Long context',
}

/** Simplified Chinese copy. */
export const zh: Record<ConfigSettingsLocaleKey, string> = {
  'nav': '配置',
  'title': '配置',
  'intro': '按你的习惯调整 Nexus。',
  'empty': '本部署在这里没有可配置的内容。',

  'mp.tab': '模型偏好',
  'mp.description': '选择哪些模型出现在对话的模型选择器中。',
  'mp.headline': '可从 Nexus 提供的 {count} 个模型中挑选。',
  'mp.headlineUnknown': '可从 Nexus 提供的模型中挑选。',
  'mp.auto': '自动（你的默认模型）始终可用。',

  'mp.yours': '你的模型',
  'mp.yoursEmpty': '尚未挑选模型，选择器中只显示「自动」。添加模型后即可比较和切换。',
  'mp.remove': '移除',
  'mp.removeNamed': '移除 {name}',
  'mp.unavailable': '不可用',
  'mp.unavailableHint': '该模型已不再提供，选择器中不会显示它。',
  'mp.add': '添加模型',
  'mp.hideCatalog': '收起模型列表',

  'mp.loading': '正在加载模型',
  'mp.loadFailed': '无法加载模型列表',
  'mp.retry': '重试',
  'mp.retrying': '重试中…',
  'mp.stale': '正在显示已保存的数据，最新列表加载失败',
  'mp.readOnly': '本部署的设置为只读。',
  'mp.saveFailed': '模型列表保存失败，已撤销你刚才的修改',

  'mp.catalog': '全部模型',
  'mp.search': '按名称、ID 或厂商搜索',
  'mp.maker': '厂商',
  'mp.allMakers': '全部厂商',
  'mp.tier': '档位',
  'mp.allTiers': '全部档位',
  'mp.capabilities': '能力',
  'mp.selectedOnly': '只看已选',
  'mp.count': '{shown} / {total} 个模型',
  'mp.noMatch': '没有符合筛选条件的模型。',

  'mp.col.pick': '在选择器中显示',
  'mp.col.name': '名称',
  'mp.col.maker': '厂商',
  'mp.col.input': '输入 $/1M',
  'mp.col.output': '输出 $/1M',
  'mp.col.context': '上下文',
  'mp.col.maxOutput': '最大输出',
  'mp.col.inputs': '输入类型',
  'mp.col.reasoning': '推理',
  'mp.col.released': '发布日期',
  'mp.col.tier': '档位',
  'mp.pickNamed': '在选择器中显示 {name}',

  'mp.free': '免费',
  'mp.yes': '是',
  'mp.no': '否',
  'mp.tier.free': '免费',
  'mp.tier.cheap': '快速实惠',
  'mp.tier.balanced': '均衡',
  'mp.tier.capable': '能力最强',
  'mp.badge.vision': '视觉',
  'mp.badge.reasoning': '推理',
  'mp.badge.long-context': '长上下文',
}
