# Nexus Harness

[English](README.md) | 中文

Nexus Harness 是 [NEXUS Framework](https://nexus.glenhalton.com) 的执行框架与交互界面。它让智能体的每一轮都立足于项目的 NEXUS 大脑（计划、规格、知识与技能），让你始终能看见并引导智能体知道什么、正在做什么，并让对齐成为智能体写代码之前必须执行的一步。

它构建于 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 之上，这是由 [DeepSeek AI](https://deepseek.com) 开发、以 MIT 许可证开源的智能体框架。[DeepSeek Harness 一节](#built-on-deepseek-harness)说明了哪些来自上游。[Nexus 新增的内容](#what-nexus-adds)中列出的一切均在本仓库中构建。

<a id="what-nexus-adds"></a>
## Nexus 新增的内容

### 项目大脑锚定

- **环境式大脑上下文**（[`nexus-brain-context`](packages/experimental/nexus-brain-context/README.zh.md)）。每一轮开始时，框架注入项目的 NEXUS 上下文包：当前计划及其下一步、匹配的知识条目、相关技能与项目体征。智能体每一轮开始时就已掌握方向，无需为此花费工具调用。上下文限定在工作区根目录内，父目录中的 `.nexus/` 无法接管。
- **进程内大脑工具**（[`tool-nexus-brain`](packages/experimental/tool-nexus-brain/README.zh.md)）。`nexus_*` 大脑工具（计划、知识、doctor、项目图谱、计划生命周期与对齐记录）直接作为原生框架工具挂载，而不是作为单独的 MCP 进程。
- **NEXUS 技能。** 按 NEXUS `SKILL_SPEC` v2 前置元数据编写的技能可加载到框架的技能工具中，用户级技能可限定到指定项目。

### Web 界面中的可见性与控制

- **大脑标签与计划页签**（[`ui-nexus-brain-indicator`](packages/client/ui-nexus-brain-indicator/README.zh.md)）。头部标签如实显示文件夹是否有 NEXUS 大脑，并在一轮之后显示其计划、分支与偏离。侧边栏中的 "Nexus Plan" 页签显示当前计划的清单。
- **子智能体阅读视图。** 并排面板在父会话旁显示子智能体的记录。`list_agents` 报告每个子智能体的实时工具调用、写入、编辑与最近使用的工具，长时间运行的子智能体不会被误中断。

### 先对齐，再写代码

- **拷问模式**（[`grill-mode`](packages/plan/grill-mode/README.zh.md)）。`/grill` 带领智能体完成 NEXUS 拷问访谈：一次一个问题，解决每个决策分支，然后由 `finish_grilling` 在开工前记录对齐结果。
- **如实的目标轮次。** 子智能体运行期间，自动目标续行会暂停；收尾必须先写明目标与计划状态，并附上"已验证与未验证"摘要。

### 面向不常用终端的用户的上手流程

- **一键设置 NEXUS**（[`nexus-setup`](packages/host/nexus-setup/README.zh.md) 与 [`ui-nexus-setup`](packages/client/ui-nexus-setup/README.zh.md)）。没有 `.nexus/` 的文件夹会显示一个通俗易懂的"Set up NEXUS"对话框，通过内置 CLI 完成脚手架。
- **桌面端欢迎流程。** 选择或创建项目文件夹、设置 NEXUS，并添加 `nexus` 与 `nexus-code` 终端命令，全部在应用内完成。

### 模型

- **模型偏好**（`model-preferences`、`ui-settings-config`）。设置 → Config 以可筛选的对比表格列出实时 OpenRouter 目录：价格、上下文窗口、输入类型、推理能力与发布日期。由你选择聊天模型选择器显示哪些模型。选择器以 Auto（你的默认模型）开头，支持搜索，并可按厂商或价格档位分组。
- **本地模型。** 设置 → Models 中的 Ollama 快速添加卡片，带有本地 Ollama 所需的请求头，无需 API 密钥。
- **提供方韧性。** 当提供方返回 HTTP 402 额度限制错误时（例如 OpenRouter），框架会降低 `maxTokens` 并重试，为该路由记住这一上限，并在配置的 `fallbackModels` 之间故障转移。嵌套的厂商错误负载会被解开为可读的提示。
- **模型控制。** 已配置的模型可以开启或关闭，推理强度默认为中等。

### Nexus 标识与分发

- **Nexus 主题**（[`ui-brand-nexus`](packages/client/ui-brand-nexus/README.zh.md)、`ui-theme`、`ui-layout`）。新增 Nexus 外观模式（首次运行的默认值）、覆盖在动态环境背景上的玻璃面板、遍布 Web 界面的 Nexus 标识，以及终端启动横幅。
- **npm 分发**（[`@nexus-framework/harness`](apps/nexus-harness/README.zh.md)）。预构建的 JavaScript，仅含运行时依赖。提供 `nexus-code` 与 `nexus-harness`，并与 [`@nexus-framework/cli`](https://www.npmjs.com/package/@nexus-framework/cli) 共享 `nexus` 命令，二者从不冲突。
- **桌面应用。** Nexus Harness 图标与安装程序品牌，通过 GitHub Releases 发布，可选代码签名。

[更新日志](CHANGELOG.md)按版本记录了这些变更。

<a id="run"></a>
## 运行

请先阅读[安全须知](SAFETY.zh.md)。智能体可以在你提供的文件夹中运行 shell 命令并编辑文件。

### 通过 NEXUS CLI（推荐）

在 NEXUS 项目中：

```sh
nexus harness
```

这会让会话立足于项目大脑，并在 `http://localhost:3080` 打开 Web 界面。

### 通过 npm

需要 Node.js `^22.19.0 || >=24.0.0`。

```sh
npm i -g @nexus-framework/harness
nexus-harness web
```

使用 `--port` 选择端口，使用 `--no-open` 不打开浏览器。[包的 README](apps/nexus-harness/README.zh.md) 介绍了它安装的命令。

<a id="run-from-source"></a>
### 从源码运行

```sh
git clone https://github.com/Glenhalton/nexus-harness.git
cd nexus-harness
pnpm install
pnpm run build
pnpm dsh web
```

`pnpm run build` 准备仓库产物，`pnpm dsh web` 直接运行它们而不重新构建。

## 开发

从[开发指南](docs/development.zh.md)和[架构文档](docs/architecture.zh.md)开始。`pnpm run dev:web` 在你编辑时构建、提供并重新构建客户端包，`make help` 列出 Web 与 Desktop 的 Make 目标。智能体遵循 [AGENTS.md](AGENTS.md)，[CONTRIBUTING.zh.md](CONTRIBUTING.zh.md) 介绍如何贡献。

请在 [github.com/Glenhalton/nexus-harness/issues](https://github.com/Glenhalton/nexus-harness/issues) 报告问题。

<a id="built-on-deepseek-harness"></a>
## 构建于 DeepSeek Harness 之上

Nexus Harness 是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（`dsh`）的分支，后者由 [DeepSeek AI](https://deepseek.com) 开发；本仓库会定期合并其上游版本。它所依托的基础来自上游：

- 基于 [Cordis](https://github.com/cordiverse/cordis) 的**一切皆插件**架构，见论文 [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512)；
- 智能体循环、会话、工具、子智能体、目标、计划、技能与 MCP 支持；
- 多提供方 LLM 层，包括 Nexus 所扩展的 pi-ai 适配器；
- 沙箱、凭据与设置；
- Web、Desktop、CLI 与 SDK 应用及其包结构。

`@deepseek-ai/*` 下的包名与 `dsh` 命令来自上游，保留它们是为了让上游变更能持续顺利合并。上游文档位于 [deepseek-harness.github.io/deepseek-harness](https://deepseek-harness.github.io/deepseek-harness/)。感谢 DeepSeek Harness 的作者与贡献者。

如需引用上游工作：

```bibtex
@misc{deepseek-harness2026,
  title={DeepSeek Harness: Everything is a Plugin},
  author={DeepSeek-AI},
  year={2026},
  publisher={GitHub},
  howpublished={\url{https://github.com/deepseek-ai/deepseek-harness}},
}
```

## 许可证

DeepSeek Harness 以 [MIT 许可证](LICENSE)授权，其版权声明保留在本仓库及每个分发版本中。`@nexus-framework/harness` 分发版本受 [NEXUS Harness Distribution License](apps/nexus-harness/LICENSE) 约束，该许可证为源自 DeepSeek Harness 的部分保留上游 MIT 声明。

第三方依赖及其许可证列于 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
