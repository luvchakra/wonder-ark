import { moduleRegistry } from "@cofounderai/module-registry";

/**
 * ARK-36: the name customers see for a module ("Finance", "Service"). The portal shows this
 * one, not `core.modules.name`, which still holds the names from before the modules were
 * renamed ("GST", "Field Service"). An unknown key keeps the fallback, so nothing is hidden.
 */
export function moduleAppName(key: string, fallback: string = key): string {
  return moduleRegistry.find((m) => m.key === key)?.name ?? fallback;
}

export function withAppNames<T extends { key: string; name: string }>(rows: T[]): T[] {
  return rows.map((row) => ({ ...row, name: moduleAppName(row.key, row.name) }));
}
