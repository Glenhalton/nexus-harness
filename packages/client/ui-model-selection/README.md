---
description: "Model selection for the Web GUI: the /model popup and the composer model seat over one per-session provider-grouped directory; for users and maintainers of model routing."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-model-selection

English | [中文](README.zh.md)

## Summary

The Web GUI lets users switch the model and reasoning effort for an existing session through either the `/model` popup or the composer's model control. Both surfaces present the same provider-grouped choices, and the selected model determines the available effort names and default. A complete selection applies to the next request; a running step keeps the model and effort it started with. If no adapter can serve the session's route, the composer remains disabled until routing becomes available.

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

Mount this plugin alongside `ui-conversation` and the commands package; the composer then shows the model seat next to the pending indicator, and `/model` opens the same directory as a popup. While the seat's menu is open, `↑`/`↓` move focus across the rows of the shown pane, Tab settles the focused row, and Escape and `Shift+Tab` leave a drilled pane first and otherwise close back to the trigger. Drilling lands on the row of the value in use, and going back lands on the cell that opened the pane left. Both surfaces show the host-reported current selection when the exact provider/model pair remains in the advertised groups; a missing catalog row leaves the routable selection intact while the trigger prompts `Select model`.

The model pane opens with a search field above the rows. It filters every group by model name, id, and maker (the provider name outside OpenRouter), hides groups left empty, and shows `No models match` when nothing does. Drilling still lands on the row in use rather than the field; a printable key typed on a row lands in the field, `↑`/`↓` from the field enter the shown rows at the near end, Tab from the field enters at the value in use, and Enter in a non-empty field settles the first match. Escape clears a non-empty query first, keeping the keyboard in the field, and then backs out as before. Leaving the pane or closing the menu clears the query.

Mouse selection uses native browser clicks, including their cancellation behavior; a press alone never selects. Opening the menu focuses its trigger, and clicking the trigger again closes the menu and returns focus there. While a selection is pending, focus stays on the trigger; a rejected selection leaves the menu open, and Tab returns to the current row.

### Model and effort

Models stay grouped by provider. The composer menu shows model and effort names only. The `/model` popup shows provider names and catalog descriptions; it localizes the two built-in DeepSeek descriptions and leaves external provider descriptions verbatim. The popup applies the selected model's default effort; the composer can then choose any advertised effort. An adapter without reasoning metadata leaves the Effort row absent; there is no arbitrary effort input.

The composer replaces the model and effort text with the Models icon when the expanded controls cannot share one line, and restores the text when space permits. The full selection remains available in the trigger's accessible name, tooltip, and menu.

### Model preferences

When the Host serves the `model-preferences` namespace of [dsh-host-model-preferences](../../host/model-preferences/README.md) (read through `ctx.configForms`), both entries apply it; without the namespace, or without the settings provider, they keep the plain provider-grouped list above, and only search is new.

- **Auto** is pinned first and selects the Host default (`ModelCatalog.default`) with that model's default effort; its second line names the default model. Auto is the checked row while the session uses the default provider/model, so one row is checked at a time. The trigger keeps naming the concrete model and effort, because a session on the default still runs that model.
- **Visibility** applies to the `openrouter` route only: it shows the ticked `visible` ids the Host lists, minus ids the live OpenRouter listing no longer carries. Other routes (DeepSeek, Ollama, custom) list every model. Ticked ids newer than pi-ai's installed catalog reach the Host groups through the preferences service's route supplements, so they need no picker-side rows. A session model that is not ticked stays in its group, checked, with a muted `Not in your list` marker; the selection never changes on its own. When the Host groups do not list the session's OpenRouter model at all, the picker still renders that row in its maker or tier group, named from the stored tick, the live listing, or the id.
- **Grouping** follows `groupBy`. `maker` (the default) groups OpenRouter rows by the id's maker, alphabetically; `tier` groups them into Free, Fast & cheap, Balanced, and Most capable by output price and the saved thresholds. Other routes keep their provider group in Host order. The composer's model pane carries a `Maker | Tier` switcher that writes `groupBy`.
- **Badges** — Vision, Reasoning, Long context — come from the OpenRouter listing (`modelPreferences/catalog`). Without the listing there are no badges and every OpenRouter row groups as Most capable.
- **Nothing ticked** shows Auto, the other routes, and an `Add models in Settings → Config` hint.

The `/model` popup keeps its shell: it lists the same rows in the same order, Auto first, with the heading (provider, maker, or tier), description, badges, and marker in each row's detail, so the shell's own search also finds makers. The popup has no switcher.

### Unroutable sessions

When the Host reports that no adapter serves the session's route, this plugin raises a composer block and the input goes inert with its own copy; recovering clears it without a reload. A `null` before the first load or after one failed never blocks, and catalog membership never blocks either — a route serving a model it does not advertise is missing from the groups yet usable.

Only the current Client binding's directory can publish its composer block. Cleanup from an older binding preserves a replacement directory's block; without a replacement directory, cleanup removes the obsolete block.

### Selection failures

When another writer owns the Session, model-selection failures tell the user to quit other running DSH instances and retry.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

Two entries over ONE per-session directory owned by `ModelDirectoryResolver` (`ctx.modelDirectories`): the `/model` popupSelect contribution (registered through `ctx.commandUi`) and the composer's named `conversation.input.model` seat both load the session's advisory directory through `session.models` and submit through `session.selectModel` via the same `ModelDirectory` instance, so a switch made in either entry is what the other shows next. Directory loads and selections share a generation counter so an older response never overwrites a newer one; a connection reset drops every resident projection and repulls the Host-restored selection before display. Directories are per-session, resolved lazily, and disposed with the session scope; addressed subagent sessions expose neither entry. Every resident directory refetches directly on forwarded `llm/adapters-updated` and `settings/document-updated` owner events.

The plugin owns one `ModelPreferencesSource` (`src/client/preferences.ts`). It binds the `model-preferences` form while `configForms` exists, and the OpenRouter listing while `remote.modelPreferences` exists; it loads the listing once per Host generation while the namespace is served and treats a failed or empty load as settled: form syncs never re-read it, while the next menu open or a connection reset reads once more (the Host itself holds unforced reads back for a minute after a failed fetch). `buildPickerView` (`src/client/view-model.ts`) is the one pure projection both entries render: Auto, the visibility filter, maker or tier grouping, badges, and search.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the model surface is not enough. They move from the browser surfaces to the command popup shell and the selection contract.

- [ui-commands](../ui-commands/README.md) — the popupSelect shell the `/model` contribution registers into.
- [ui-conversation](../ui-conversation/README.md) — declares the composer's `conversation.input.model` seat and the composer block.
- [dsh-agent-default-model](../../core/agent-default-model/README.md) — the default-model service for sessions that never choose.
- [Client package map](../README.md) — adjacent browser UI packages.

-----

<a id="model-experience"></a>
## Model Experience

Indirectly, through the `session.selectModel` selection both entries submit: the Host snapshots the complete `ModelSelection` at the next prompt-assembly boundary and owns the model-visible effect, while a running step keeps its assembled selection.

#### KV Cache effect

Switching the route can reduce or invalidate provider-side cache reuse for subsequent requests; the prompt prefix itself is untouched.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits define the current model surface. They are current package constraints, not a general model-router comparison or a task backlog.

- **No create-time or addressed-subagent selection** — both entries require an existing ordinary session's Agent; there is no draft-phase model choice to fold into session creation, and subagent continuation deliberately exposes no independent model-selection contract.
- **Directory names are presentation-only** — selection and persistence use provider/model/effort ids; a provider whose catalog or exact-model metadata lookup fails lists as an unselectable failure row until reload.
- **The popup keeps the shell's search and Escape** — `/model` filters by the shell's substring match over label and detail, and Escape dismisses at once; the query-clearing Escape, the tokenized search, and the grouping switcher belong to the composer menu.
- **No arbitrary effort input** — the composer offers only the exact model's adapter-advertised levels; an adapter without reasoning metadata leaves the Effort row absent.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>

**Runtime invariant:** No companion is published. The plugin registers a single command contribution, and the HMR-safety spec proves that the registration is disposed correctly. The plugin emits no Cordis events and owns no cross-plugin mutable state.
