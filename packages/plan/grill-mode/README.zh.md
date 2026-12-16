---
description: "面向用户与维护者的拷问模式说明：用于选择、配置或排查带拷问引导、/grill 命令与经用户评审退出的逐 agent（智能体）对齐访谈功能。"
kind: "package-reference"
---

# @deepseek-ai/dsh-grill-mode

[English](README.md) | 中文

## 概述

拷问模式在执行之前引导 agent 完成 NEXUS 拷问访谈流程。用 `/grill` 进入，并可附带一个主题；用 `/grill off` 离开，在 `finish_grilling` 中批准评审以继续，或反馈意见以要求进一步澄清。部署方定义的或默认的拷问引导会让 agent 一次一个问题地解决各个决策分支。激活状态会在会话恢复和 fork 后保留。当你希望 agent 行动或写代码之前先完成严格的前期对齐时，选择拷问模式。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)

-----

<a id="use-this-package"></a>
## 使用本包

拷问模式激活时，agent 按结构化的访谈指令工作：
1. 梳理尚未决定的决策分支。
2. 使用 `ask_user_question` 一次只问一个问题。
3. 确认不在范围内的边界。
4. 最后调用 `finish_grilling`，提交完整的 `## Grilling` 记录。

### 最小配置

本包开箱即用默认的 NEXUS 拷问引导，也接受自定义引导：

```yaml
- name: '@deepseek-ai/dsh-grill-mode'
  config:
    section: |
      You are in grilling mode. Resolve all design decisions before implementation.
```

### 进入与离开拷问模式

输入 `/grill` 进入拷问模式，或输入 `/grill <topic>` 带着初始主题进入。输入 `/grill off` 直接离开拷问模式。

访谈完成后，agent 会调用 `finish_grilling` 并提交 Markdown 格式的对齐记录。审阅该记录并选择 `Approve`，即可结束拷问并继续工作。

-----

<a id="understand-the-implementation"></a>
## 理解实现

### 持久状态与会话投影

本包持久化一个仅写入日志的事件 `grill/mode`，最后一次记录的值即为当前状态。`grill` 投影单元把已记录的 `/grill` 命令运行折叠为候选目标，并跟踪 `{ active, pending }`。

### 源码地图

| 文件 | 作用 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：`Config` schema、`ctx.grillMode` 服务、`grill:policy` 段落、`/grill` 命令、`finish_grilling` 工具 |
| [`src/types.ts`](src/types.ts) | `grill` 投影键声明与 `GrillProjection` 传输值 |
| [`src/client.ts`](src/client.ts) | 类型的客户端命名空间再导出 |
| [`src/invariant.ts`](src/invariant.ts) | 不变量配套模块：校验 `grill/mode` 载荷结构 |

-----

<a id="model-experience"></a>
## 模型体验

### 拷问策略系统提示词

#### 模型看到什么

拷问模式激活时，模型会看到已配置的 `section` 文本（或默认的 NEXUS 拷问引导），作为 `grill:policy` 段落，排在计划策略段落之后紧邻的位置；未激活模式不贡献任何文本。

#### Token 影响

未激活模式不增加 token；激活模式把引导段落加入每个请求。

#### KV Cache 影响

该段落在拷问模式内保持稳定，但进入或离开会从 `grill:policy` 位置起改变系统提示词。

### 人类命令与结束工具

#### 模型看到什么

`/grill` 与 `/grill off` 留在模型历史之外。非空主题会通过 `agent.steer()` 成为一条用户消息 `Topic to grill: <topic>`。`finish_grilling` 工具接受一个必填的 `record` 字符串；批准时返回一条简短确认，反馈意见或被关闭的评审则以工具错误返回，并保持拷问模式激活。

#### Token 影响

可选的主题消息以及 `finish_grilling` 的调用与结果产生常规历史 token 成本；工具 schema 出现在每个请求中。

#### KV Cache 影响

主题消息与工具交互是仅追加的对话增长。
