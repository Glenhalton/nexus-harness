---
description: "dsh Web 客户端的「配置」设置分区：供其他插件注册的可折叠标签页，随附用于挑选对话模型选择器中 OpenRouter 模型的「模型偏好」标签页。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-settings-config

[English](README.md) | 中文

## 概述

使用**配置**设置分区调整 Nexus 的工作方式。该分区由一组可折叠标签页组成；每个标签页的标题行显示标题和一句话说明，点击即可展开或收起。其他插件可以添加标签页。本包随附一个：**模型偏好**，用于选择哪些 OpenRouter 模型出现在对话的模型选择器中。无论如何选择，「自动」（宿主的默认模型）始终出现在选择器里。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

在设置里打开**配置**。第一个标签页默认展开；每个标题行只切换自己的标签页，收起的标签页会保留搜索词和筛选条件，直到设置关闭。

**模型偏好**在**你的模型**下列出已挑选的模型，每个都带「移除」。实时目录中已不再列出的模型显示**不可用**；它会一直保存，直到你移除，选择器则会隐藏它。**添加模型**打开目录表格：每个 OpenRouter 模型一行，包含每 1M token 的输入和输出价格、上下文窗口、最大输出、输入类型、是否支持推理、发布日期、价格档位，以及视觉、推理、长上下文徽标。可以按名称、ID 或厂商搜索；按厂商、档位和能力筛选；只看已选；并点击除输入类型外的任一列标题排序。勾选一行会立即保存。如果宿主拒绝写入，勾选会被撤销并出现提示。如果目录无法加载，表格显示错误和「重试」；如果只是刷新失败，已保存的副本仍然可见，旁边附一条简短提示。

要贡献一个标签页，带 `id`、`order` 和本地化的 `label` 注册进 `settings.config.tab`，并通过 `ctx.slots.inject('settings.config.tab', () => ctx.slots.register(...))` 注册，使注册跟随分区的声明。分区会渲染你的组件两次：在标题行里传 `view: 'summary'`（返回一行文字），在标签页首次展开后于其区域内传 `view: 'page'`。功能文案留在你自己插件的字典里。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

浏览器半侧注册一个 `settings.section` 条目（`id: 'config'`，位于「模型」与「内置插件」之间），声明 `settings.config.tab`——一个类型定义在 [ui-settings](../ui-settings/README.zh.md) 中的根级 list slot。分区的 `inject` 把 slot 账本投影成按序排列、标签随当前语言的行，在账本版本或语言修订变化前保持缓存。每个标题行是一个带 `aria-expanded` 和 `aria-controls` 的按钮，指向一个以该标题命名的 `region`；区域在首次展开时挂载页面，隐藏时保持挂载。

「模型偏好」标签页通过 `ctx.configForms.whileServed(['model-preferences'], …)` 注册，因此没有 [dsh-host-model-preferences](../../host/model-preferences/README.zh.md) 的部署只显示分区而没有该标签页。一个控制器把两个来源合成一个快照，由渲染器绑定为 `useModelPreferences`：`model-preferences` 命名空间的共享配置表单，以及 `modelPreferences` Remote 的 `catalog()`。目录在标签页首次订阅时读取，而不是在插件启动时；「重试」调用 `refreshCatalog()`。`connection/reset` 会丢弃目录和进行中的应答，标签页打开时立即重新读取，否则在下次打开时读取。读取失败时保留已显示的模型并标记为过期。勾选会用 `form.set('visible', …)` 写入完整的 `visible` 列表并立即显示。重叠的写入只有最后一次决定视图：被拒绝或传输失败时丢弃乐观列表，于是显示表单重新加载的宿主值，失败计数驱动一条提示。档位、徽标、厂商名和搜索来自宿主包的浏览器安全 `./shared` 子路径，由打包内联。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [dsh-host-model-preferences](../../host/model-preferences/README.zh.md)——命名空间、目录 Remote 与档位规则。
- [ui-settings](../ui-settings/README.zh.md)——声明 `settings.section` 与 `settings.config.tab` 的领域底座。
- [ui-settings-plugins](../ui-settings-plugins/README.zh.md)——本分区的标签页框架所参照的同级分区。

-----

<a id="model-experience"></a>
## 模型体验

无，因为本包是浏览器侧的设置界面，不注册任何模型界面。

#### KV Cache 影响

无；本包既不组装也不发送提供方请求。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **分区可能没有标签页**——宿主不提供 `model-preferences` 且没有其他插件贡献标签页时，「配置」只显示空提示。
- **表格渲染所有行**——约 350 行在没有虚拟化的情况下渲染，表格在固定高度的框内滚动。
- **写入失败提示位于标签页内**——写入进行中关闭设置会丢掉提示；重新打开时仍能看到被撤销的勾选。
- **运行时不变量：** 不发布伴生包。分区除其投影的 slot 账本外不拥有任何关系，标签页的状态就是宿主的设置文档。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
