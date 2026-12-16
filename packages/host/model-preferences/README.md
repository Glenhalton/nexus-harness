---
description: "Host owner of chat model preferences: the model-preferences settings namespace, the modelPreferences Remote serving the live OpenRouter catalog with a day-long offline-tolerant cache, and ticked-model supplements for the openrouter route."
kind: "package-reference"
---

# @deepseek-ai/dsh-host-model-preferences

English | [中文](README.zh.md)

## Summary

Mount this package to let users curate which OpenRouter models the chat picker shows. It owns the `model-preferences` settings namespace (the ticked models, the picker grouping, and the price-tier boundaries), serves the public OpenRouter model listing to clients through the `modelPreferences/catalog` and `modelPreferences/refreshCatalog` Remote methods, and tells the `openrouter` llm-pi-ai route to serve every ticked id, including ids newer than pi-ai's installed catalog. Browser code shares its tier, badge, maker, and search helpers through the `./shared` subpath.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Add one Host row; its entry id is the settings namespace, so keep it `model-preferences`:

```yaml
- id: model-preferences
  name: '@deepseek-ai/dsh-host-model-preferences'
```

### The settings namespace

| Field | Default | Meaning |
|---|---|---|
| `visible` | `[]` | Ticked OpenRouter models as `{ id, name }`; the name is stored so the picker works offline. |
| `groupBy` | `maker` | Picker grouping, `maker` or `tier`. |
| `tiers.cheapMax` | `2` | A paid model whose output price per 1M tokens is below this is `cheap`. |
| `tiers.balancedMax` | `15` | Up to and including this output price a model is `balanced`; above it, `capable`. A `cheapMax` above `balancedMax` is clamped down to it. |

Every field is volatile: a browser edits it through `ctx.configForms.get(MODEL_PREFERENCES_NAMESPACE)` and the change applies without a reload. The service registers no automatic settings page; the Model Preferences tab owns the presentation.

### The catalog Remote

`catalog()` returns an `OpenRouterCatalogSnapshot`: normalized models (id, name, maker, input and output price in USD per 1M tokens, context length, maximum output, input modalities, reasoning support, release time), the copy's fetch time, a `stale` flag, and the latest refresh `error`. A copy younger than 24 hours is served without a request; an older one is refetched. When a fetch fails the last good copy is served with `stale` set and the failure in `error`; with no copy at all `models` is empty, which the tab shows as an error with Retry. For one minute after a failed fetch, `catalog()` serves that same result without a new request, so an offline Host is not asked again by every reader. `refreshCatalog()` fetches regardless of age or a recent failure.

A `created` beyond 9999-12-31 (not epoch seconds) and a price that overflows once scaled to 1M tokens normalize to `null`; the bound is applied again when the cache file is read.

### Shared helpers

`@deepseek-ai/dsh-host-model-preferences/shared` exports `MODEL_PREFERENCES_NAMESPACE`, `OPENROUTER_ROUTE`, the defaults, `classifyTier`, `badges`, `makerOf`, and `searchModels`. It has no runtime imports, so a Client package bundles a private copy.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

### Design concept

The service is one Cordis Service: its `Config` is the settings form, and its Remote methods delegate to one `OpenRouterCatalog` cache. The cache requests `https://openrouter.ai/api/v1/models` with no credential, refuses replies above 16 MiB by declared length and by bytes read, abandons a request after 20 seconds, and shares one in-flight request between concurrent readers. A profile-launched Host persists each successful copy atomically to `<dsh home>/cache/openrouter-models.json` and seeds memory from it at start without touching the network; a bare composition keeps the copy in memory only.

### Route supplements

The `openrouter` route of `@deepseek-ai/dsh-llm-pi-ai` serves only ids in pi-ai's installed catalog. The service provides the adapter's optional `llmPiAiModelSupplements` seam: each ticked id becomes a supplement carrying the listing's context window, output size, and pi-ai-declarable modalities. The adapter adds supplements beside the unnarrowed installed catalog only, and the snapshot keeps its identity until the ticks, the retained list, or the listing change.

### Unticked models stay served

A chat may select a model the user later unticks. Its selection must not change silently, so its next turn must not fail with `UNKNOWN_MODEL`. The service therefore retains every id the moment it observes the tick (at start, and on each `loader/volatile-update`), and supplements current ticks first, then every retained id that is no longer ticked. A profile-launched Host persists the retained list atomically to `<dsh home>/model-preferences-retained.json`, beside `settings.yaml` rather than under `cache/`, because losing it would strand such chats. A retained id is forgotten only when a fresh, successful listing no longer publishes it, when no request for it could succeed anyway.

The Host does not enumerate which sessions still select a retained id: session selections live in per-session projections that are folded lazily, and reading every persisted session to prune a short list was not worth the cost. Retained ids therefore also stay in the `openrouter` group of the Host model catalog; the chat picker hides them unless a session uses one, and then marks it "Not in your list".

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | `ModelPreferencesService`: settings `Config`, the `modelPreferences` Remote, and route supplements |
| [`src/catalog.ts`](src/catalog.ts) | Listing fetch, normalization, bounded read, failure backoff, and the memory and disk cache |
| [`src/retained.ts`](src/retained.ts) | The persisted list of ticked ids kept on the route after they are unticked |
| [`src/settings.ts`](src/settings.ts) | The `model-preferences` schemastery schema |
| [`src/shared.ts`](src/shared.ts) | Browser-safe constants and pure helpers |
| [`src/types.ts`](src/types.ts) | Client-safe payload and preference types |
| — | No runtime invariant companion is published; the service owns no relation another package observes. |

Typert generates the Host and Client Remote artifacts exposed by `./typert` and `./remote`.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Remote assembly](../../api/remotes/README.md) — how clients reach `modelPreferences/*` without importing this package's Host entry.
- [pi-ai adapter](../../llm/llm-pi-ai/README.md) — the `openrouter` route these supplements extend.

-----

<a id="model-experience"></a>
## Model Experience

None, as the service adds no prompt, tool, or session event; it only decides which OpenRouter model ids the `openrouter` route accepts.

#### KV Cache effect

None; choosing a different model starts a different provider cache, as any model switch does.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Supplemented models do not reason through pi-ai** — an id absent from pi-ai's installed catalog has no reasoning-level map, so the picker offers no effort control for it until pi-ai's catalog catches up.
- **One route** — supplements target the route keyed `openrouter`; a deployment naming its OpenRouter route differently gets the catalog and preferences but not the supplements.
- **Retained ids are pruned by the listing, not by session use** — an unticked id stays on the `openrouter` route until OpenRouter stops listing it, even when no chat selects it any more. The list grows only by ids the user ticked.
- **Point-in-time listing** — the Remote has no change subscription; a client re-reads after Retry or on remount.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
