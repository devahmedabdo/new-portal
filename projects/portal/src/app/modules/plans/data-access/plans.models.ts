import { LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/admin.models';

/**
 * Packages, subscriptions and the platform's own invoices.
 *
 * The distinction this file exists to keep straight: a PERMISSION answers "may
 * this user do X?" and is set by the lab's own administrator; a FEATURE answers
 * "does this lab's plan include X?" and is set here, by billing. They are
 * separate catalogues on purpose — folded together, a lab administrator could
 * grant themselves a feature they have not paid for.
 */

// ----- the feature catalogue -------------------------------------------------

/**
 * One entitlement a plan can switch on. Fetched from `GET /plans/features`
 * rather than mirrored here: the server enum-checks `Plan.features` against its
 * own list, so a hardcoded copy could offer a code the API would reject, and a
 * feature added on the backend would need a frontend release to become sellable.
 */
export interface FeatureEntry {
  code: string;
  name: LocalizedText;
  /** The API modules this feature gates — shown as a hint in the picker. */
  modules: string[];
}

export interface FeatureGroup {
  group: LocalizedText;
  features: FeatureEntry[];
}

/** Every code the fetched catalogue offers — used to spot codes it does not list. */
export function featureCodes(catalogue: readonly FeatureGroup[]): string[] {
  return catalogue.flatMap((group) => group.features.map((feature) => feature.code));
}

// ----- plans -----------------------------------------------------------------

export type BillingPeriod = 'monthly' | 'yearly';

/**
 * Plan quotas.
 *
 * `null` means UNLIMITED — deliberately not `0`, which would be
 * indistinguishable from "none allowed" and is a genuinely different thing to
 * enforce. Never render a `null` limit as "0".
 */
export interface PlanLimits {
  users?: number | null;
  branches?: number | null;
  visitsPerMonth?: number | null;
  storageMb?: number | null;
}

/** The quota keys, in the order the editor lays them out. */
export const PLAN_LIMIT_KEYS = ['users', 'branches', 'visitsPerMonth', 'storageMb'] as const;
export type PlanLimitKey = (typeof PLAN_LIMIT_KEYS)[number];

/**
 * A package the platform sells. Global — a plan belongs to the platform, not to
 * any one laboratory.
 *
 * Prices ship as `0`: the feature allocation was an engineering decision and is
 * made, the pricing is a business one and is not. Fill them in before the
 * tenant-side packages screen is shown to a customer.
 */
export interface PlanRow extends SoftDeletable {
  name: LocalizedText;
  /** Uppercase and unique — `BASIC`, `PRO`, `ENTERPRISE`. Never generated. */
  code: string;
  description?: LocalizedText;
  features: string[];
  limits: PlanLimits;
  monthlyPrice: number;
  yearlyPrice: number;
  currency: string;
  /**
   * Offered to new subscribers. Retiring a plan clears this rather than
   * deleting it: existing subscribers keep a working reference, and their
   * entitlements are a copy anyway.
   */
  isPublic: boolean;
  /** Free trial length for a lab starting on this plan. 0 = no trial. */
  trialDays: number;
  sortOrder: number;
}

export interface PlanPayload {
  name: LocalizedText;
  code: string;
  description?: LocalizedText;
  features: string[];
  limits?: PlanLimits;
  monthlyPrice?: number;
  yearlyPrice?: number;
  currency?: string;
  isPublic?: boolean;
  trialDays?: number;
  sortOrder?: number;
}

// ----- one laboratory's subscription -----------------------------------------

/**
 * The lifecycle. Only `suspended` blocks a laboratory's login, and it is
 * deliberately not something a date can cause:
 *
 *   trial -> active -> grace -> expired      (expiry degrades to READ-ONLY)
 *              ^          |
 *              +-- renewal +
 *
 * An expired lab can still read and print every visit, result and report. A
 * laboratory must never lose access to existing patient results over billing —
 * it is legally required to produce them, and a result that vanishes because an
 * invoice was late is a patient-safety problem, not a collections tactic.
 */
export type SubscriptionStatus = 'trial' | 'active' | 'grace' | 'expired' | 'suspended';

export const SUBSCRIPTION_STATUSES: SubscriptionStatus[] = [
  'trial',
  'active',
  'grace',
  'expired',
  'suspended',
];

/**
 * The stored subscription row.
 *
 * Note `billingStatus`, not `status`: `status` is already the soft-delete column
 * on every record, and overloading it would make a subscription vanish from its
 * own listing the moment it lapsed. The API surfaces the billing state
 * separately as `status`, where it is unambiguous.
 */
export interface SubscriptionRecord {
  _id: ObjectId;
  tenantId: ObjectId;
  plan: ObjectId;
  billingStatus: SubscriptionStatus;
  period: BillingPeriod;
  startsAt: string;
  endsAt: string;
  graceEndsAt?: string | null;
  /**
   * A COPY of the plan's features taken when the period was activated, not a
   * live read through `plan`. A lab bought the plan as it stood the day it
   * subscribed, so editing PRO must not silently re-entitle every PRO
   * subscriber mid-period. A plan change or renewal is what refreshes these.
   */
  features: string[];
  limits: PlanLimits;
  autoRenew: boolean;
  cancelledAt?: string | null;
  notes?: string;
}

/** `GET /tenants/:id/subscription` — the resolved entitlements plus recent bills. */
export interface TenantSubscription {
  plan: PlanRow | null;
  status: SubscriptionStatus;
  subscription: SubscriptionRecord | null;
  /** Resolved feature codes as a flat array (the tenant `/init` uses a map). */
  features: string[];
  limits: PlanLimits;
  /** True past the grace window: writes return 402, reads keep working. */
  isReadOnly: boolean;
  invoices: SubscriptionInvoiceRow[];
}

/** `POST /tenants/:id/subscription` — assign or replace a plan. */
export interface SetSubscriptionPayload {
  /** Uppercased server-side; the plan's `code`, not its id. */
  planCode: string;
  period?: BillingPeriod;
  /** Start the plan's trial rather than a paid period. */
  trial?: boolean;
}

/** `PATCH /tenants/:id/subscription/status` — the manual operator override. */
export interface SetSubscriptionStatusPayload {
  status: SubscriptionStatus;
  /** Why. Worth filling in — it is the only record of an operator's reasoning. */
  notes?: string;
}

// ----- platform invoices ------------------------------------------------------

export type SubscriptionInvoiceStatus = 'pending' | 'paid' | 'cancelled';

/**
 * What the platform bills a laboratory for one subscription period.
 *
 * Deliberately NOT the tenant-facing `Invoice`, which bills a patient for a
 * visit — conflating them would put platform revenue inside a lab's own
 * accounting reports.
 *
 * Confirming one is what actually moves the period: a renewal only raises a
 * PENDING invoice, and it is the payment landing that activates the new dates.
 */
export interface SubscriptionInvoiceRow extends SoftDeletable {
  tenantId: TenantRef;
  subscription: ObjectId;
  plan: TenantRef;
  /** Generated: `SUB-00001`. Platform-issued, so it is tenant-independent. */
  code?: string;
  paymentStatus: SubscriptionInvoiceStatus;
  period: BillingPeriod;
  /** The period this payment covers — not the invoice date. */
  periodStart: string;
  periodEnd: string;
  amount: number;
  currency: string;
  paidAt?: string | null;
  confirmedBy?: ObjectId | null;
  paymentReference?: string | null;
  notes?: string | null;
}

/** A reference the API may hand back as a bare id or as a populated document. */
export type TenantRef = ObjectId | { _id: ObjectId; name?: LocalizedText; code?: string };

/** Normalises a reference so a template can read `.name` / `.code` either way. */
export function refOf(
  value: TenantRef | null | undefined,
): { _id: ObjectId; name?: LocalizedText; code?: string } | null {
  if (!value) return null;
  return typeof value === 'string' ? { _id: value } : value;
}

/**
 * Days between now and a date, floored. Negative once the date has passed.
 *
 * The tenant app is told to compute this against `/init`'s `serverTime` because
 * a lab's own machine may drift; the portal has no such call, and an operator's
 * workstation is the platform's own clock — so the browser's is the right one
 * here.
 */
export function daysUntil(date: string | null | undefined): number | null {
  if (!date) return null;
  const ms = new Date(date).getTime() - Date.now();
  if (Number.isNaN(ms)) return null;
  return Math.floor(ms / 86_400_000);
}
