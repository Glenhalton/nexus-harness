---
description: "Config settings section for the dsh web client: collapsible tabs other plugins register into, shipping the Model Preferences tab that curates the chat picker's OpenRouter models."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-settings-config

English | [中文](README.zh.md)

## Summary

Use the **Config** settings section to tune how Nexus works. The section is a stack of collapsible tabs; each tab header shows a title and a one-line description and opens or closes its page. Other plugins can add tabs. This package ships one: **Model Preferences**, where you choose which OpenRouter models appear in the chat model picker. Auto (the Host's default model) is always in the picker, whatever you choose.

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

Open **Config** in Settings. The first tab starts open; every header toggles its own tab, and a tab you collapse keeps its search and filters until Settings closes.

**Model Preferences** lists your picked models under **Your models**, each with Remove. A pick that the live catalog no longer lists shows **Unavailable**; it stays saved until you remove it, and the picker hides it. **Add models** opens the catalog table: one row per OpenRouter model, with input and output price per 1M tokens, context window, maximum output, input types, reasoning support, release date, a price tier, and vision, reasoning, and long-context badges. Search by name, ID, or maker; filter by maker, tier, and capability; show only your picks; and sort by any column header except input types. Ticking a row saves at once. If the Host refuses the write, the tick is undone and a notice says so. If the catalog cannot be loaded, the table shows an error with Retry; if only a refresh failed, the saved copy stays visible beside a short notice.

To contribute a tab, register into `settings.config.tab` with an `id`, an `order`, and a localized `label`, through `ctx.slots.inject('settings.config.tab', () => ctx.slots.register(...))` so the registration follows the section's declaration. The section renders your component twice: with `view: 'summary'` inside the header (return one line of text), and with `view: 'page'` inside the tab's region once the tab is first opened. Feature copy stays in your plugin's dictionary.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The browser half registers one `settings.section` entry (`id: 'config'`, between Models and Built-in plugins) that declares `settings.config.tab`, a root list slot typed in [ui-settings](../ui-settings/README.md). The section's `inject` projects the slot ledger into ordered rows whose labels follow the active locale, cached until the ledger version or the locale revision moves. Each header is a button with `aria-expanded` and `aria-controls` pointing at a `region` labelled by the header; the region mounts its page on first opening and stays mounted while hidden.

The Model Preferences tab registers through `ctx.configForms.whileServed(['model-preferences'], …)`, so a deployment without [dsh-host-model-preferences](../../host/model-preferences/README.md) shows the section without the tab. A controller joins two sources into one snapshot the renderer binds as `useModelPreferences`: the shared config form of the `model-preferences` namespace and the `modelPreferences` Remote's `catalog()`. The catalog is read when the tab first subscribes, not at plugin start; Retry calls `refreshCatalog()`. A `connection/reset` drops the catalog and any in-flight answer, then reads again at once if the tab is open, otherwise on the next open. A failed read keeps any models already shown and marks them stale. A tick writes the whole `visible` list with `form.set('visible', …)` and shows it at once. Only the latest of overlapping writes settles the view: on refusal or a transport failure the optimistic list is dropped, so the Host value the form reloaded shows, and a failure counter drives a toast. Tiers, badges, maker names, and search come from the Host package's browser-safe `./shared` subpath, which the bundle inlines.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [dsh-host-model-preferences](../../host/model-preferences/README.md) — the namespace, the catalog Remote, and the tier rules.
- [ui-settings](../ui-settings/README.md) — the domain base declaring `settings.section` and `settings.config.tab`.
- [ui-settings-plugins](../ui-settings-plugins/README.md) — the sibling section whose tab chrome this one follows.

-----

<a id="model-experience"></a>
## Model Experience

None, as the package is a browser-side settings surface that registers no model surface.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **The section shows with no tabs** — when the Host does not serve `model-preferences` and no other plugin contributes a tab, Config renders only its empty line.
- **The table renders every row** — about 350 rows render without virtualization, and the table scrolls inside a fixed-height frame.
- **The write-failure toast lives in the tab** — closing Settings while a write is in flight drops the notice; the undone tick is still visible on reopening.
- **Runtime invariant:** No companion is published. The section owns no relationship beyond the slot ledger it projects, and the tab's state is the Host's settings document.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
