# @nexus-framework/harness

[English](README.md) | 中文

> NEXUS Framework 官方的 AI 原生执行框架与 Web 界面。

## 概述

`@nexus-framework/harness` 为 NEXUS 项目提供完整的执行环境、交互式 Web 界面、终端运行器以及 Cordis 插件架构。它随附预构建的 JavaScript，因此启动时无需任何编译，一次安装即可获得整套终端工具。

需要 Node.js `^22.19.0 || >=24.0.0`。

## 安装

```bash
npm i -g @nexus-framework/harness
```

这会把以下命令加入你的 `PATH`：

| 命令 | 运行的内容 |
|---------|--------------|
| `nexus` | NEXUS CLI：在全局安装的 `@nexus-framework/cli` 与 harness 内置副本之间取较新者 |
| `nexus-code` | harness CLI |
| `nexus-harness` | harness CLI（与 `nexus-code` 相同） |
| `harness`、`dsh` | harness CLI 的兼容别名 |

### 与 `@nexus-framework/cli` 一起使用

你可以按任意顺序同时全局安装 harness 与独立 CLI。二者共享同一个 `nexus` 命令，且从不会因 `EEXIST` 失败：

- **`@nexus-framework/cli` 在 npm 上拥有 `nexus`。** harness 不声明 `nexus` bin。如果 `nexus` 尚不存在，harness 会在安装后添加一个：位于 `<global node_modules>/@nexus-framework/cli` 的小型占位包（版本 `0.0.0-harness-stub`，标记为 `"nexusOwner": "@nexus-framework/harness"`），外加 npm 本会为它创建的链接。如果 postinstall 没有运行（`--ignore-scripts`、pnpm 或 yarn），则由第一次启动 `nexus-code` 时添加。对于 pnpm 与 yarn，它会在 `nexus-code` 旁写入一个带标记的 shim，且仅在你的 `PATH` 上没有 `nexus` 时才这样做。
- **之后安装 CLI 只会替换占位包。** npm 会像接受任何其他包升级一样接受它，因此 `npm i -g @nexus-framework/cli` 无需 `--force` 即可成功。harness 从不覆盖并非由它创建的 `nexus`。
- **由最新的 CLI 响应。** 无论哪个安装运行 `nexus`，都会把自己的 CLI 版本与另一个安装的版本比较，并运行较新的那个。因此安装任一包都相当于对同一命令进行升级（或降级）。`nexus --version` 会显示由哪个安装响应：纯版本号表示独立 CLI，`1.6.0 (via @nexus-framework/harness)` 表示 harness 内置的副本。设置 `NEXUS_BIN_DELEGATED=1` 可在单次运行中关闭这种移交。

卸载其中之一时会发生什么：

| 你卸载的 | 之后的 `nexus` |
|---------------|--------------------|
| harness（保留 CLI） | 独立 CLI 继续响应。 |
| CLI（保留 harness） | npm 会随 CLI 一起移除 `nexus`。下次启动 `nexus-code` 时（或执行 `npm i -g @nexus-framework/harness` 后），它会恢复，并由 harness 提供。 |
| harness，且它是唯一安装 | 占位包保留，并会打印如何找回 CLI。运行 `npm i -g @nexus-framework/cli`，或运行 `npm uninstall -g @nexus-framework/cli` 把占位包也一并移除。 |

`npm ls -g` 会把占位包列为 `@nexus-framework/cli@0.0.0-harness-stub`，而 `npm update -g` 会用真正的 CLI 替换它。这没有问题，因为无论如何都由最新的 CLI 响应。

Nexus Desktop 的“Add nexus to Terminal”会把 `~/.nexus/bin` 放在你的 `PATH` 最前面。它的 `nexus`（应用内置的 CLI）会先于任何 npm 全局安装响应，无论它们的版本如何。

## 快速开始

### 通过 NEXUS CLI（推荐）

在任意 NEXUS 项目中运行：

```bash
nexus harness
```

这会自动让会话立足于项目的大脑（`.nexus/docs/index.md`、活动计划与技能），并在 `http://localhost:3080` 启动 Web 界面。

### 直接使用

```bash
# Launch the web interface on port 3080
nexus-harness web --port 3080

# Launch on a specific port without auto-opening the browser
nexus-harness web --port 8080 --no-open

# On demand, without a global install
npx -y @nexus-framework/harness web --port 3080
```

## 功能

- **大脑同步**：实时标签显示活动计划状态、项目体征与定向记忆。
- **现代 Web 仪表盘**：神经矢量品牌风格、深色模式、响应式布局与实时会话跟踪。
- **Cordis 插件架构**：模块化、可扩展的运行时，支持动态加载插件。
- **多模型支持**：直接支持 DeepSeek、Claude、Codex、Ollama 以及本地 OpenAI 兼容端点。

## 许可证

专有新增与修改内容 © 2026 GDA Africa 与 NEXUS Framework Contributors。保留所有权利。
上游组件 © 2026 DeepSeek，依据 MIT 许可证授权。完整法律文本与第三方声明见 [LICENSE](LICENSE)。
