---
nexus_plan: true
id: "model-preferences-and-searchable-model-picker"
title: "Model preferences and searchable model picker"
status: "in_progress"
created: "2026-12-16"
updated: "2026-12-16"
owner: "unassigned"
source: "manual:feature"
type: "feature"
parent: null
estimate: "3d"
phase: "feature-delivery"
tags: ["feature","models","openrouter","settings"]
---
## Goal
A curated, searchable chat model picker backed by a new **Settings → Config** section. Its
**Model Preferences** tab lists the full live OpenRouter catalog in a filterable comparison
table, and the user ticks which models appear in the picker. The picker defaults to **Auto**.

## Why
OpenRouter exposes 300+ models; dumping them into the picker is daunting. A curated list
keeps the picker usable, and the comparison table sells "the Nexus harness has access to
300+ models" without positioning the product as BYOK yet.

## Grilling
**Ask:** Add a Settings → Config page (collapsible tabs) whose Model Preferences tab shows the
live OpenRouter catalog in a filterable comparison table; ticked models, plus a pinned Auto
entry, are what the chat picker shows, and the picker gains search and better grouping.

**Resolved**
- Auto — maps to the Host's **default model** (`ModelCatalog.default`). Predictable cost and
  behaviour. Rejected `openrouter/auto` (opaque) and a Nexus router (separate, larger feature).
- Data source — **live OpenRouter `GET /api/v1/models`** (public, no key), fetched on the Host,
  cached ~24h, last good copy reused when offline. Rejected the bundled pi-ai catalog (stale, thinner).
- Storage — **Host settings document** via `ctx.configForms`, new namespace (working name
  `modelPreferences`): `visible: {id, name}[]` (name stored so the picker works offline) and
  `groupBy: 'maker' | 'tier'`. Rejected browser localStorage (not shared desktop/web, not durable).
- Existing Models (providers / API keys) page — **unchanged** for now; the OpenRouter key is
  operator setup. Hiding BYOK is a later, separate change.
- Config section — a collapsible container with a settings slot other plugins can add tabs to;
  ships with **Model Preferences only**.
- Picker grouping — Auto pinned on top; **default: by model maker** (OpenRouter id prefix
  `anthropic/…` → Anthropic). A **switcher** toggles **by capability tier**; the choice persists.
- Tier rules — one tier per model by output price per 1M tokens: Free ($0), Fast & cheap (< $2),
  Balanced ($2–$15), Most capable (> $15). Thresholds configurable. Vision, reasoning and
  long context (≥ 200k) are **badges**, not groups.
- Filter scope — the visible list governs **OpenRouter models only**. DeepSeek, Ollama and
  custom routes keep showing all their models, in their own groups.
- Search — the picker searches across all groups (name, id, maker).
- Table — columns: name, maker, input $/1M, output $/1M, context, max output, input types,
  reasoning, release date; filter by text, maker, tier, capability; sortable; tick to add.
- Edge cases —
  (a) a picked model removed upstream stays saved, shows "Unavailable" with Remove in the
      table, and is hidden from the picker;
  (b) a chat using an un-ticked model still shows it in the picker, marked "not in your list";
      the selection never silently changes;
  (c) the first fetch failing with no cache shows an error + Retry in the table; the picker
      keeps working with Auto + saved picks using their stored names.
- [ASSUMED] Provable done — vitest units for the Host fetch/cache, tier classifier, maker
  grouping, visibility filter and search; an e2e under `apps/web/tests/` covering tick → appears
  in picker → search → tier switch; `npx tsc --noEmit && pnpm test && pnpm lint` green.
- [ASSUMED] Risk to verify first — the `openrouter` pi-ai route must serve model ids that are
  absent from pi-ai's bundled catalog (catalog membership is documented as advisory). If it
  does not, ticked ids are injected into the route's model list on the Host.

**Out of scope**
- A Nexus-built model router ("smart Auto") — possible future feature.
- Hiding or moving the BYOK Models / API-key page.
- Per-user accounts, billing, metering, hosted/SaaS deployment.
- Moving existing settings pages into Config.
- Visibility filtering for non-OpenRouter providers.
- Capability groups with overlap, or hand-assigned tiers.

## Acceptance Criteria
- [ ] Settings shows a Config section with a collapsible Model Preferences tab.
- [ ] The tab loads the live OpenRouter catalog (cached, offline-tolerant) into a filterable, sortable comparison table with the agreed columns.
- [ ] Ticking or unticking a model persists to the Host settings document and updates the picker without a reload.
- [ ] The picker shows Auto first (= Host default model), then ticked OpenRouter models and the other providers' models.
- [ ] The picker has search, maker grouping by default, and a persisted switch to price tiers with badges.
- [ ] Edge cases (a), (b) and (c) behave as resolved above.
- [ ] Tests listed under Provable done pass; tsc, test and lint are green.

## Steps
- [x] Spike: confirm the `openrouter` route serves ids outside pi-ai's bundled catalog
- [x] Host: OpenRouter catalog service (fetch, 24h cache, last-good fallback) + typed RPC for the client
- [x] Settings namespace `modelPreferences` (schema: visible list, groupBy, tier thresholds)
- [x] Client: Config settings page with a collapsible-tab slot
- [x] Client: Model Preferences tab (table, filters, sort, tick, unavailable state, retry)
- [x] Picker (`ui-model-selection`): Auto entry, visibility filter, search, maker/tier grouping + switcher, badges, "not in your list"
- [x] Locales (en + zh), READMEs for touched packages
- [x] Tests (unit + e2e) and `npx tsc --noEmit && pnpm test && pnpm lint`

## Notes
- Backlog candidate raised during grilling: "Hosted Nexus Chat (SaaS)", covering accounts, metering/billing, multi-tenant sandboxed hosting, and checking the licence of `@anthropic-ai/claude-agent-sdk` for commercial use.
- 2026-12-16T12:14:21.688Z — SPIKE RESULT (step 1): the openrouter pi-ai route does NOT serve ids outside pi-ai's bundled catalog. dsh-llm documents catalog membership as advisory, but PiAiAdapter.modelOf() looks the id up in the route's materialized pi-ai collection and throws UNKNOWN_MODEL on a miss. A non-catalog id is served only when the route's models list names it, and models REPLACES the whole installed catalog (366 OpenRouter models in pi-ai 0.85). The OpenRouter catalog spans two protocols (anthropic/* over anthropic-messages at /api, the rest openai-completions at /api/v1), so an unknown id has no single shared api. FIX (Host-side injection): llm-pi-ai gained an optional service seam llmPiAiModelSupplements (PI_AI_MODEL_SUPPLEMENTS_SERVICE; PiAiModelSupplements.snapshot(): ReadonlyMap<route, PiAiModelSupplement[]>), read per call via ctx.get and memoized by snapshot identity. resolveRouteModels appends supplements beside an unnarrowed installed catalog only (installed ids and duplicates skipped, narrowed routes untouched, invalid supplements dropped without a route diagnostic, listing maxTokens never a request default), borrowing api+baseUrl from a same-vendor-prefix sibling, else the majority protocol. The new Host package dsh-host-model-preferences provides the seam from its visible list for route openrouter. Limitation: supplemented ids are non-reasoning in pi-ai until pi-ai's catalog catches up. Tests: packages/llm/llm-pi-ai/tests/supplements.spec.ts.
- 2026-12-16T12:43:27.619Z — Phase 1 contract: new Host package @deepseek-ai/dsh-host-model-preferences (packages/host/model-preferences), entry id/settings namespace 'model-preferences' (kebab, repo convention; exported as MODEL_PREFERENCES_NAMESPACE) with schema {visible:{id,name}[]=[], groupBy:'maker'|'tier'='maker', tiers:{cheapMax=2,balancedMax=15}} all volatile, settings.configure({auto:false}) so no auto page. Remote namespace 'modelPreferences': catalog() and refreshCatalog() -> OpenRouterCatalogSnapshot {models, fetchedAt, stale, error}; mounted in api-remotes client assembly; payload types re-exported from @deepseek-ai/dsh-api-remotes/client. Pure helpers (classifyTier, badges, makerOf, searchModels, defaults, OPENROUTER_ROUTE) in @deepseek-ai/dsh-host-model-preferences/shared (zero runtime imports, bundled privately by clients, same precedent as dsh-host-nexus-setup/shared). Unknown price classifies as 'capable' so it is never shown as cheap. Cache: memory + <dsh home>/cache/openrouter-models.json, 24h TTL, 16 MiB bound, 20s timeout.
- 2026-12-16T13:00:10.562Z — Step 6 (picker): view-model.ts (buildPickerView) + preferences.ts (ModelPreferencesSource, optional ctx.inject configForms / remote.modelPreferences) in ui-model-selection. Auto = Host default, checked instead of the concrete default row (one checked radio); trigger keeps the concrete model name. Supplemented OpenRouter ids DO appear in Host ModelCatalog groups (PiAiAdapter.listModels reads the supplemented snapshot), so the picker adds no synthetic rows. Drill still lands on the row in use (README contract); search is type-ahead (printable key on a row -> field), Escape clears query first. Popup keeps the ui-commands shell search/Escape (no switcher). ModelDirectoryState gained defaultSelection.
- 2026-12-16T13:16:49.709Z — Phase 2a (steps 4-5): new client package @deepseek-ai/dsh-client-ui-settings-config (packages/client/ui-settings-config). Settings section id 'config' (order 12, between Models and Built-in plugins) declares root list slot 'settings.config.tab' (type + SettingsConfigTabOwnerProps {view:'summary'|'page'} in ui-settings contract/slots.ts). Contributors: ctx.slots.inject('settings.config.tab', () => ctx.slots.register({name, id, order, label: () => t(...), locale, inject}, Comp)); Comp returns one line of text for view 'summary' (header description) and the body for 'page'. Accordion: first tab open by default, aria-expanded buttons + labelled regions, pages mount on first open and stay mounted. Model Preferences tab registered under configForms.whileServed(['model-preferences']); controller lazily reads catalog on first subscribe, Retry = refreshCatalog, optimistic form.set('visible') with latest-write-wins and write-failure toast. dsh-host-model-preferences/shared added to INLINE_SAFE in packages/client/tsdown.client.ts. Section is registered unconditionally (empty line when no tab).
- 2026-12-16T13:42:50.858Z — Phase 3 verification (nexus-test-writer): unit suites model-preferences, llm-pi-ai, ui-model-selection, ui-settings-config, ui-settings, ui-settings-general = 41 files / 648 tests passed. NEW REAL-composition test packages/host/model-preferences/tests/loader-composition.e2e.ts (headless profile via bootProductionProfile + fetch-stubbed OpenRouter fixture) = 1/1 passed under vitest.e2e.config.ts. NEW web e2e apps/web/tests/model-preferences.e2e.ts (+ .overlay.yml, registered in apps/web/tsconfig.json exclude + tsconfig.host.json include) typechecks but was NOT run: Playwright chromium-1228 is not installed and apps/web/dist is stale (needs pnpm run build); run with pnpm run test:web after installing the browser. build:lib:host, typecheck:contracts-ready, oxlint on tests green. Client-wide failures (connection binary-rpc, ui-layout, ui-settings-account, ui-subagent) reproduce identically on base HEAD 3e533113e2; documentpreview license bundle = npm pack ETIMEDOUT (env, skipped on base w/o lib); ui-deliverables/ui-theme/others were load flakes passing in isolation. Step 8 left unticked until the web e2e runs green.
- 2026-12-16T13:42:51.967Z — Review fixes: (1) edge case (b) - Host now retains every ticked OpenRouter id the moment it sees the tick (start + loader/volatile-update) in RetainedModels (src/retained.ts), persisted to <dsh home>/model-preferences-retained.json, and supplements visible then retained-not-visible; pruned only when a fresh successful listing drops the id (Host cannot cheaply enumerate session selections; documented in host README 'Unticked models stay served' + Known Limitations). Picker buildPickerView synthesizes the session's OpenRouter row when Host groups lack it (name: stored tick > listing > id; notInList when unticked), also when the openrouter group is absent. (2) created bounded to <= 253402300799 s on normalize and cache re-read; formatReleased guards invalid Date. (3) perMillion re-checks isFinite after scaling. (4) OpenRouterCatalog 60s FAILURE_BACKOFF_MS for unforced loads; picker ModelPreferencesSource settles failed/empty loads ('failed'), retried only by menu open (ensureCatalog(true)) or connection/reset. (5) ModelPreferencesController.reset() on connection/reset (generation guard, re-read if tab open). Nits: llm-pi-ai isSupplementsProvider guard replaces cast; supplements() memoized by visible/listing/retained revision; classifyTier clamps cheapMax to balancedMax. Tests added in catalog/service/shared specs (host), view-model + browser-plugin specs (picker), controller + view specs (settings tab).

## Evidence
- 2026-12-16 orchestrator final run: vitest over model-preferences, llm-pi-ai, ui-model-selection, ui-settings-config, ui-settings*, ui-settings-general, ui-theme elevation → 1167/1168 pass; the 1 failure (`ui-settings-account/tests/apply.client.spec.ts`, theme list now includes `nexus`) fails identically on base HEAD 3e533113e2 — pre-existing.
- Loader-composition e2e `packages/host/model-preferences/tests/loader-composition.e2e.ts` (vitest.e2e.config.ts): 1/1 pass — namespace served, catalog from fixture, ticked non-catalog id reaches llm.listModels / buildModelCatalog.
- `pnpm run typecheck:contracts-ready` exit 0; `pnpm run build:lib:host` exit 0; oxlint clean on new/changed files (3 pre-existing llm-pi-ai errors untouched).
- Review (nexus-reviewer): 1 bug + 4 risks + nits, all fixed with tests (sticky retained supplements, created/price bounds, 60s failure backoff, tab reload on connection reset).
- RESOLVED 2026-12-16 (passes 4/4, see below; orchestrator re-ran and confirmed): web e2e `apps/web/tests/model-preferences.e2e.ts` written and typechecked but not run — Playwright chromium not installed and apps/web/dist stale. Run: `npx playwright install chromium && pnpm run test:web`.
- 2026-12-16 web e2e `apps/web/tests/model-preferences.e2e.ts` (vitest.web.config.ts, fresh dist, chromium-1228): 4/4 pass — Config → Model Preferences table loads from the fixture, text filter, tick Anthropic + DeepSeek, picker shows Auto first + maker groups, search narrows, Tier grouping persists across reload, untick removes from picker. Resolves the PENDING line above.
