# Nexus Harness

English | [中文](README.zh.md)

Nexus Harness is the execution harness and interface of the [NEXUS Framework](https://nexus.glenhalton.com). It grounds every agent turn in your project's NEXUS brain (its plans, specs, knowledge and skills), keeps you able to see and steer what the agent knows and is doing, and makes alignment a step the agent runs before it writes code.

It is built on [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness), the open-source, MIT-licensed agent harness by [DeepSeek AI](https://deepseek.com). The [section on DeepSeek Harness](#built-on-deepseek-harness) says what comes from upstream. Everything listed under [What Nexus adds](#what-nexus-adds) was built in this repository.

<a id="what-nexus-adds"></a>
## What Nexus adds

### Project-brain grounding

- **Ambient brain context** ([`nexus-brain-context`](packages/experimental/nexus-brain-context/README.md)). At the start of each turn, the harness injects the project's NEXUS context pack: the active plan and its next step, matching knowledge entries, relevant skills and vital signs. The agent starts each turn already oriented, without spending tool calls on it. The context is bounded to the workspace root, so a `.nexus/` in a parent folder can't take over.
- **In-process brain tools** ([`tool-nexus-brain`](packages/experimental/tool-nexus-brain/README.md)). The `nexus_*` brain tools (plans, knowledge, doctor, project graph, plan lifecycle and alignment records) are mounted directly as native harness tools, not as a separate MCP process.
- **NEXUS skills.** Skills written to the NEXUS `SKILL_SPEC` v2 frontmatter load into the harness skill tool, and user-level skills can be scoped to named projects.

### Visibility and control in the Web UI

- **Brain chip and plan tab** ([`ui-nexus-brain-indicator`](packages/client/ui-nexus-brain-indicator/README.md)). A header chip reports honestly whether the folder has a NEXUS brain and, after a turn, its plan, branch and drift. A "Nexus Plan" tab in the sidebar shows the active plan's checklist.
- **Subagent read view.** A side-by-side panel shows a subagent's transcript next to the parent conversation. `list_agents` reports each child's live tool calls, writes, edits and last tool, so a long-running child isn't interrupted by mistake.

### Alignment before code

- **Grill mode** ([`grill-mode`](packages/plan/grill-mode/README.md)). `/grill` takes the agent through the NEXUS grilling interview: one question at a time, every decision branch resolved, then `finish_grilling` records the alignment before work begins.
- **Honest goal rounds.** Automatic goal continuation pauses while subagents are running, and wrap-ups must open with the goal and plan state plus a "verified vs. not verified" summary.

### Onboarding for people who don't live in a terminal

- **One-click NEXUS setup** ([`nexus-setup`](packages/host/nexus-setup/README.md) and [`ui-nexus-setup`](packages/client/ui-nexus-setup/README.md)). A folder without `.nexus/` gets a plain-language "Set up NEXUS" dialog that scaffolds it through the bundled CLI.
- **Desktop welcome flow.** Choose or create a project folder, set up NEXUS and add the `nexus` and `nexus-code` terminal commands, all from the app.

### Models

- **Model Preferences** (`model-preferences`, `ui-settings-config`). Settings → Config lists the live OpenRouter catalog in a filterable comparison table: price, context window, input types, reasoning and release date. You choose which models the chat picker shows. The picker opens with Auto (your default model), has search, and groups models by maker or by price tier.
- **Local models.** An Ollama quick-add card in Settings → Models, with the request header local Ollama needs, so no API key is required.
- **Provider resilience.** When a provider returns an HTTP 402 credit-limit error (as OpenRouter does), the harness reduces `maxTokens` and retries, remembers that limit for the route, and fails over across configured `fallbackModels`. Nested vendor error payloads are unwrapped into readable messages.
- **Model controls.** Configured models can be turned on and off, and reasoning effort defaults to medium.

### Nexus identity and distribution

- **Nexus theme** ([`ui-brand-nexus`](packages/client/ui-brand-nexus/README.md), `ui-theme`, `ui-layout`). It adds a Nexus appearance mode (the first-run default), glass panels over an animated ambient background, Nexus marks across the Web UI, and a terminal startup banner.
- **npm distribution** ([`@nexus-framework/harness`](apps/nexus-harness/README.md)). Prebuilt JavaScript with runtime-only dependencies. It provides `nexus-code` and `nexus-harness`, and shares the `nexus` command with [`@nexus-framework/cli`](https://www.npmjs.com/package/@nexus-framework/cli) so the two never clash.
- **Desktop app.** Nexus Harness icons and installer branding, released through GitHub Releases with optional code signing.

The [changelog](CHANGELOG.md) records these changes release by release.

<a id="run"></a>
## Run

Review the [safety notice](SAFETY.md) first. The agent can run shell commands and edit files in the folders you give it.

### With the NEXUS CLI (recommended)

Inside a NEXUS project:

```sh
nexus harness
```

This grounds the session in the project's brain and opens the Web UI at `http://localhost:3080`.

### From npm

Requires Node.js `^22.19.0 || >=24.0.0`.

```sh
npm i -g @nexus-framework/harness
nexus-harness web
```

Pass `--port` to choose a port and `--no-open` to keep the browser closed. The [package README](apps/nexus-harness/README.md) covers the commands it installs.

<a id="run-from-source"></a>
### From source

```sh
git clone https://github.com/Glenhalton/nexus-harness.git
cd nexus-harness
pnpm install
pnpm run build
pnpm dsh web
```

`pnpm run build` prepares the repository artifacts, and `pnpm dsh web` runs them without rebuilding.

## Development

Start with the [development guide](docs/development.md) and the [architecture documentation](docs/architecture.md). `pnpm run dev:web` builds, serves and rebuilds client bundles as you edit, and `make help` lists the Make targets for Web and Desktop. Agents follow [AGENTS.md](AGENTS.md), and [CONTRIBUTING.md](CONTRIBUTING.md) covers contributions.

Report issues at [github.com/Glenhalton/nexus-harness/issues](https://github.com/Glenhalton/nexus-harness/issues).

<a id="built-on-deepseek-harness"></a>
## Built on DeepSeek Harness

Nexus Harness is a fork of [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (`dsh`), developed by [DeepSeek AI](https://deepseek.com), and regularly merges its upstream releases. The foundation it stands on is theirs:

- the **everything-is-a-plugin** architecture on [Cordis](https://github.com/cordiverse/cordis), described in [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512);
- the agent loop, sessions, tools, subagents, goals, plans, skills and MCP support;
- the multi-provider LLM layer, including the pi-ai adapter that Nexus extends;
- sandboxing, credentials and settings;
- the Web, Desktop, CLI and SDK applications and their package structure.

Package names under `@deepseek-ai/*` and the `dsh` command come from upstream and are kept so that upstream changes keep merging cleanly. Upstream documentation lives at [deepseek-harness.github.io/deepseek-harness](https://deepseek-harness.github.io/deepseek-harness/). Thank you to the DeepSeek Harness authors and contributors.

If you cite the upstream work:

```bibtex
@misc{deepseek-harness2026,
  title={DeepSeek Harness: Everything is a Plugin},
  author={DeepSeek-AI},
  year={2026},
  publisher={GitHub},
  howpublished={\url{https://github.com/deepseek-ai/deepseek-harness}},
}
```

## License

DeepSeek Harness is licensed under the [MIT License](LICENSE), and its copyright notice is kept in this repository and in every distribution. The `@nexus-framework/harness` distribution is covered by the [NEXUS Harness Distribution License](apps/nexus-harness/LICENSE), which keeps the upstream MIT notice for the portions derived from DeepSeek Harness.

Third-party dependencies and their licenses are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
