import { LocalizedText } from '@space-core-translate';

/**
 * Shape of the grouped catalogue the role editor renders.
 *
 * The ERP serves the authoritative list from `GET /roles/permissions`, so the
 * factory app FETCHES it and only declares the types here. Mirroring the table
 * in the frontend would go stale the moment a new ERP module ships — inventory,
 * purchasing, production are all still to come — and a hardcoded picker would
 * silently hide their codes.
 *
 * The payload is `ERP_PERMISSIONS`: groups -> modules -> `{ code, name }`, with
 * bilingual labels already attached.
 */
export interface PermissionEntry {
  code: string;
  name: LocalizedText;
}

export interface PermissionModule {
  name: LocalizedText;
  permissions: PermissionEntry[];
}

export interface PermissionGroup {
  group: LocalizedText;
  modules: PermissionModule[];
}

/** Every code the fetched catalogue offers — used to spot codes it does not list. */
export function catalogueCodes(catalogue: readonly PermissionGroup[]): string[] {
  return catalogue.flatMap((group) =>
    group.modules.flatMap((module) => module.permissions.map((p) => p.code)),
  );
}
