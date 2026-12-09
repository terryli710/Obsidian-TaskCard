import type { App } from 'obsidian';
import type { DataviewApi } from 'obsidian-dataview/lib/api/plugin-api';

type AppWithPlugins = App & {
  plugins: { plugins: Record<string, { api?: unknown } | undefined> };
};

/**
 * Get the current Dataview API from the app if provided; otherwise use the
 * global API Dataview installs on the window.
 *
 * Same behavior as `getAPI` from obsidian-dataview, which is not imported here
 * because importing it bundles the entire Dataview runtime into main.js.
 */
export function getDataviewApi(app?: App): DataviewApi | undefined {
  if (app) return (app as AppWithPlugins).plugins.plugins.dataview?.api as DataviewApi | undefined;
  return (window as unknown as { DataviewAPI?: DataviewApi }).DataviewAPI;
}
