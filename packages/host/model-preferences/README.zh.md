---
description: "聊天模型偏好的 Host 所有者：model-preferences 设置命名空间、提供实时 OpenRouter 目录（一天缓存、离线可用）的 modelPreferences Remote，以及为 openrouter 路由补充已勾选模型。"
kind: "package-reference"
---

# @deepseek-ai/dsh-host-model-preferences

[English](README.md) | 中文

## Summary

挂载本包后，用户可以挑选聊天模型选择器中显示哪些 OpenRouter 模型。它拥有 `model-preferences` 设置命名空间（已勾选的模型、选择器分组方式和价格档位边界），通过 `modelPreferences/catalog` 与 `modelPreferences/refreshCatalog` 两个 Remote 方法向客户端提供公开的 OpenRouter 模型列表，并让 llm-pi-ai 的 `openrouter` 路由接受每个已勾选的 id，包括比 pi-ai 内置目录更新的 id。浏览器代码通过 `./shared` 子路径共享档位、徽标、厂商和搜索辅助函数。

## Table of Contents

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延后工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

添加一行 Host 条目；条目 id 即设置命名空间，请保持为 `model-preferences`：

```yaml
- id: model-preferences
  name: '@deepseek-ai/dsh-host-model-preferences'
```

### 设置命名空间

| 字段 | 默认值 | 含义 |
|---|---|---|
| `visible` | `[]` | 已勾选的 OpenRouter 模型，形如 `{ id, name }`；保存名称是为了让选择器离线可用。 |
| `groupBy` | `maker` | 选择器分组方式，`maker` 或 `tier`。 |
| `tiers.cheapMax` | `2` | 每百万输出 token 价格低于此值的付费模型属于 `cheap`。 |
| `tiers.balancedMax` | `15` | 输出价格不超过此值的模型属于 `balanced`，超过则属于 `capable`。`cheapMax` 大于 `balancedMax` 时按 `balancedMax` 截断。 |

所有字段都是 volatile：浏览器通过 `ctx.configForms.get(MODEL_PREFERENCES_NAMESPACE)` 编辑，修改无需重新加载即可生效。服务不注册自动设置页，展示由 Model Preferences 标签页负责。

### 目录 Remote

`catalog()` 返回 `OpenRouterCatalogSnapshot`：规范化后的模型（id、名称、厂商、每百万 token 的输入与输出美元价格、上下文长度、最大输出、输入模态、是否支持推理、发布时间）、该副本的获取时间、`stale` 标志以及最近一次刷新的 `error`。不足 24 小时的副本直接返回，不发请求；更旧的副本会重新获取。获取失败时返回最后一次成功的副本，并设置 `stale`、在 `error` 中给出原因；完全没有副本时 `models` 为空，标签页据此显示错误与重试按钮。获取失败后的一分钟内，`catalog()` 直接返回同一结果而不再发请求，离线的 Host 不会被每个读取方反复触发。`refreshCatalog()` 无论副本新旧或刚刚失败都会重新获取。

超过 9999-12-31 的 `created`（不是纪元秒）以及换算到每百万 token 后溢出的价格都规范化为 `null`；读取缓存文件时会再次施加该边界。

### 共享辅助函数

`@deepseek-ai/dsh-host-model-preferences/shared` 导出 `MODEL_PREFERENCES_NAMESPACE`、`OPENROUTER_ROUTE`、各项默认值、`classifyTier`、`badges`、`makerOf` 和 `searchModels`。该模块没有运行时导入，Client 包会打包一份私有副本。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

### 设计思路

服务是一个 Cordis Service：它的 `Config` 就是设置表单，Remote 方法委托给同一个 `OpenRouterCatalog` 缓存。缓存不带凭据请求 `https://openrouter.ai/api/v1/models`，按声明长度和实际读取字节两道检查拒绝超过 16 MiB 的响应，20 秒未应答即放弃，并发读取共享同一个进行中的请求。由 profile 启动的 Host 会把每个成功副本原子写入 `<dsh home>/cache/openrouter-models.json`，启动时只从该文件填充内存而不访问网络；裸组合只在内存中保存副本。

### 路由补充

`@deepseek-ai/dsh-llm-pi-ai` 的 `openrouter` 路由只接受 pi-ai 内置目录中的 id。本服务提供适配器的可选 `llmPiAiModelSupplements` 接缝：每个已勾选的 id 成为一条补充，携带列表中的上下文窗口、输出上限和 pi-ai 可声明的模态。适配器只在未收窄的内置目录旁追加补充；快照在勾选、保留列表或目录变化前保持同一引用。

### 取消勾选的模型仍被服务

聊天可能选中了用户之后取消勾选的模型。它的选择不能被悄悄改变，所以下一轮不能以 `UNKNOWN_MODEL` 失败。因此服务在观察到勾选的那一刻（启动时以及每次 `loader/volatile-update`）就保留该 id，补充时先列出当前勾选，再列出已不再勾选的保留 id。由 profile 启动的 Host 会把保留列表原子写入 `<dsh home>/model-preferences-retained.json`，与 `settings.yaml` 放在一起而不是 `cache/` 下，因为丢失它会让这类聊天失效。只有当一次新鲜且成功的目录不再列出某个保留 id 时才会遗忘它，此时对它的任何请求本来也不会成功。

Host 不会枚举哪些会话仍选择某个保留 id：会话选择存放在按会话惰性折叠的投影中，为修剪一个很短的列表而读取所有持久会话并不值得。因此保留 id 也会留在 Host 模型目录的 `openrouter` 分组中；聊天选择器会隐藏它们，除非某个会话正在使用，此时标记为“不在你的列表中”。

### 源码地图

| 文件 | 作用 |
|---|---|
| [`src/index.ts`](src/index.ts) | `ModelPreferencesService`：设置 `Config`、`modelPreferences` Remote 与路由补充 |
| [`src/catalog.ts`](src/catalog.ts) | 列表获取、规范化、有界读取、失败退避以及内存与磁盘缓存 |
| [`src/retained.ts`](src/retained.ts) | 取消勾选后仍保留在路由上的已勾选 id 的持久列表 |
| [`src/settings.ts`](src/settings.ts) | `model-preferences` 的 schemastery 模式 |
| [`src/shared.ts`](src/shared.ts) | 浏览器安全的常量与纯函数 |
| [`src/types.ts`](src/types.ts) | 客户端安全的载荷与偏好类型 |
| — | No runtime invariant companion is published；本服务不拥有其他包需要观察的关系。 |

Typert 生成 `./typert` 与 `./remote` 暴露的 Host 和 Client Remote 产物。

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [Remote 组装](../../api/remotes/README.zh.md) —— 客户端如何在不导入本包 Host 入口的情况下调用 `modelPreferences/*`。
- [pi-ai 适配器](../../llm/llm-pi-ai/README.zh.md) —— 这些补充所扩展的 `openrouter` 路由。

-----

<a id="model-experience"></a>
## Model Experience

无，本服务不添加提示词、工具或会话事件，只决定 `openrouter` 路由接受哪些 OpenRouter 模型 id。

#### KV Cache effect

无；与任何模型切换一样，选择另一个模型会使用另一份提供方缓存。

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **补充的模型无法经 pi-ai 推理** —— 不在 pi-ai 内置目录中的 id 没有推理级别映射，因此在 pi-ai 目录跟上之前，选择器不会为它提供推理强度控制。
- **仅一条路由** —— 补充只作用于键名为 `openrouter` 的路由；以其他名称配置 OpenRouter 路由的部署能获得目录与偏好，但没有补充。
- **保留 id 按目录而非会话使用来修剪** —— 取消勾选的 id 会一直留在 `openrouter` 路由上，直到 OpenRouter 不再列出它，即使已没有聊天选择它。列表只会因用户勾选过的 id 而增长。
- **时点列表** —— Remote 不提供变更订阅；客户端在重试或重新挂载时重新读取。

<a id="dev-note"></a>
### Dev Note

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
