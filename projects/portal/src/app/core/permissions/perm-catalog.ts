import { LocalizedText } from '@space/core-translate';

/**
 * Shape of the grouped catalogue the role editor renders. Unlike the tenant
 * dashboard — which mirrors the table in the frontend because the tenant API
 * exposes no endpoint for it — the admin API serves the authoritative list from
 * `GET /admin-roles/permissions`, so the portal FETCHES it and only declares the
 * types here.
 *
 * The payload is `ADMIN_PERMISSIONS`: groups -> modules -> `{ code, name }`,
 * with bilingual labels already attached.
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
