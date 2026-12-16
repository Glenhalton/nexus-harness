/**
 * Config settings section, node half. The empty apply exists so the plugin
 * appears in the host cordis.yml / Loader; the browser half owns the section,
 * its tab slot, and the Model Preferences tab through exports["./client"],
 * discovered from the package.json dsh.client declaration. The
 * `model-preferences` namespace the tab edits is registered by
 * `@deepseek-ai/dsh-host-model-preferences`, so this package registers no
 * namespace of its own.
 */

/** Host plugin body — no host-side behavior for this surface plugin. */
export function apply(): void {}
