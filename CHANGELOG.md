# Changelog

All notable changes to Nexus Harness will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.2.1] - 2026-12-16

### 🔧 Fixes

- **`--version` reports the harness version**: `nexus-harness --version` (and `nexus-code`, `harness`, `dsh`, with `-V`/`-v`) now prints the `@nexus-framework/harness` package version instead of the bundled upstream runtime version (`0.1.7-rc.1`). The runtime's own version is unchanged because plugin compatibility checks depend on it.
- **Web version badge shows the real version**: the welcome screen showed `v1.1.1` on every npm release, because the release build never set `DSH_CLIENT_VERSION` and the English fallback was a hardcoded `v1.1.1`. CI now builds with `DSH_CLIENT_VERSION` set to the harness version, `package:harness` refuses to package without it, and the fallback is `Preview`.

## [1.2.0] - 2026-12-16

### 🧭 Model Preferences & Searchable Model Picker

- **Settings → Config (`ui-settings-config`)**: New collapsible-tab settings section with a `settings.config.tab` slot; first tab is **Model Preferences** — a filterable, sortable comparison table of the live OpenRouter catalog (price per 1M tokens, context, max output, input types, reasoning, release date, tier and badges). Tick models to show them in the chat picker.
- **OpenRouter catalog service (`host/model-preferences`)**: Host fetch of the public OpenRouter model list with 24h cache, last-good offline fallback, 16 MiB bound, 60s failure backoff, and the `model-preferences` settings namespace.
- **Model supplements seam (`llm-pi-ai`)**: Ticked OpenRouter models outside pi-ai's bundled catalog are now servable; unticked models stay retained so chats using them keep working.
- **Model picker (`ui-model-selection`)**: Auto (host default) pinned first, search, grouping by maker or price tier with a persisted switcher, capability badges, and a "Not in your list" marker.
- **Docs**: README now leads with what Nexus Harness adds and credits DeepSeek Harness upstream; Chinese READMEs for grill-mode and the npm package.

## [1.1.3] - 2026-11-09

### 🛡️ Autonomous Orchestration, Subagent Supervision & Provider Resilience

- **Child-Quiescent Goal Round Driver (`goal-round-driver`)**: `drive(state)` now checks `hasRunningChildAgent(ctx, agent)` before scheduling automatic goal continuation rounds, suspending wake-ups while any child or descendant subagent is actively running and resuming automatically once children settle.
- **Completion Authority & Honest Wrap-Up (`tool-goal`)**: Allowed root agents to complete `round-limit`-blocked or active goals on `subagent-settled` / `agent-message` continuation turns, and updated `renderWrapupContext` to require leading with exact Goal State and Plan State plus a "Verified vs. Not Verified" summary block.
- **Live Subagent Session Telemetry (`tool-subagent-control`)**: `list_agents` now inspects each child's live session log and reports `toolCalls`, `writes`, `edits`, and `lastTool` alongside `messageCount`, preventing premature `interrupt_agent` calls during long `npm install` or multi-file write sequences.
- **NEXUS SKILL_SPEC v2 Frontmatter Support (`skill-filesystem`)**: Added fallback mapping for `skill:` as `name`, `title:` / first Markdown heading / prose paragraph as `description`, and `invocation: model | user | auto` so all `@nexus-framework/skills` entries load natively into the harness `skill` tool.
- **Workspace Boundary Isolation & Full Plan Lifecycle (`tool-nexus-brain`, `nexus-brain-context`)**: Enforced `{ stopAtDir: targetRoot }` on `resolveBrainContext` to prevent ancestor `.nexus/` hijacking, and exposed all 23 `nexus_*` brain tools in-process (adding `nexus_plan_create`, `nexus_plan_start`, `nexus_plan_done`, and `nexus_plan_record_alignment` plus active-plan fallback and skill alias normalization).
- **Provider Credit Clamping & Model Failover (`llm-pi-ai`)**: Added `parseAffordableTokensFromError` to automatically clamp `maxTokens` and retry in-place on OpenRouter/provider HTTP `402` credit-limit errors, cache the learned ceiling per route, and fail over across configured `fallbackModels`.

## [1.1.2] - 2026-10-08

### 🚀 Packaging & Runtime Enhancements

- **Dynamic Version Derivation**: In the Web UI EmptyHero component, replaced hardcoded `0.0.1` version badge with dynamic derivation from `@deepseek-ai/dsh` runtime package metadata.
- **Defensive Profile Resolution**: In `dsh-app-boot` (`loadProfile`), added backward-compatibility fallback aliasing `default` and `tui` to the `headless` driver, preventing missing-profile errors.
- **Distribution Package**: Packaged `@nexus-framework/harness@1.1.2` with minified self-contained runtime closure at `apps/nexus-harness`.

## [1.1.1] - 2026-10-06

### 🎨 Visual & Telemetry Updates

- In-process telemetry and Cordis reactive plugin architecture stabilization.
- Web UI model selection and connection diagnostics.

## [1.1.0] - 2026-10-02

### ⚡ Nexus 2.0 Launch

- Initial release of `@nexus-framework/harness`.
- Glass dark theme, subagent inspectors, and real-time MCP brain orchestration.
