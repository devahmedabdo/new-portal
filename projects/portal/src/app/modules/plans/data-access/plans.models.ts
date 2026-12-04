import { LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/admin.models';
import { amount, COUNTRIES, CountryCode, countryOf } from '../../../core/models/countries';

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
 * Where a package runs. `online`: a subscription on our servers. `offline`: the
 * licence a laboratory's own server runs on, bought once — offered by the
 * customer's licence form, never subscribed to, never on a laboratory's
 * upgrade screen. The packages from before carry no `hosting`: they are online.
 */
export const PLAN_HOSTINGS = ['online', 'offline'] as const;
export type PlanHosting = (typeof PLAN_HOSTINGS)[number];

/** What an offline package's licence is issued as: one PC, or a server its other PCs pair with. */
export const PLAN_LICENCE_EDITIONS = ['offline-standalone', 'offline-host'] as const;
export type PlanLicenceEdition = (typeof PLAN_LICENCE_EDITIONS)[number];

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
  /** Online: a year's subscription. Offline: the Space Link plan a year, from the second (the first is included). */
  yearlyPrice: number;
  /** Absent: online. */
  hosting?: PlanHosting;
  /** Offline: the official price, paid once. */
  oneTimePrice?: number;
  /** Offline: charged instead of `oneTimePrice` while the offer lasts. Null: no offer. */
  offerPrice?: number | null;
  /** The offer's last day, `YYYY-MM-DD`. Null: until it is taken off. */
  offerEndsOn?: string | null;
  licenceEdition?: PlanLicenceEdition | null;
  /** Offline server: the PCs paired with it, the server not among them. Null: no limit. */
  maxDevices?: number | null;
  /** Where it is sold (`core/models/countries.ts`); `currency` follows it. Absent: Egypt. */
  country?: CountryCode;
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
  hosting?: PlanHosting;
  oneTimePrice?: number;
  /** `null` takes the offer off. */
  offerPrice?: number | null;
  offerEndsOn?: string | null;
  licenceEdition?: PlanLicenceEdition | null;
  maxDevices?: number | null;
  /** Set when the package is made; the server keeps it on an edit. */
  country?: CountryCode;
  currency?: string;
  isPublic?: boolean;
  trialDays?: number;
  sortOrder?: number;
}

export const isOffline = (plan: Pick<PlanRow, 'hosting'> | null | undefined): boolean => plan?.hosting === 'offline';

/** `YYYY-MM-DD` in the reader's calendar — what an offer's last day is compared with. */
export function localDay(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The offer's price while it lasts (its last day included), else null. */
export function activeOffer(plan: Pick<PlanRow, 'offerPrice' | 'offerEndsOn'>, on = localDay()): number | null {
  if (plan.offerPrice === null || plan.offerPrice === undefined) return null;
  if (plan.offerEndsOn && plan.offerEndsOn < on) return null;
  return plan.offerPrice;
}

/** What an offline package costs, in words and in its country's money — for the operator saying it to the customer. */
export function offlinePriceText(plan: PlanRow, on = localDay()): LocalizedText {
  const { money, lab } = COUNTRIES[countryOf(plan.country)];
  const offer = activeOffer(plan, on);
  const price = plan.oneTimePrice ?? 0;
  const until = plan.offerEndsOn;
  const once =
    offer !== null
      ? {
          ar: `${amount(offer)} ${money.ar} مرة واحدة — عرض بدل ${amount(price)}${until ? ` حتى ${until}` : ''}.`,
          en: `${amount(offer)} ${money.en} once — an offer, instead of ${amount(price)}${until ? `, until ${until}` : ''}.`,
        }
      : { ar: `${amount(price)} ${money.ar} مرة واحدة.`, en: `${amount(price)} ${money.en} once.` };
  // Since 2026-12-04 (the owner): WhatsApp comes with the program, never by subscription; Space Link is a
  // yearly subscription of its own, ticked on the licence with its last day — not a first year included.
  const whatsapp = { ar: ` يشمل إرسال النتائج على واتساب.`, en: ' Results on WhatsApp included.' };
  if (!plan.yearlyPrice) return { ar: once.ar + whatsapp.ar, en: once.en + whatsapp.en };
  return {
    ar: `${once.ar}${whatsapp.ar} سبيس لينك (فتح ${lab.ar} من الموبايل والفروع) اشتراك سنوي منفصل بـ ${amount(plan.yearlyPrice)} ${money.ar} في السنة.`,
    en: `${once.en}${whatsapp.en} Space Link (reaching the lab from phones and branches) is a separate yearly subscription: ${amount(plan.yearlyPrice)} ${money.en} a year.`,
  };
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
