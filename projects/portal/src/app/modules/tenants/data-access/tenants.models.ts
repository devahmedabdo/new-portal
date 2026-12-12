import { LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/admin.models';
import { CountryCode } from '../../../core/models/countries';

/**
 * Tenants — the labs the platform hosts.
 *
 * Two independent switches, and conflating them is the classic mistake here:
 *
 *  - `status` is the soft-delete lifecycle (`active` / `inactive` / `deleted`).
 *    A deleted tenant is hidden from listings and restorable.
 *  - `isActive` is the SUSPENSION switch. It is what the tenant login checks, so
 *    it — not `status` — is what stops a lab's users from signing in.
 *
 * `code` is the tenant's login identifier, which is why the update endpoint
 * refuses it: changing it would lock out every user of that lab at once.
 */
/**
 * What KIND of customer this is.
 *
 * The platform hosts laboratories today and will host pharmacies and radiology
 * centres next, so the kind is a field rather than an assumption. A fixed list,
 * mirroring the server's `TenantType`: each value implies which modules and
 * which library a customer gets, and that is code, not data.
 *
 * Order is the order the picker offers them, commonest first.
 */
export const TENANT_TYPES = [
  'lab',
  'radiology_center',
  'clinic',
  'hospital',
  'pharmacy',
  'other',
] as const;
export type TenantType = (typeof TENANT_TYPES)[number];

export interface TenantRow extends SoftDeletable {
  name: LocalizedText;
  code: string;
  /** Defaults to `lab` server-side — which is what every older row is. */
  type?: TenantType;
  /** Where the customer is (`core/models/countries.ts`): which packages, in which money. Absent: Egypt. */
  country?: CountryCode;
  phone?: string;
  email?: string;
  address?: string;
  logo?: string;
  /** false = suspended: the lab exists but nobody can log into it. */
  isActive: boolean;
  /**
   * `offline`: the laboratory runs on its own server, and this row is its
   * RESERVATION — the `_id` and code that server and its licence use. Inactive
   * and empty until the laboratory is moved online, which clears it.
   */
  hosting?: 'offline';
}

/** prepared → receiving → verified → completed, or cancelled at any point before. */
export type TenantMigrationState = 'prepared' | 'receiving' | 'verified' | 'completed' | 'cancelled';

/** One attempt at moving an offline laboratory online (`GET /tenants/:id/migration`). Never carries its key. */
export interface TenantMigration {
  _id: ObjectId;
  laboratoryId: ObjectId;
  state: TenantMigrationState;
  expiresAt: string;
  apiUrl: string;
  appUrl: string;
  source?: { installation?: string; laboratory?: string };
  verification?: { at: string; ok: boolean; collections?: number };
  startedAt?: string;
  lastSeenAt?: string;
  verifiedAt?: string;
  completedAt?: string;
  cancelledAt?: string;
  cancelledBy?: string;
  createdAt?: string;
}

/** `POST /tenants/:id/migration` — overrides of the server's defaults, all optional. */
export interface PrepareMigrationPayload {
  apiUrl?: string;
  appUrl?: string;
  validDays?: number;
}

/** The key is in this answer and nowhere else, ever. */
export interface PrepareMigrationResult {
  migration: TenantMigration;
  key: string;
}

/** The bare-tenant create body (`POST /tenants`) and the update subset. */
export interface TenantPayload {
  name: LocalizedText;
  /** Lowercase, `[a-z0-9-]` only. Rejected by `PATCH` — create-time only. */
  code: string;
  /**
   * Unlike the code, this one CAN be changed by `PATCH`: a customer entered as
   * the wrong kind is a correction, not a new customer.
   */
  type?: TenantType;
  /** Changeable, like the type. Qatar: only a reservation (offline) — the server refuses to provision one. */
  country?: CountryCode;
  phone?: string;
  email?: string;
  address?: string;
  logo?: string;
}

/** `PATCH /tenants/:id` — everything except the code. */
export type TenantUpdatePayload = Partial<Omit<TenantPayload, 'code'>>;

/**
 * `POST /tenants/provision` — the tenant AND its first administrator, in one
 * transaction. Always prefer this over `POST /tenants`: a tenant with no owner
 * is a lab nobody can log into, and the admin API offers no way to add one
 * afterwards.
 */
export interface ProvisionTenantPayload extends TenantPayload {
  owner: {
    /** Minimum 3 characters, unique within the tenant. */
    username: string;
    /** Minimum 8 characters. */
    password: string;
    name: LocalizedText;
  };
}

/** What provisioning hands back — the owner block is the only place its id appears. */
export interface ProvisionResult {
  tenant: TenantRow;
  owner: {
    _id: ObjectId;
    username: string;
    name: LocalizedText;
    roleId: ObjectId;
  };
}

/** `GET /tenants/:id/stats` — headline counts for the management screen. */
export interface TenantStats {
  users: number;
  roles: number;
}

/** `POST /tenants/:id/purge-data` — the tenant's own code, repeated as a guard. */
export interface PurgeTenantDataPayload {
  code: string;
}

/** Rows removed, keyed by collection name; collections with nothing to remove are absent. */
export interface PurgeTenantDataResult {
  deleted: Record<string, number>;
  total: number;
}

/**
 * What deleting a customer for good would take (`GET /tenants/:id/delete-forever`):
 * the rows by collection, and what deserves a second look before the code is typed.
 */
export interface DeleteForeverPreview {
  code: string;
  hosting: string;
  /** Only a customer already in the deleted list can be deleted for good. */
  deleted: boolean;
  records: Record<string, number>;
  total: number;
  /** Subscription invoices it paid — the platform's revenue history goes with it. */
  paidInvoices: number;
  /** Offline licences not released: that server can no longer renew its licence. */
  licencesInUse: number;
  /** When a PC last used one of its licences. */
  lastSeenAt: string | null;
  /** A page on its own host, live or stopped. */
  sitePublished: boolean;
}

export interface DeleteForeverResult {
  code: string;
  deleted: Record<string, number>;
  total: number;
}

/** One analysis of the customer's, as the replace names it. */
export interface ReplacedTest {
  _id: ObjectId;
  code: string;
  name: string;
  /** Visit items that ordered it — why it is switched off rather than deleted. */
  visits?: number;
}

/** `GET /tenants/:id/catalogue/replace` — what replacing the catalogue would do. Writes nothing. */
export interface CatalogueReplacePreview {
  /** The platform's live analyses. */
  platform: number;
  /** The customer's analyses that take the platform's version, in place. */
  update: number;
  /** …of which deleted or switched off there, brought back. */
  revive: number;
  /** Platform analyses the customer lacks: imported, priced. */
  add: number;
  /** Its own analyses nobody ever ordered: deleted (restorable). */
  remove: ReplacedTest[];
  /** Its own analyses with visits: switched off, kept with their history. */
  deactivate: ReplacedTest[];
}

/** `POST /tenants/:id/catalogue/replace` — what it did. */
export interface CatalogueReplaceSummary {
  backup: string;
  tests: { updated: number; revived: number; added: number; deleted: number; deactivated: number };
  parameters: { updated: number; added: number; deleted: number };
  links: { updated: number; added: number; hidden: number; keptForReadings: number };
  priced: number;
  deleted: ReplacedTest[];
  deactivated: ReplacedTest[];
}

export interface ResetOwnerPasswordPayload {
  /** A user id INSIDE that tenant — 24 hex characters. */
  userId: ObjectId;
  /** Minimum 8 characters. */
  newPassword: string;
}

/** Suspension state as the status badge reads it. */
export function activationOf(tenant: TenantRow | null | undefined): 'live' | 'suspended' | null {
  if (!tenant) return null;
  return tenant.isActive ? 'live' : 'suspended';
}

// ── Offline licences (`apps/admin/src/modules/licences/FRONTEND.md`) ─────────────

/**
 * `offline-standalone`: one PC. `offline-host`: also serves the laboratory's other PCs.
 * `offline-branch`: one of the laboratory's BRANCH servers (D40) — another server, in another
 * place, that syncs with the main one through its own Space Link; issued from the panel's
 * *Branch servers*, counted against the main licence's branches.
 */
export type LicenceEdition = 'offline-standalone' | 'offline-host' | 'offline-branch';
export const BRANCH_EDITION: LicenceEdition = 'offline-branch';

/** A licence issued from the portal (`GET /tenants/:id/licences`) — never with its file. */
export interface OfflineLicence {
  _id: ObjectId;
  licenseId: string;
  laboratoryId: ObjectId;
  kid: string;
  edition: LicenceEdition;
  features: string[] | 'all';
  /**
   * Features that end before the licence does, code → ISO end (2026-12-04): Space Link's
   * yearly end (`SPACE_LINK`) — or its end at the issue instant, when it was not included.
   * Absent on licences issued before: what `features` lists runs to the licence's end.
   */
  featureEnds?: Record<string, string>;
  /**
   * Absent on a licence with no limits at all — a one-PC licence for any number of users, say:
   * Mongoose drops an empty object when it saves, so `{}` never came back. Read it with `?.`.
   */
  limits?: { maxDevices?: number; users?: number; branches?: number };
  issuedAt: string;
  /** null: no end. */
  expiresAt: string | null;
  graceDays: number;
  /** The installation it is bound to: its key's fingerprint. */
  installation: string;
  requestedAt?: string;
  issuedBy?: ObjectId;
  note?: string;
}

/** Whether the admin API can sign; `problem` is the sentence to show when it cannot. */
export interface LicenceSignerStatus {
  configured: boolean;
  kid: string | null;
  trusted: boolean;
  problem: string | null;
}

/** A suggestion from the customer's package — the operator decides. */
export interface LicenceDefaults {
  fromPackage: boolean;
  features: string[] | 'all';
  users?: number;
  branches?: number;
  /** `YYYY-MM-DD`. */
  expires: string;
}

/** A branch server (D40) the platform licensed and whose licence still runs. */
export interface BranchServerRow {
  installation: string;
  licenseId: string;
  issuedAt: string;
  expiresAt: string | null;
  /** Its Space Link's last instant: the branch syncs only until then. */
  linkUntil: string | null;
  machine: string | null;
}

/** The laboratory's branch servers, as the platform counts them: no more than the main licence's `branches` (null: no limit). */
export interface BranchServersState {
  servers: BranchServerRow[];
  /** Branch keys made and not used yet: each holds a place. */
  reserved: number;
  limit: number | null;
  mainInstallation: string | null;
}

export interface LicencesOverview {
  /** A reservation (`hosting: 'offline'`): only then can a licence be issued. */
  offline: boolean;
  signer: LicenceSignerStatus;
  defaults: LicenceDefaults;
  licences: OfflineLicence[];
  /** Absent from an admin API before D40. */
  branchServers?: BranchServersState;
}

/** The file a laboratory's server downloads (lab app → Licence → Download the activation request). */
export interface ActivationRequestFile {
  schema: 1;
  laboratory: { id: string; code: string; name: string };
  installation: string;
  installationKey: string;
  createdAt: string;
  signature: string;
}

/** `POST /tenants/:id/licences`. */
export interface IssueLicencePayload {
  request: ActivationRequestFile;
  edition: LicenceEdition;
  /** The last day included, `YYYY-MM-DD`; null: no end. */
  expires: string | null;
  features: string[] | 'all';
  /**
   * Space Link, a yearly subscription of its own: its last day (`YYYY-MM-DD`), or null —
   * not included, whatever `features` says. The portal always sends it; a key made before
   * 2026-12-04 has none (its licence keeps Space Link as `features` say, with no end).
   */
  linkUntil?: string | null;
  maxDevices?: number;
  users?: number;
  branches?: number;
  graceDays?: number;
  note?: string;
}

/** Space Link's feature code (D38): a yearly subscription with its own end in the licence. */
export const SPACE_LINK = 'integrations.link';

/**
 * Space Link on a recorded licence: `until` (its last instant) while it runs or ran,
 * `none` when the licence left it out, `legacy` when it was included with no end of
 * its own (issued before 2026-12-04).
 */
export function licenceLink(licence: Pick<OfflineLicence, 'features' | 'featureEnds' | 'issuedAt'>): { kind: 'until'; until: string } | { kind: 'none' } | { kind: 'legacy' } {
  const end = licence.featureEnds?.[SPACE_LINK];
  if (end) return Date.parse(end) <= Date.parse(licence.issuedAt) ? { kind: 'none' } : { kind: 'until', until: end };
  const included = licence.features === 'all' || licence.features.includes(SPACE_LINK);
  return included ? { kind: 'legacy' } : { kind: 'none' };
}

/** The licence just issued: `file` is its text, to be saved as `fileName`. */
export interface IssuedLicence {
  licence: OfflineLicence;
  file: string;
  fileName: string;
}

/** The terms of an activation key: a licence's, without the request — the laboratory's server sends that itself. */
export type CreateActivationPayload = Omit<IssueLicencePayload, 'request'>;

/**
 * New terms for a server already licensed (`POST /tenants/:id/licences/reissue`):
 * no request — the installation is the one of the customer's newest licence,
 * or `installation` when given. The laboratory's server takes it online.
 */
export type ReissueLicencePayload = CreateActivationPayload & { installation?: string };

/**
 * An offline laboratory's activation key — the "serial key" its desktop app
 * activates the server with, online (`GET /tenants/:id/activation`). Never the
 * key itself: only its last four characters. See the admin API's
 * licences FRONTEND.md, *Activation keys*.
 */
export interface ActivationKeyState {
  _id: ObjectId;
  keyHint: string;
  terms: CreateActivationPayload;
  createdAt: string;
  /** When it licensed an installation; null: not used yet, or reset since. */
  activatedAt: string | null;
  installation: string | null;
  licenceId: ObjectId | null;
  /** Installations it has licensed over its life. */
  activations: number;
  resetAt: string | null;
}

/** A key just made: `key` (`SLK-…`) is returned this once. */
export interface CreatedActivation {
  key: string;
  activation: ActivationKeyState;
}
