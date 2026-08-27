import { Localized } from '@space-core-translate';

import { GrantedPermission, Id, Uuid } from '../../../core/models/hd.models';

/**
 * `{ ar, en }` — the API's bilingual field, even though the portal shows only
 * Arabic. Re-exported rather than redeclared so the settings and
 * customer-success models cannot drift into two shapes of the same thing.
 */
export type { Localized };

/** Who created a record, and when. */
export interface Creator {
  id?: Id;
  name?: string;
  created_at?: string;
}

/** 1 = active, 0 = inactive, across every settings resource. */
export type RecordStatus = 0 | 1;

// ----- users ----------------------------------------------------------------

export interface UserRow {
  uuid: Uuid;
  id?: Id;
  name: string;
  username: string;
  email: string;
  role_id?: Id;
  role?: { id?: Id; title?: Localized };
  status: RecordStatus;
  /** Presence/usage counters the list shows as their own columns. */
  active?: { active_now?: boolean | number; active_minutes?: number };
}

export interface UserPayload {
  name: string;
  username: string;
  email: string;
  /** Required on create, omitted on edit unless the operator is changing it. */
  password?: string;
  role_id: Id | null;
  status: RecordStatus;
}

// ----- roles ------------------------------------------------------------------

export interface RoleRow {
  uuid: Uuid;
  title: Localized;
  users_count?: number;
  status: RecordStatus;
  creator?: Creator;
  /**
   * What the role may do. Present on the detail read, not on list rows.
   *
   * Deliberately not typed as `Id[]`: the shape depends on the endpoint, and
   * assuming one is what left the edit form with nothing ticked. Read it
   * through `grantedPermissionIds`.
   */
  permissions?: unknown;
}

export interface RolePayload {
  title: Localized;
  status: RecordStatus;
  permissions: Id[];
}

/** A permission entry as it may appear nested anywhere in a grants payload. */
interface PermissionLike {
  id?: Id;
  items?: unknown[];
  /** Set when the payload lists the whole catalogue and marks what is on. */
  activate?: unknown;
}

/**
 * The granted permission ids, whatever shape the read answered with.
 *
 * This endpoint family is not consistent about it: `HdUser.permissions` is an
 * array of whole permission objects, the roles list ships the catalogue
 * grouped as `{ title, items }`, and a role's own grants could reasonably be
 * any of the three. The permission picker compares against catalogue ids, so
 * everything collapses to ids here rather than the template guessing.
 *
 * `activate` is honoured only when something in the payload actually sets it.
 * A plain list of granted permissions leaves it null on every entry, and
 * filtering on it there would drop every one of them.
 */
export function grantedPermissionIds(raw: unknown): Id[] {
  const flat: PermissionLike[] = [];

  const walk = (value: unknown): void => {
    if (value === null || value === undefined) return;

    if (Array.isArray(value)) {
      for (const entry of value) walk(entry);
      return;
    }

    if (typeof value === 'number' || typeof value === 'string') {
      flat.push({ id: value as Id });
      return;
    }

    if (typeof value !== 'object') return;

    const entry = value as PermissionLike;
    // A group: its items are the permissions, the group itself is not one.
    if (Array.isArray(entry.items)) {
      walk(entry.items);
      return;
    }
    if (entry.id !== null && entry.id !== undefined) flat.push(entry);
  };

  walk(raw);

  const marked = flat.filter((entry) => entry.activate !== null && entry.activate !== undefined);
  return (marked.length ? marked : flat).map((entry) => entry.id as Id);
}

/**
 * One module's worth of permissions, as the roles LIST response groups them.
 *
 * The catalogue rides along with `GET roles?page=` rather than having an
 * endpoint of its own — see `RolesApi.list`.
 */
export interface PermissionGroup {
  /** Module name, e.g. `Users`, `Sales`, `Marketplace`. */
  title?: string;
  name?: string;
  items: GrantedPermission[];
}

// ----- sections ----------------------------------------------------------------

export interface SectionRow {
  id: Id;
  name: Localized;
  status: RecordStatus;
  /** Sub-sections. The list shows the count; the form edits them inline. */
  childs?: SectionChild[];
}

export interface SectionChild {
  id?: Id;
  name: Localized;
  status: RecordStatus;
}

export interface SectionPayload {
  name: Localized;
  status: RecordStatus;
  /**
   * Only sent when creating. A new section has no id for its children to
   * point at, so they travel with it; an existing section’s children are
   * their own records and are written one at a time.
   */
  childs?: SectionChild[];
}

/** `POST settings/sections` with a `parent`, or `PUT settings/sections/{id}`. */
export interface SectionChildPayload {
  name: Localized;
  status?: RecordStatus;
}

// ----- activities ---------------------------------------------------------------

export interface ActivityRow {
  uuid: Uuid;
  name: Localized;
  creator?: Creator;
}

export interface ActivityPayload {
  name: Localized;
}

// ----- alerts --------------------------------------------------------------------

/**
 * Which product an alert targets — the legacy `systems` map in
 * `alerts.component.ts`, which named 1/2/3 as Pos / View / Dashboard.
 */
export const ALERT_SYSTEM = { pos: 1, view: 2, dashboard: 3 } as const;

/**
 * Severity of the alert.
 *
 * The legacy rendered `type` as a bare number with no lookup anywhere, so
 * these three are inferred. Confirm them against the backend before relying on
 * the labels — the numbers are what actually travel.
 */
export const ALERT_TYPE = { info: 1, warning: 2, critical: 3 } as const;

export interface AlertRow {
  id: Id;
  title: Localized;
  description: Localized;
  published_at: string | null;
  /** Which tenants see it; empty means everyone. */
  service_codes: string[];
  type: string | number | null;
  system: string | number | null;
  status?: RecordStatus;
  creator?: Creator;
}

export interface AlertPayload {
  title: Localized;
  description: Localized;
  published_at: string | null;
  service_codes: string[];
  type: string | number | null;
  system: string | number | null;
}

// ----- banned names ---------------------------------------------------------------

export interface BannedNameRow {
  id: Id;
  name: string;
  creator?: Creator;
  created_at?: string;
}

export interface BannedNamePayload {
  name: string;
}


// ----- marketplace ------------------------------------------------------------------

/**
 * Where a third-party app sits in the review pipeline.
 *
 * The numbers are the API's. `cancelled` is the only transition that carries a
 * reason, and it is the only one that cannot be undone by the developer — both
 * facts are why the status form treats it separately.
 */
export const MARKETPLACE_STATUS = {
  published: 1,
  underReview: 2,
  accepted: 3,
  rejected: 4,
  draft: 5,
  cancelled: 6,
  sandbox: 7,
} as const;
export type MarketplaceStatus = (typeof MARKETPLACE_STATUS)[keyof typeof MARKETPLACE_STATUS];

export const MARKETPLACE_STATUSES: readonly MarketplaceStatus[] = Object.values(MARKETPLACE_STATUS);

/** Badge tone per status, so the list reads at a glance. */
export const MARKETPLACE_STATUS_COLOR: Record<MarketplaceStatus, string> = {
  1: 'primary',
  2: 'success',
  3: 'primary',
  4: 'error',
  5: 'neutral',
  6: 'warning',
  7: 'warning',
};

/** A row of `GET settings/marketplace/list`. */
export interface MarketplaceAppRow {
  uuid: Uuid;
  /** Flat on the list, bilingual on the detail — the API's shape, not a slip. */
  name: string;
  icon?: string | null;
  downloads?: number;
  status: MarketplaceStatus;
}

/** One state change in an app's history. */
export interface MarketplaceAppLog {
  created_at?: string;
  note?: string | null;
  status: MarketplaceStatus;
}

/** `GET settings/marketplace/{uuid}` — everything the reviewer needs to decide. */
export interface MarketplaceAppDetail {
  uuid: Uuid;
  name?: Localized;
  build_name?: Localized;
  status: MarketplaceStatus;
  created_at?: string;
  type?: { name?: string };
  is_public?: boolean;
  /** Why it was cancelled, when it was. */
  reason?: string | null;
  access?: string[];
  description?: Localized;
  install_desc?: Localized;
  install_url?: string | null;
  callback_url?: string | null;
  website_url?: string | null;
  terms_url?: string | null;
  private_url?: string | null;
  pricing_url?: string | null;
  /** Screenshot urls. */
  image?: string[];
  /** Webhooks the app subscribes to. */
  hooks?: { name?: string; callback_url?: string }[];
  /** Tenant permissions the app requests. */
  perms?: GrantedPermission[];
  logs?: MarketplaceAppLog[];
}

/** `PATCH settings/marketplace/{uuid}`. `reason` is sent only when cancelling. */
export interface MarketplaceStatusPayload {
  status: MarketplaceStatus;
  reason?: string;
}

// ----- app versions -----------------------------------------------------------------

/**
 * A client application and the release currently pushed to it.
 *
 * `GET settings/apps/list` answers a FLAT array — no envelope, no pagination.
 * There are a handful of apps and the API never paginates them.
 */
/**
 * One entry in an app's release-note history.
 *
 * `content` is a single HTML string, not a `{ ar, en }` pair — every entry the
 * API returns is one language's worth of markup from the editor.
 */
export interface AppVersionChange {
  content?: string | null;
  /** Who wrote this note. Both fields are null on the older, imported ones. */
  updater?: { id?: Id | null; name?: string | null; created_at?: string };
}

export interface AppVersionRow {
  id?: Id;
  uuid: Uuid;
  name: string;
  version: string;
  /**
   * Every release note ever published for this app, oldest first. The API
   * appends rather than replaces, so this is the app's whole changelog and the
   * last entry is what the current version shipped with.
   */
  changes?: AppVersionChange[];
  /** Deadline after which the update stops being optional. */
  must_at?: string | null;
  updater?: { id?: Id; name?: string; updated_at?: string };
}

/** `PATCH settings/apps/{uuid}`. */
export interface AppVersionPayload {
  version: string;
  content: Localized;
  must_at: string | null;
}

/** An empty bilingual value, so forms start from a real shape. */
export const EMPTY_LOCALIZED: Localized = { ar: '', en: '' };

// ----- plans (الباقات) ----------------------------------------------------------

/**
 * A chargeable add-on attached to a plan.
 *
 * `counter` is how many the plan includes and `extra_price` what each one
 * beyond that costs — both nullable, which the old portal rendered as 0.
 */
export interface PlanFeatureRow {
  id: Id;
  name?: string;
  description?: string;
  extra_price?: number | string | null;
  counter?: number | string | null;
}

/**
 * A subscription plan, as `GET plans/list` returns it — a flat array, no
 * envelope. The screen is a grid of pricing cards rather than a table, so the
 * whole list is fetched at once.
 */
export interface PlanRow {
  uuid: Uuid;
  id?: Id;
  name: Localized;
  description?: Localized;
  price?: number | string;
  /** Highlights the card as the recommended tier. */
  best_choice?: boolean;
  /** Whether a NEW client may still be signed up to it. */
  newable?: boolean;
  status?: RecordStatus;
  features?: PlanFeatureRow[];
}

/** `POST plans/store` — create takes no status; a new plan is active. */
export interface PlanPayload {
  name: Localized;
  description: Localized;
  price: number | string | null;
  best_choice: boolean;
  newable: boolean;
  /** `PUT plans/update/{uuid}` only. */
  status?: RecordStatus;
}

/** One line of `POST plans/attach/{uuid}`. */
export interface PlanFeatureAttachment {
  id: Id;
  extra_price: number | null;
  counter: number | null;
}
